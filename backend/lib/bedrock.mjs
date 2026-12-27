import { BedrockRuntimeClient, InvokeModelCommand } from "@aws-sdk/client-bedrock-runtime";

const client = new BedrockRuntimeClient({});
export const EMBED_MODEL_ID = process.env.EMBED_MODEL_ID ?? "amazon.titan-embed-text-v2:0";
export const DIMENSIONS = 256;

/** Vetor da consulta (mesmo modelo e dimensão usados no índice). */
export async function embed(text) {
  const res = await client.send(new InvokeModelCommand({
    modelId: EMBED_MODEL_ID,
    contentType: "application/json",
    accept: "application/json",
    body: JSON.stringify({ inputText: text, dimensions: DIMENSIONS, normalize: true }),
  }));
  return JSON.parse(new TextDecoder().decode(res.body)).embedding;
}
