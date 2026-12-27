import { readFileSync } from "node:fs";
import { embed } from "./lib/bedrock.mjs";
import { hibrido, relevante, semCorrespondencia, sugestoes, lexicalScores } from "./lib/vectors.mjs";
import { listVehicles } from "./lib/catalog.mjs";
import { json } from "./lib/simulation.mjs";

const MIN_SCORE = Number(process.env.MIN_SCORE ?? "0.15");
let indice; // índice gerado por scripts/embed-catalog.mjs (cache entre invocações)
try {
  indice = JSON.parse(readFileSync(new URL("./data/embeddings.json", import.meta.url), "utf8"));
} catch {
  indice = null;
}

/** GET /search?q=... (público): busca híbrida (semântica + atributos); cai para busca por termos se o Bedrock ou o índice falharem. */
export const handler = async (event) => {
  const q = event.queryStringParameters?.q?.trim() ?? "";
  if (q.length < 2 || q.length > 200) return json(400, { error: "Informe q com 2 a 200 caracteres" });

  if (indice) {
    try {
      const [vetor, veiculos] = await Promise.all([embed(q), listVehicles()]);
      const ranking = hibrido(vetor, q, indice.items, veiculos, 5);
      const results = ranking.map((r) => ({
        id: Number(r.id),
        score: Number(r.score.toFixed(4)),
        relevante: relevante(r, MIN_SCORE),
      }));
      return json(200, { mode: "semantic", minScore: MIN_SCORE, semCorrespondencia: semCorrespondencia(ranking), sugestoes: semCorrespondencia(ranking) ? sugestoes(q, veiculos) : [], results });
    } catch (err) {
      console.error("Embedding falhou, usando busca por termos", err);
    }
  }
  const results = lexicalScores(q, await listVehicles()).slice(0, 5).map((r) => ({ id: Number(r.id), score: r.score, relevante: true }));
  return json(200, { mode: "lexical", results });
};
