import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { json } from "./lib/simulation.mjs";

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));

/** GET /simulations  (protegido por Cognito JWT) — só retorna itens do próprio usuário */
export const handler = async (event) => {
  const sub = event.requestContext?.authorizer?.jwt?.claims?.sub;
  if (!sub) return json(401, { message: "Não autenticado" });

  const res = await ddb.send(
    new QueryCommand({
      TableName: process.env.TABLE_NAME,
      KeyConditionExpression: "pk = :pk",
      ExpressionAttributeValues: { ":pk": `USER#${sub}` },
      ScanIndexForward: false,
      Limit: 20,
    })
  );

  const items = (res.Items ?? []).map(({ pk, sk, customer, ...rest }) => rest);
  return json(200, { items });
};
