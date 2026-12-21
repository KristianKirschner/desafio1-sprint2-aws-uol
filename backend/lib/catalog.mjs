import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, ScanCommand } from "@aws-sdk/lib-dynamodb";

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));

export async function getVehicle(id) {
  if (!Number.isInteger(id)) return undefined;
  const res = await ddb.send(new GetCommand({ TableName: process.env.VEHICLES_TABLE, Key: { id } }));
  return res.Item;
}

/** Scan paginado: suficiente para um estoque pequeno. */
export async function listVehicles() {
  const items = [];
  let lastKey;
  do {
    const res = await ddb.send(new ScanCommand({ TableName: process.env.VEHICLES_TABLE, ExclusiveStartKey: lastKey }));
    items.push(...res.Items);
    lastKey = res.LastEvaluatedKey;
  } while (lastKey);
  return items.sort((a, b) => a.id - b.id);
}
