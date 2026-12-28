import * as fs from "node:fs";
import * as path from "node:path";
import * as cr from "aws-cdk-lib/custom-resources";
import * as cdk from "aws-cdk-lib";
import { Construct } from "constructs";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as s3deploy from "aws-cdk-lib/aws-s3-deployment";
import * as cloudfront from "aws-cdk-lib/aws-cloudfront";
import * as origins from "aws-cdk-lib/aws-cloudfront-origins";
import * as cognito from "aws-cdk-lib/aws-cognito";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as eventsources from "aws-cdk-lib/aws-lambda-event-sources";
import * as logs from "aws-cdk-lib/aws-logs";
import * as events from "aws-cdk-lib/aws-events";
import * as targets from "aws-cdk-lib/aws-events-targets";
import * as sqs from "aws-cdk-lib/aws-sqs";
import * as sns from "aws-cdk-lib/aws-sns";
import * as subs from "aws-cdk-lib/aws-sns-subscriptions";
import * as apigwv2 from "aws-cdk-lib/aws-apigatewayv2";
import * as integrations from "aws-cdk-lib/aws-apigatewayv2-integrations";
import * as authorizers from "aws-cdk-lib/aws-apigatewayv2-authorizers";

export interface StoreStackProps extends cdk.StackProps {
  notificationEmail?: string;
}

const SITE_DIR = path.join(__dirname, "..", "..", "site");
const BACKEND_DIR = path.join(__dirname, "..", "..", "backend");
const SITE_DIR_GEO = path.join(__dirname, "..", "..", "site");
/** Arquivos do site que carregam __SITE_URL__ e são publicados com a URL real do CloudFront. */
const GEO_FILES = fs
  .readdirSync(SITE_DIR_GEO)
  .filter((f) => /^produto-\d+\.html$/.test(f) || ["index.html", "sitemap.xml", "llms.txt", "robots.txt"].includes(f));
const CHAT_MODEL_ID_PADRAO = "us.amazon.nova-pro-v1:0"; // Nova Pro via perfil de inferência (us-east-1)
const EMBED_MODEL_ID = "amazon.titan-embed-text-v2:0";
const CATALOG_FILE = path.join(__dirname, "..", "..", "data", "products.json");

/** Converte um valor JSON para o formato de atributo do DynamoDB. */
function toAttr(v: unknown): object {
  if (v === null) return { NULL: true };
  if (typeof v === "string") return { S: v };
  if (typeof v === "number") return { N: String(v) };
  if (typeof v === "boolean") return { BOOL: v };
  if (Array.isArray(v)) return { L: v.map(toAttr) };
  return { M: Object.fromEntries(Object.entries(v as object).map(([k, x]) => [k, toAttr(x)])) };
}

export class StoreStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: StoreStackProps = {}) {
    super(scope, id, props);

    // Tudo é "descartável": cdk destroy remove o stack inteiro (importante para o crédito de US$ 20).
    const removal = cdk.RemovalPolicy.DESTROY;

