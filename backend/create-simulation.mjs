import { randomUUID } from "node:crypto";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, PutCommand } from "@aws-sdk/lib-dynamodb";
import { getVehicle } from "./lib/catalog.mjs";
import { validateRequest, vehicleLabel, json } from "./lib/simulation.mjs";

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));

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

  const vehicle = await getVehicle(Number(body?.vehicleId));
  const { value, errors } = validateRequest(body, vehicle ? [vehicle] : []);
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

  return json(202, { id, status: item.status, createdAt });
};
