# Kriss Veículos: Headless Commerce Serverless na AWS

Plataforma de catálogo e simulação de compra e financiamento de veículos seminovos construída com arquitetura serverless orientada a eventos na AWS e provisionada como código (IaC) via AWS CDK.

- **Aplicação publicada:** https://d37g5crl46j62t.cloudfront.net

## Arquitetura

![Diagrama da Arquitetura Serverless](docs/arquitetura-aws.png)

A solução é dividida em três camadas principais provisionadas na stack `KrissStoreStack`:

### 1. Experiência do Usuário e Autenticação

- **Amazon S3 + Amazon CloudFront (OAC):** Hospedagem privada dos ativos estáticos (`HTML`, `CSS`, `JavaScript`, imagens `.webp`) entregues via HTTPS com Origin Access Control.
- **Amazon Cognito:** User Pool com Hosted UI e fluxo OAuth 2.0 Authorization Code com PKCE para cadastro, login e emissão de tokens JWT.

### 2. API e Persistência

- **Amazon API Gateway (HTTP API):** Endpoints REST. `/simulations` é protegido por JWT Authorizer vinculado ao Cognito; `GET /vehicles` é público.
- **AWS Lambda (`create-simulation`, `list-simulations` e `list-vehicles`):**
  - `POST /simulations`: Valida os dados da simulação, persiste o registro inicial com status `RECEIVED` no DynamoDB e responde 202.
  - `GET /vehicles` (`list-vehicles`, público): catálogo lido da `VehiclesTable`, populada no deploy a partir de `data/products.json`.
  - `GET /simulations`: Consulta o histórico de simulações do usuário autenticado via chave de partição `PK: USER#<sub>`.
- **Amazon DynamoDB:** duas tabelas On-Demand, `SimulationsTable` (simulações e propostas) e `VehiclesTable` (catálogo).

### 3. Processamento Assíncrono e Resiliência

- **DynamoDB Streams + `publish-events`:** publica no EventBridge depois da gravação, com novas tentativas e DLQ própria. Uma falha no `PutEvents` não afeta a resposta ao cliente.
- **Amazon EventBridge:** Custom Event Bus com regras para enfileirar novas simulações, notificar as processadas e auditar todos os eventos no CloudWatch Logs.
- **Amazon SQS (`ProposalQueue` + `ProposalDlq`):** Desacoplamento entre a ingestão e o processamento, com Dead-Letter Queue configurada para retenção de mensagens não processadas após falhas.
- **AWS Lambda (`process-simulation`):** Consumidor em batch da fila SQS responsável pelo cálculo financeiro (pagamento à vista ou financiamento pela Tabela Price a 1,89% a.m.), e atualização do registro no DynamoDB para `PROCESSED`.
- **Amazon SNS:** Uma regra do EventBridge notifica o tópico a cada `SimulationProcessed`, com envio opcional de alerta por e-mail ao lojista quando configurado via parâmetro `notificationEmail` no deploy.

## Estrutura do Repositório

```text
.
├── backend/
│   ├── create-simulation.mjs    # Handler POST /simulations
│   ├── list-simulations.mjs     # Handler GET /simulations (Query por usuário)
│   ├── process-simulation.mjs   # Consumer SQS (Tabela Price e DynamoDB)
│   ├── publish-events.mjs       # DynamoDB Stream -> EventBridge
│   ├── list-vehicles.mjs        # Handler GET /vehicles
│   ├── lib/
│   │   ├── catalog.mjs          # Leitura do catálogo no DynamoDB
│   │   ├── events.mjs           # Montagem dos eventos de domínio
│   │   └── simulation.mjs       # Regras de negócio e cálculo Tabela Price
│   └── test/
│       ├── events.test.mjs      # Testes dos eventos (node:test)
│       └── simulation.test.mjs  # Testes das regras de negócio (node:test)
├── data/products.json           # Carga inicial do catálogo
├── docs/
│   └── arquitetura-aws.png      # Diagrama da arquitetura serverless
├── infra/
│   ├── bin/app.ts               # Ponto de entrada da aplicação CDK
│   ├── lib/store-stack.ts       # Definição completa da KrissStoreStack
│   ├── cdk.json
│   └── package.json
└── site/
    ├── index.html               # Catálogo de veículos
    ├── produto.html             # Detalhes do veículo selecionado
    ├── checkout.html            # Formulário de simulação de compra
    ├── minhas-simulacoes.html   # Histórico autenticado do cliente
    ├── callback.html            # Retorno OAuth2 / PKCE do Cognito
    ├── 404.html                 # Página de erro
    ├── como-fiz/index.html      # Documentação técnica da arquitetura
    ├── css/style.css
    └── js/                      # Módulos client-side (auth, catalog, checkout, product, simulacoes)
```