    // ───────────────────────── Front-end: S3 privado + CloudFront ─────────────────────────
    const siteBucket = new s3.Bucket(this, "SiteBucket", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: removal,
      autoDeleteObjects: true,
    });

    // Function de borda: "/como-fiz" -> 301 "/como-fiz/" e "/como-fiz/" -> "/como-fiz/index.html"
    // (S3 como origem REST não resolve index.html de subpastas sozinho).
    const rewriteFn = new cloudfront.Function(this, "DirectoryIndexFn", {
      runtime: cloudfront.FunctionRuntime.JS_2_0,
      comment: "Resolve index.html em subpastas",
      code: cloudfront.FunctionCode.fromInline(`
function handler(event) {
  var req = event.request;
  var uri = req.uri;
  var last = uri.substring(uri.lastIndexOf('/') + 1);
  if (uri.indexOf('/.well-known/') === 0) return req;
  if (uri.endsWith('/')) {
    req.uri = uri + 'index.html';
  } else if (last.indexOf('.') === -1) {
    return { statusCode: 301, statusDescription: 'Moved Permanently', headers: { location: { value: uri + '/' } } };
  }
  return req;
}`),
    });

    const distribution = new cloudfront.Distribution(this, "SiteDistribution", {
      comment: "Kriss Veiculos - site estatico",
      defaultRootObject: "index.html",
      // O público é brasileiro: ALL inclui os edges da América do Sul (o custo extra é irrisório no free tier).
      priceClass: cloudfront.PriceClass.PRICE_CLASS_ALL,
      httpVersion: cloudfront.HttpVersion.HTTP2_AND_3,
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(siteBucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        // Respeita o Cache-Control definido em cada arquivo no deploy (min 1s, default 1d, max 1y).
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
        responseHeadersPolicy: cloudfront.ResponseHeadersPolicy.SECURITY_HEADERS,
        compress: true,
        functionAssociations: [
          { function: rewriteFn, eventType: cloudfront.FunctionEventType.VIEWER_REQUEST },
        ],
      },
      errorResponses: [
        // bucket privado devolve 403 para chave inexistente -> mostramos 404 amigável
        { httpStatus: 403, responseHttpStatus: 404, responsePagePath: "/404.html", ttl: cdk.Duration.minutes(1) },
        { httpStatus: 404, responseHttpStatus: 404, responsePagePath: "/404.html", ttl: cdk.Duration.minutes(1) },
      ],
    });
    const siteUrl = `https://${distribution.distributionDomainName}`;

    // ───────────────────────── Autenticação: Cognito (plus) ─────────────────────────
    const userPool = new cognito.UserPool(this, "UserPool", {
      userPoolName: "kriss-veiculos-clientes",
      selfSignUpEnabled: true,
      signInAliases: { email: true },
      autoVerify: { email: true },
      standardAttributes: { email: { required: true, mutable: false } },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      removalPolicy: removal,
    });

    const userPoolClient = userPool.addClient("WebClient", {
      generateSecret: false, // SPA/JS puro: usa Authorization Code + PKCE
      authFlows: {},
      oAuth: {
        flows: { authorizationCodeGrant: true },
        scopes: [cognito.OAuthScope.OPENID, cognito.OAuthScope.EMAIL, cognito.OAuthScope.PROFILE],
        callbackUrls: [`${siteUrl}/callback.html`, "http://localhost:8080/callback.html"],
        logoutUrls: [`${siteUrl}/`, "http://localhost:8080/"],
      },
      supportedIdentityProviders: [cognito.UserPoolClientIdentityProvider.COGNITO],
      idTokenValidity: cdk.Duration.hours(1),
      accessTokenValidity: cdk.Duration.hours(1),
      refreshTokenValidity: cdk.Duration.days(7),
      preventUserExistenceErrors: true,
    });

    const userPoolDomain = userPool.addDomain("HostedUiDomain", {
      // prefixo precisa ser único globalmente -> usa o ID da conta
      cognitoDomain: { domainPrefix: `kriss-loja-${cdk.Aws.ACCOUNT_ID}` },
    });

    // ───────────────────────── Dados + barramento de eventos ─────────────────────────
    const table = new dynamodb.Table(this, "SimulationsTable", {
      partitionKey: { name: "pk", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "sk", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      stream: dynamodb.StreamViewType.NEW_IMAGE,
      removalPolicy: removal,
    });

    const vehicles = new dynamodb.Table(this, "VehiclesTable", {
      partitionKey: { name: "id", type: dynamodb.AttributeType.NUMBER },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: removal,
    });

    // Seed do catálogo (BatchWriteItem aceita até 25 itens por chamada)
    const catalog: { id: number }[] = JSON.parse(fs.readFileSync(CATALOG_FILE, "utf8"));
    const catalogHash = cdk.FileSystem.fingerprint(CATALOG_FILE);
    for (let i = 0; i < catalog.length; i += 25) {
      const seed: cr.AwsSdkCall = {
        service: "DynamoDB",
        action: "batchWriteItem",
        parameters: {
          RequestItems: {
            [vehicles.tableName]: catalog.slice(i, i + 25).map((item) => ({
              PutRequest: { Item: (toAttr(item) as { M: object }).M },
            })),
          },
        },
        physicalResourceId: cr.PhysicalResourceId.of(`seed-${i}-${catalogHash}`),
      };
      new cr.AwsCustomResource(this, `SeedVehicles${i}`, {
        onCreate: seed,
        onUpdate: seed,
        policy: cr.AwsCustomResourcePolicy.fromStatements([
          new cdk.aws_iam.PolicyStatement({ actions: ["dynamodb:BatchWriteItem"], resources: [vehicles.tableArn] }),
        ]),
      });
    }

    const bus = new events.EventBus(this, "StoreBus", { eventBusName: "kriss-store-bus" });

    // ───────────────────────── Lambdas ─────────────────────────
    const commonFn: Omit<lambda.FunctionProps, "handler" | "logGroup"> = {
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64, // ~20% mais barato
      code: lambda.Code.fromAsset(BACKEND_DIR, { exclude: ["test", "*.md", "node_modules"] }),
      memorySize: 256,
      timeout: cdk.Duration.seconds(10),
      environment: {
        TABLE_NAME: table.tableName,
        EVENT_BUS_NAME: bus.eventBusName,
        VEHICLES_TABLE: vehicles.tableName,
        NODE_OPTIONS: "--enable-source-maps",
      },
    };
    const mkLogs = (name: string) =>
      new logs.LogGroup(this, `${name}Logs`, { retention: logs.RetentionDays.ONE_WEEK, removalPolicy: removal });

    const createFn = new lambda.Function(this, "CreateSimulationFn", {
      ...commonFn,
      handler: "create-simulation.handler",
      logGroup: mkLogs("CreateSimulation"),
      description: "POST /simulations: valida e grava a simulação",
    });
    const listFn = new lambda.Function(this, "ListSimulationsFn", {
      ...commonFn,
      handler: "list-simulations.handler",
      logGroup: mkLogs("ListSimulations"),
      description: "GET /simulations: histórico do usuário logado",
    });
    const processFn = new lambda.Function(this, "ProcessSimulationFn", {
      ...commonFn,
      handler: "process-simulation.handler",
      logGroup: mkLogs("ProcessSimulation"),
      description: "Consome a fila, calcula e grava a proposta",
      environment: { ...commonFn.environment, MONTHLY_RATE: "0.0189" },
    });

    const vehiclesFn = new lambda.Function(this, "ListVehiclesFn", {
      ...commonFn,
      handler: "list-vehicles.handler",
      logGroup: mkLogs("ListVehicles"),
      description: "GET /vehicles: catálogo público",
    });
    const publishFn = new lambda.Function(this, "PublishEventsFn", {
      ...commonFn,
      handler: "publish-events.handler",
      logGroup: mkLogs("PublishEvents"),
      description: "DynamoDB Stream -> EventBridge",
    });
    const streamDlq = new sqs.Queue(this, "StreamDlq", { retentionPeriod: cdk.Duration.days(14), removalPolicy: removal });
    publishFn.addEventSource(
      new eventsources.DynamoEventSource(table, {
        startingPosition: lambda.StartingPosition.TRIM_HORIZON,
        batchSize: 10,
        retryAttempts: 10,
        reportBatchItemFailures: true,
        onFailure: new eventsources.SqsDlq(streamDlq),
        filters: [
          lambda.FilterCriteria.filter({
            eventName: lambda.FilterRule.isEqual("INSERT"),
            dynamodb: { NewImage: { status: { S: lambda.FilterRule.isEqual("RECEIVED") } } },
          }),
          lambda.FilterCriteria.filter({
            eventName: lambda.FilterRule.isEqual("MODIFY"),
            dynamodb: { NewImage: { status: { S: lambda.FilterRule.isEqual("PROCESSED") } } },
          }),
        ],
      })
    );

    const searchFn = new lambda.Function(this, "SearchFn", {
      ...commonFn,
      handler: "search.handler",
      logGroup: mkLogs("Search"),
      description: "GET /search: busca semântica (Titan Embeddings no Bedrock)",
      environment: { ...commonFn.environment, EMBED_MODEL_ID: EMBED_MODEL_ID, MIN_SCORE: String(this.node.tryGetContext("minScore") ?? "0.15") },
    });
    vehicles.grantReadData(searchFn); // só para a busca por termos (reserva)
    searchFn.addToRolePolicy(
      new cdk.aws_iam.PolicyStatement({
        actions: ["bedrock:InvokeModel"],
        resources: [`arn:aws:bedrock:${this.region}::foundation-model/${EMBED_MODEL_ID}`],
      })
    );

    const chatModelId: string = this.node.tryGetContext("chatModelId") ?? CHAT_MODEL_ID_PADRAO;
    const chatFn = new lambda.Function(this, "ChatFn", {
      ...commonFn,
      handler: "chat.handler",
      logGroup: mkLogs("Chat"),
      description: "POST /chat: assistente RAG (Titan Embeddings + modelo de chat no Bedrock)",
      memorySize: 512,
      timeout: cdk.Duration.seconds(28),
      environment: { ...commonFn.environment, EMBED_MODEL_ID: EMBED_MODEL_ID, CHAT_MODEL_ID: chatModelId },
    });
    vehicles.grantReadData(chatFn);
    const chatBaseModel = chatModelId.replace(/^(us|eu|apac|global)\./, ""); // perfil de inferência -> modelo base
    chatFn.addToRolePolicy(
      new cdk.aws_iam.PolicyStatement({
        actions: ["bedrock:InvokeModel"],
        resources: [
          `arn:aws:bedrock:${this.region}::foundation-model/${EMBED_MODEL_ID}`,
          `arn:aws:bedrock:*::foundation-model/${chatBaseModel}`,
          `arn:aws:bedrock:${this.region}:${this.account}:inference-profile/${chatModelId}`,
        ],
      })
    );

    vehicles.grantReadData(createFn);
    vehicles.grantReadData(vehiclesFn);
    table.grantWriteData(createFn);
    table.grantReadData(listFn);
    table.grantWriteData(processFn);
    bus.grantPutEventsTo(publishFn);

    // ───────────────────────── Eventos: EventBridge -> SQS -> Lambda ─────────────────────────
    const dlq = new sqs.Queue(this, "ProposalDlq", { retentionPeriod: cdk.Duration.days(14), removalPolicy: removal });
    const queue = new sqs.Queue(this, "ProposalQueue", {
      visibilityTimeout: cdk.Duration.seconds(60),
      deadLetterQueue: { queue: dlq, maxReceiveCount: 3 },
      removalPolicy: removal,
    });

    new events.Rule(this, "SimulationRequestedRule", {
      eventBus: bus,
      description: "SimulationRequested -> fila de propostas",
      eventPattern: { source: ["kriss.store"], detailType: ["SimulationRequested"] },
      targets: [new targets.SqsQueue(queue)],
    });

    processFn.addEventSource(
      new eventsources.SqsEventSource(queue, { batchSize: 5, reportBatchItemFailures: true })
    );

    // Notificação por e-mail (opcional) quando uma simulação é processada
    const topic = new sns.Topic(this, "SellerTopic", { displayName: "Kriss Veículos - novas simulações" });
    if (props.notificationEmail) {
      topic.addSubscription(new subs.EmailSubscription(props.notificationEmail));
    }
    new events.Rule(this, "SimulationProcessedNotifyRule", {
      eventBus: bus,
      description: "SimulationProcessed -> SNS (e-mail ao vendedor)",
      eventPattern: { source: ["kriss.store"], detailType: ["SimulationProcessed"] },
      targets: [
        new targets.SnsTopic(topic, {
          message: events.RuleTargetInput.fromText(
            `Nova simulação ${events.EventField.fromPath("$.detail.simulationId")}: ` +
              `${events.EventField.fromPath("$.detail.vehicleLabel")} ` +
              `(pagamento: ${events.EventField.fromPath("$.detail.payment")}). ` +
              `Consulte os dados do cliente na tabela DynamoDB.`
          ),
        }),
      ],
    });

    // Auditoria: todos os eventos da loja ficam visíveis no CloudWatch Logs (ótimo para demonstrar o fluxo)
    const auditLogs = new logs.LogGroup(this, "EventsAuditLogs", {
      logGroupName: "/kriss/store-events",
      retention: logs.RetentionDays.ONE_WEEK,
      removalPolicy: removal,
    });
    new events.Rule(this, "AuditRule", {
      eventBus: bus,
      description: "Todos os eventos -> CloudWatch Logs",
      eventPattern: { source: ["kriss.store"] },
      targets: [new targets.CloudWatchLogGroup(auditLogs)],
    });

    // ───────────────────────── API HTTP + autorizador Cognito ─────────────────────────
    const api = new apigwv2.HttpApi(this, "HttpApi", {
      apiName: "kriss-store-api",
      corsPreflight: {
        allowOrigins: [siteUrl, "http://localhost:8080"],
        allowMethods: [apigwv2.CorsHttpMethod.GET, apigwv2.CorsHttpMethod.POST, apigwv2.CorsHttpMethod.OPTIONS],
        allowHeaders: ["authorization", "content-type"],
        maxAge: cdk.Duration.hours(1),
      },
    });
    const jwtAuth = new authorizers.HttpUserPoolAuthorizer("CognitoAuthorizer", userPool, {
      userPoolClients: [userPoolClient],
    });
    api.addRoutes({
      path: "/vehicles",
      methods: [apigwv2.HttpMethod.GET],
      integration: new integrations.HttpLambdaIntegration("VehiclesInt", vehiclesFn),
    });
    const chatRoutes = api.addRoutes({
      path: "/chat",
      methods: [apigwv2.HttpMethod.POST],
      integration: new integrations.HttpLambdaIntegration("ChatInt", chatFn),
    });
    api.addRoutes({
      path: "/search",
      methods: [apigwv2.HttpMethod.GET],
      integration: new integrations.HttpLambdaIntegration("SearchInt", searchFn),
    });
    api.addRoutes({
      path: "/simulations",
      methods: [apigwv2.HttpMethod.POST],
      integration: new integrations.HttpLambdaIntegration("CreateInt", createFn),
      authorizer: jwtAuth,
    });
    api.addRoutes({
      path: "/simulations",
      methods: [apigwv2.HttpMethod.GET],
      integration: new integrations.HttpLambdaIntegration("ListInt", listFn),
      authorizer: jwtAuth,
    });
    // Freio de gastos: limita requisições mesmo sob abuso
    (api.defaultStage!.node.defaultChild as apigwv2.CfnStage).defaultRouteSettings = {
      throttlingRateLimit: 20,
      throttlingBurstLimit: 40,
    };
    // /chat é pública e chama um modelo pago: limite próprio, menor que o global
    const defaultStage = api.defaultStage!.node.defaultChild as apigwv2.CfnStage;
    defaultStage.routeSettings = {
      "POST /chat": { ThrottlingRateLimit: 5, ThrottlingBurstLimit: 10 }, // routeSettings é repassado cru ao CloudFormation: nomes em PascalCase
    };
    // O estágio só pode configurar a rota depois que ela existe (senão o deploy falha com 404)
    chatRoutes.forEach((route) => defaultStage.addResourceDependency(route.node.defaultChild as apigwv2.CfnRoute));

    // ───────────────────────── Deploy do site (3 etapas, cada uma com seu Cache-Control) ─────────────────────────
    // 1) Imagens: raramente mudam -> cache longo no navegador e no edge.
    const assetsDeploy = new s3deploy.BucketDeployment(this, "DeployAssets", {
      sources: [s3deploy.Source.asset(path.join(SITE_DIR, "assets"))],
      destinationBucket: siteBucket,
      destinationKeyPrefix: "assets",
      cacheControl: [s3deploy.CacheControl.fromString("public, max-age=604800, s-maxage=31536000")],
      prune: true,
    });

    // 2) HTML/CSS/JS/JSON: navegador SEMPRE revalida (max-age=0); o edge guarda por 1 dia (s-maxage)
    //    e é limpo pela invalidação a cada deploy.
    const pagesDeploy = new s3deploy.BucketDeployment(this, "DeployPages", {
      sources: [s3deploy.Source.asset(SITE_DIR, { exclude: ["assets/**", "config.json", ...GEO_FILES] })],
      destinationBucket: siteBucket,
      cacheControl: [s3deploy.CacheControl.fromString("public, max-age=0, s-maxage=86400, must-revalidate")],
      prune: false, // prune=true apagaria assets/ e config.json (outros deployments no mesmo bucket)
      distribution,
      distributionPaths: ["/*"],
    });

    // 3) config.json gerado com os valores reais do stack (API, Cognito). Nunca fica em cache.
    //    Roda por último e dispara UMA invalidação de "/*" no CloudFront.
    const configDeploy = new s3deploy.BucketDeployment(this, "DeployConfig", {
      sources: [
        // Páginas GEO (geradas por scripts/build-geo.mjs): o domínio do CloudFront só existe no deploy
        ...GEO_FILES.map((name) =>
          s3deploy.Source.data(name, fs.readFileSync(path.join(SITE_DIR, name), "utf8").replaceAll("__SITE_URL__", siteUrl))
        ),
        s3deploy.Source.jsonData("config.json", {
          region: this.region,
          apiUrl: api.apiEndpoint,
          cognito: {
            clientId: userPoolClient.userPoolClientId,
            domain: userPoolDomain.baseUrl(),
          },
        }),
      ],
      destinationBucket: siteBucket,
      cacheControl: [s3deploy.CacheControl.noCache()],
      prune: false,
      distribution,
      distributionPaths: ["/*"],
    });
    configDeploy.node.addDependency(assetsDeploy, pagesDeploy);

    // Manifesto UCP (/.well-known/ucp): sem extensão, então precisa de content-type explícito
    const ucpDeploy = new s3deploy.BucketDeployment(this, "DeployUcp", {
      sources: [
        s3deploy.Source.jsonData(".well-known/ucp", {
          ucp: {
            version: "2026-04-08",
            services: {
              "dev.ucp.shopping": [
                {
                  version: "2026-04-08",
                  spec: "https://ucp.dev/2026-04-08/specification/overview",
                  transport: "rest",
                  endpoint: api.apiEndpoint,
                },
              ],
            },
            // Nenhuma capability padrão do UCP é declarada: a API não implementa catalog/checkout/order do UCP.
            capabilities: {},
          },
          // Extensão não padrão: endpoints reais da API da loja
          "x-endpoints": [
            { method: "GET", path: "/vehicles", auth: "none", description: "Lista o estoque de veículos" },
            { method: "GET", path: "/search?q=", auth: "none", description: "Busca semântica no estoque (texto livre)" },
            { method: "POST", path: "/chat", auth: "none", description: "Assistente virtual (RAG) sobre o estoque e a loja; corpo { message, history }" },
            { method: "POST", path: "/simulations", auth: "jwt", description: "Cria uma simulação de compra" },
            { method: "GET", path: "/simulations", auth: "jwt", description: "Lista as simulações do usuário" },
          ],
          "x-auth": { type: "oauth2", provider: "amazon-cognito", flow: "authorization_code_pkce", token: "Bearer JWT" },
        }),
      ],
      destinationBucket: siteBucket,
      contentType: "application/json",
      cacheControl: [s3deploy.CacheControl.noCache()],
      prune: false,
      distribution,
      distributionPaths: ["/.well-known/*"],
    });
    ucpDeploy.node.addDependency(configDeploy);

    // ───────────────────────── Outputs ─────────────────────────
    new cdk.CfnOutput(this, "SiteUrl", { value: siteUrl, description: "URL pública da loja" });
    new cdk.CfnOutput(this, "ApiUrl", { value: api.apiEndpoint });
    new cdk.CfnOutput(this, "DistributionId", { value: distribution.distributionId });
    new cdk.CfnOutput(this, "UserPoolId", { value: userPool.userPoolId });
    new cdk.CfnOutput(this, "UserPoolClientId", { value: userPoolClient.userPoolClientId });
    new cdk.CfnOutput(this, "CognitoDomain", { value: userPoolDomain.baseUrl() });
    new cdk.CfnOutput(this, "SiteBucketName", { value: siteBucket.bucketName });
    new cdk.CfnOutput(this, "SimulationsTableName", { value: table.tableName });
    new cdk.CfnOutput(this, "DeadLetterQueueUrl", { value: dlq.queueUrl });
  }
}
