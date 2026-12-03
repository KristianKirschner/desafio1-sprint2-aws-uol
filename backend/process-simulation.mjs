import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { EventBridgeClient, PutEventsCommand } from "@aws-sdk/client-eventbridge";
import { calculateProposal } from "./lib/simulation.mjs";

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const events = new EventBridgeClient({});
const MONTHLY_RATE = Number(process.env.MONTHLY_RATE ?? "0.0189");

/**
 * Consumidor da fila SQS (alimentada pela regra do EventBridge para "SimulationRequested").
 * Calcula a proposta, atualiza o item e publica "SimulationProcessed".
 * Idempotente: a atualização condicional só ocorre se o status ainda for RECEIVED.
 */
export const handler = async (sqsEvent) => {
  const batchItemFailures = [];

  for (const record of sqsEvent.Records) {
    try {
      const { detail } = JSON.parse(record.body); // envelope do EventBridge
      const proposal = calculateProposal(
        {
          price: detail.price,
          payment: detail.payment,
          downPayment: detail.downPayment,
          installments: detail.installments,
        },
        MONTHLY_RATE
      );

      try {
        await ddb.send(
          new UpdateCommand({
            TableName: process.env.TABLE_NAME,
            Key: { pk: detail.pk, sk: detail.sk },
            UpdateExpression: "SET #s = :done, proposal = :p, processedAt = :t",
            ConditionExpression: "#s = :received",
            ExpressionAttributeNames: { "#s": "status" },
            ExpressionAttributeValues: {
              ":done": "PROCESSED",
              ":received": "RECEIVED",
              ":p": proposal,
              ":t": new Date().toISOString(),
            },
          })
        );
      } catch (err) {
        if (err.name === "ConditionalCheckFailedException") continue; // já processado (reentrega)
        throw err;
      }

      await events.send(
        new PutEventsCommand({
          Entries: [
            {
              EventBusName: process.env.EVENT_BUS_NAME,
              Source: "kriss.store",
              DetailType: "SimulationProcessed",
              Detail: JSON.stringify({
                simulationId: detail.simulationId,
                vehicleLabel: detail.vehicleLabel,
                payment: detail.payment,
                proposal,
              }),
            },
          ],
        })
      );
    } catch (err) {
      console.error("Falha ao processar", record.messageId, err);
      batchItemFailures.push({ itemIdentifier: record.messageId });
    }
  }

  return { batchItemFailures };
};
