import { EventBridgeClient, PutEventsCommand } from "@aws-sdk/client-eventbridge";
import { unmarshall } from "@aws-sdk/util-dynamodb";
import { toEvent } from "./lib/events.mjs";

const events = new EventBridgeClient({});

/** Consome o DynamoDB Stream e publica no EventBridge (entrega "pelo menos uma vez"). */
export const handler = async ({ Records }) => {
  for (const record of Records) {
    try {
      const { DetailType, Detail } = toEvent(unmarshall(record.dynamodb.NewImage));
      const res = await events.send(new PutEventsCommand({
        Entries: [{
          EventBusName: process.env.EVENT_BUS_NAME,
          Source: "kriss.store",
          DetailType,
          Detail: JSON.stringify(Detail),
        }],
      }));
      // PutEvents pode falhar sem lançar exceção
      if (res.FailedEntryCount > 0) throw new Error(res.Entries[0].ErrorMessage);
    } catch (err) {
      console.error("Falha ao publicar evento", record.dynamodb.SequenceNumber, err);
      // para no primeiro erro: o stream reentrega a partir deste registro
      return { batchItemFailures: [{ itemIdentifier: record.dynamodb.SequenceNumber }] };
    }
  }
  return { batchItemFailures: [] };
};
