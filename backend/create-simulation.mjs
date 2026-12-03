import { randomUUID } from "node:crypto";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, PutCommand } from "@aws-sdk/lib-dynamodb";
import { EventBridgeClient, PutEventsCommand } from "@aws-sdk/client-eventbridge";
import { getCatalog } from "./lib/catalog.mjs";
import { validateRequest, vehicleLabel, json } from "./lib/simulation.mjs";

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const events = new EventBridgeClient({});

/** POST /simulations  (protegido por Cognito JWT) */
export const handler = async (event) => {
  const claims = event.requestContext?.authorizer?.jwt?.claims;
  if (!claims?.sub) return json(401, { message: "Não autenticado" });

  let body;
  try {
    body = JSON.parse(event.body ?? "{}");
  } catch {
    return json(400, { message: "JSON inválido" });
  }

  const catalog = await getCatalog();
  const { value, errors } = validateRequest(body, catalog);
  if (errors) return json(400, { message: "Dados inválidos", fields: errors });

  const id = randomUUID();
  const createdAt = new Date().toISOString();
  const item = {
    pk: `USER#${claims.sub}`,
    sk: `SIM#${createdAt}#${id}`,
    id,
    status: "RECEIVED",
    createdAt,
    customer: { name: value.name, phone: value.phone, email: value.email },
    vehicleId: value.vehicle.id,
    vehicleLabel: vehicleLabel(value.vehicle),
    price: value.vehicle.preco,
    payment: value.payment,
    downPayment: value.downPayment,
    installments: value.installments,
  };

  await ddb.send(new PutCommand({ TableName: process.env.TABLE_NAME, Item: item }));

  // O evento NÃO carrega dados pessoais — só o necessário para processar.
  await events.send(
    new PutEventsCommand({
      Entries: [
        {
          EventBusName: process.env.EVENT_BUS_NAME,
          Source: "kriss.store",
          DetailType: "SimulationRequested",
          Detail: JSON.stringify({
            simulationId: id,
            pk: item.pk,
            sk: item.sk,
            vehicleLabel: item.vehicleLabel,
            price: item.price,
            payment: item.payment,
            downPayment: item.downPayment,
            installments: item.installments,
          }),
        },
      ],
    })
  );

  return json(202, { id, status: item.status, createdAt });
};
