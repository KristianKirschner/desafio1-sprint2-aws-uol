# Kriss Veículos: Headless Commerce Serverless na AWS

Plataforma de catálogo e simulação de compra e financiamento de veículos seminovos construída com arquitetura serverless orientada a eventos na AWS e provisionada como código (IaC) via AWS CDK.

- **Aplicação publicada:** https://d37g5crl46j62t.cloudfront.net

## Arquitetura

![Diagrama da Arquitetura Serverless](docs/arquitetura-aws.png)

A solução é dividida em três camadas principais provisionadas na stack `KrissStoreStack`:

### 1. Experiência do Usuário e Autenticação

- **Amazon S3 + Amazon CloudFront (OAC):** Hospedagem privada dos ativos estáticos (`HTML`, `CSS`, `JavaScript`, imagens `.webp` e catálogo `products.json`) entregues via HTTPS com Origin Access Control.
- **Amazon Cognito:** User Pool com Hosted UI e fluxo OAuth 2.0 Authorization Code com PKCE para cadastro, login e emissão de tokens JWT.

### 2. API e Persistência

- **Amazon API Gateway (HTTP API):** Exposição dos endpoints REST protegidos por JWT Authorizer vinculado ao Cognito.
- **AWS Lambda (`create-simulation` e `list-simulations`):**
  - `POST /simulations`: Valida os dados da simulação, persiste o registro inicial com status `PENDING` no DynamoDB e publica um evento no EventBridge.
  - `GET /simulations`: Consulta o histórico de simulações do usuário autenticado via chave de partição `PK: USER#<sub>`.
- **Amazon DynamoDB (`SimulationsTable`):** Tabela NoSQL em modo On-Demand para armazenamento das simulações e propostas calculadas.

### 3. Processamento Assíncrono e Resiliência

- **Amazon EventBridge:** Custom Event Bus com regra de roteamento para eventos de criação de simulação.
- **Amazon SQS (`ProposalQueue` + `ProposalDlq`):** Desacoplamento entre a ingestão e o processamento, com Dead-Letter Queue configurada para retenção de mensagens não processadas após falhas.
- **AWS Lambda (`process-simulation`):** Consumidor em batch da fila SQS responsável pelo cálculo financeiro (pagamento à vista ou financiamento pela Tabela Price a 1,89% a.m.), atualização do registro no DynamoDB para `PROCESSED` e disparo de notificação.
- **Amazon SNS:** Publicação de notificação a cada proposta processada, com envio opcional de alerta por e-mail ao lojista quando configurado via parâmetro `notificationEmail` no deploy.

## Estrutura do Repositório

```text
.
├── backend/
│   ├── create-simulation.mjs    # Handler POST /simulations (DynamoDB + EventBridge)
│   ├── list-simulations.mjs     # Handler GET /simulations (Query por usuário)
│   ├── process-simulation.mjs   # Consumer SQS (Tabela Price, DynamoDB e SNS)
│   ├── lib/
│   │   ├── catalog.mjs          # Catálogo base e validação de veículos
│   │   └── simulation.mjs       # Regras de negócio e cálculo Tabela Price
│   └── test/
│       └── simulation.test.mjs  # Testes unitários nativos (node:test)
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
    ├── data/products.json
    └── js/                      # Módulos client-side (auth, catalog, checkout, product, simulacoes)
```

## Como Executar Localmente e Implantar

### Pré-requisitos

- Node.js 20+
- AWS CLI configurado
- AWS CDK (`npx cdk`)

### 1. Executar testes unitários do backend

Os testes utilizam o runner nativo do Node.js sem dependências externas:

```bash
node --test backend/test/simulation.test.mjs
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

### 3. Remover os recursos (Cleanup)

Para evitar custos residuais após a avaliação:

```bash
cd infra
npx cdk destroy
```