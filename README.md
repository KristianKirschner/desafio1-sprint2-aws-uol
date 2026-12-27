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
node --test "backend/test/*.test.mjs"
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

## IA no catálogo e na busca (Desafio 2)

Tudo roda na região us-east-1, com o Amazon Bedrock. Modelos: **Amazon Nova Pro** (`us.amazon.nova-pro-v1:0`, enriquecimento e chat; o Claude Haiku 4.5 também funciona, via `CHAT_MODEL_ID`, se a conta tiver o formulário da Anthropic liberado) e **Titan Text Embeddings V2** (`amazon.titan-embed-text-v2:0`, 256 dimensões, vetores normalizados).

### Enriquecimento do catálogo

`npm run enrich` (em `infra/`) pede ao modelo, para cada veículo, um resumo, perfis de uso, palavras-chave e 4 perguntas frequentes, usando **somente a ficha**. O resultado vai para `data/enrichment.json` com `"revisado": false`.

Como o modelo pode inventar, há duas travas:

1. O prompt proíbe citar o que não está na ficha (garantia, consumo, donos, itens de série).
2. `scripts/lib/catalogo.mjs` confere o texto gerado: números que não existem na ficha e afirmações proibidas viram `alertas`.

Uma pessoa lê o arquivo e troca `revisado` para `true`. **Só o enriquecimento revisado** entra nas páginas (resumo, FAQ, `FAQPage` e `keywords` no JSON-LD) e nos embeddings. O teste `backend/test/guard.test.mjs` repete a checagem nos itens revisados.

### Busca semântica

1. `npm run embed` gera um vetor por veículo (texto da ficha + enriquecimento revisado) em `data/embeddings.json`, copiado para `backend/data/` e empacotado junto com as Lambdas.
2. `GET /search?q=` (público) transforma a consulta em vetor com o mesmo modelo e calcula a similaridade com cada veículo (produto interno, que equivale ao cosseno com vetores normalizados) e soma um bônus quando a consulta cita atributos da ficha (cor, marca, câmbio, ano). Isso é uma busca **híbrida**: a avaliação inicial mostrou que o embedding sozinho erra consultas por atributo exato, como "carro vermelho". Com poucos veículos, a comparação em memória dispensa um banco vetorial como o OpenSearch Serverless, que teria custo fixo alto.
3. A resposta traz `score` e `relevante`: se a consulta cita atributos da ficha (cor, marca, câmbio), só são relevantes os veículos que têm todos eles; senão vale `score >= MIN_SCORE` ( padrão 0.15, ajustável com `-c minScore=0.2`). **Calibre esse valor** com `npm run eval:search`, que mostra os scores de consultas fora do assunto.
4. Se o Bedrock ou o índice falharem, a própria Lambda responde com busca por termos (`mode: "lexical"`), e a vitrine continua usando o filtro por texto no navegador.
5. Casos tratados: palavras descritivas ("família", "barato") não diluem a pontuação dos atributos; "ou" aceita quem casa com qualquer termo; faixas de preço ("até 50 mil", "acima de R$ 70.000") filtram os veículos; e os atributos citados são combinados com **E**: "prata automático" só lista quem é prata e automático. Se ninguém atende a todos, a API devolve `semCorrespondencia: true` com `sugestoes` (cada atributo e quantos veículos o têm) e o site mostra uma mensagem com botões para buscar por cada um, em vez de exibir carros sem as características pedidas. Limitação conhecida: comparações como "pouca quilometragem" ou sinônimos como "sem embreagem" dependem só do embedding e acertam menos.
6. No site, o campo de busca filtra por texto na hora e, após 400 ms, aplica o resultado semântico: com a ordenação padrão, os mais relevantes aparecem primeiro.

### Avaliação

`npm run eval:search` compara a busca semântica pura com a híbrida em 10 consultas com resposta objetiva derivada da ficha (cor, câmbio, marca, faixa de preço) e 3 consultas fora do assunto, e imprime a precisão e os scores em tabela para o relatório.

### Ordem para gerar tudo

```bash
npm run enrich      # gera data/enrichment.json
# revisar o arquivo e marcar "revisado": true
npm run geo         # regera páginas com FAQ e JSON-LD
npm run embed       # gera os embeddings
npm run deploy
```