## Como Executar e Implantar

### Pré-requisitos

- Node.js 20+
- AWS CLI configurado
- AWS CDK (`npx cdk`)

### 1. Executar testes unitários do backend

Os testes utilizam o runner nativo do Node.js sem dependências externas:

```bash
node --test backend/test/*.test.mjs
```

### 2. Provisionar ou atualizar a infraestrutura na AWS

A partir da pasta `infra/`, instale as dependências e execute o deploy da stack:

```bash
cd infra
npm install
npx cdk deploy
```

Para habilitar o recebimento de notificações por e-mail via SNS durante o deploy (requer confirmar a assinatura no e-mail cadastrado):

```bash
npx cdk deploy -c notificationEmail=seu-email@dominio.com
```

## Como testar

1. Abra a aplicação e crie uma conta (confirme o código enviado por e-mail).
2. Escolha um veículo e envie uma simulação.
3. Em "Minhas simulações", o status passa de `RECEIVED` para `PROCESSED`.
4. No CloudWatch, o log group `/kriss/store-events` mostra os dois eventos.
5. Falhas ficam na `ProposalDlq` (processamento) ou na `StreamDlq` (publicação; guarda a posição no stream, que expira em 24h).

## API

| Rota | Auth | Resposta |
|---|---|---|
| `GET /vehicles` | pública | 200, lista de veículos |
| `POST /simulations` | JWT | 202 `{ id, status, createdAt }`; 400 com `fields` |
| `GET /simulations` | JWT | 200 `{ items }` |

```json
{ "vehicleId": 1, "name": "Maria Silva", "phone": "(14) 99999-0000", "email": "maria@ex.com",
  "payment": "financiamento", "downPayment": 10000, "installments": 24 }
```

## Decisões e limitações

- **Sem carrinho:** cada simulação é de um único carro, como numa compra real de veículo.
- **Entrega pelo menos uma vez:** um evento pode se repetir. O processamento é idempotente, mas o e-mail pode chegar duplicado.
- **Catálogo:** o seed insere e atualiza, mas não apaga veículos removidos do JSON. O seed também sobrescreve edições feitas na tabela quando o JSON muda.

## Remover os recursos

Para evitar custos residuais após a avaliação:

```bash
cd infra
npx cdk destroy
```

## Descoberta por agentes (SEO / UCP)

- `scripts/build-geo.mjs`: gera, a partir de `data/products.json`, uma página estática por veículo (`site/produto-<id>.html`) com JSON-LD (`Product` + `Offer`), além de `sitemap.xml` e `llms.txt`. Roda sozinho antes do `deploy` e do `synth`, e o domínio do CloudFront entra no lugar de `__SITE_URL__` durante o deploy. Como tudo vem da ficha, não há atributo inventado; `backend/test/jsonld.test.mjs` confere cada página contra o catálogo (`UsedCondition` se a quilometragem for maior que zero).
- Os cards da vitrine e o checkout apontam para essas páginas estáticas, legíveis por crawlers e assistentes sem executar JavaScript.
- `site/robots.txt` (inclui `Sitemap:`): libera buscadores e assistentes de IA nas páginas públicas e bloqueia crawlers de treinamento e as áreas de usuário.
- `/.well-known/ucp`: manifesto no formato de perfil do UCP (versão 2026-04-08) com o endpoint da API. Ele **não declara capabilities padrão do UCP**, porque a API não implementa catalog, checkout ou order do protocolo. Os endpoints reais estão na extensão não padrão `x-endpoints`.
