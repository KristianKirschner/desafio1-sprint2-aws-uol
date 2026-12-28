import { readFileSync } from "node:fs";
import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import { embed } from "./lib/bedrock.mjs";
import { hibrido, faixaDePreco } from "./lib/vectors.mjs";
import { listVehicles } from "./lib/catalog.mjs";
import { json } from "./lib/simulation.mjs";
import { SYSTEM_PROMPT, montarContexto, topLoja, sanitizarHistorico, numerosForaDoContexto, fontesCitadas, limparMarkdown, removerMencoesAoContexto } from "./lib/rag.mjs";

const CHAT_MODEL_ID = process.env.CHAT_MODEL_ID ?? "us.amazon.nova-pro-v1:0";
const bedrock = new BedrockRuntimeClient({});

const ler = (arquivo, padrao) => {
  try { return JSON.parse(readFileSync(new URL(`./data/${arquivo}`, import.meta.url), "utf8")); } catch { return padrao; }
};
const indice = ler("embeddings.json", null); // gerado por scripts/embed-catalog.mjs
const enriquecimento = ler("enrichment.json", {});
const loja = ler("loja.json", []);

/** POST /chat { message, history }: assistente RAG sobre o estoque e a loja. */
export const handler = async (event) => {
  let body;
  try { body = JSON.parse(event.body ?? "{}"); } catch { return json(400, { error: "JSON inválido" }); }
  const pergunta = typeof body.message === "string" ? body.message.trim() : "";
  if (pergunta.length < 2 || pergunta.length > 500) return json(400, { error: "A mensagem deve ter de 2 a 500 caracteres" });
  if (!indice) return json(503, { error: "O assistente ainda não foi configurado (índice ausente)" });

  const historico = sanitizarHistorico(body.history);
  try {
    // 1. Recuperação: a consulta inclui a pergunta anterior do cliente, para entender "e o preço dele?"
    const anterior = [...historico].reverse().find((m) => m.role === "user")?.text ?? "";
    const consulta = `${anterior} ${pergunta}`.trim();
    const [vetor, estoque] = await Promise.all([embed(consulta), listVehicles()]);
    const faixa = faixaDePreco(consulta);
    const ranking = hibrido(vetor, consulta, indice.items, estoque, 3).filter((r) => !r.fora || !faixa);
    const recuperados = ranking.map((r) => estoque.find((v) => String(v.id) === r.id)).filter(Boolean);
    const docsLoja = topLoja(vetor, indice.loja, loja, 2);

    // 2. Geração com o contexto recuperado
    const contexto = montarContexto({ estoque, recuperados, enriquecimento, loja: docsLoja, faixa: faixaDePreco(pergunta) });
    const mensagens = [
      ...historico.map((m) => ({ role: m.role, content: [{ text: m.text }] })),
      { role: "user", content: [{ text: `<contexto>\n${contexto}\n</contexto>\n\n<pergunta>\n${pergunta}\n</pergunta>` }] },
    ];
    const res = await bedrock.send(new ConverseCommand({
      modelId: CHAT_MODEL_ID,
      system: [{ text: SYSTEM_PROMPT }],
      messages: mensagens,
      inferenceConfig: { maxTokens: 600, temperature: 0.2 },
    }));
    const reply = removerMencoesAoContexto(limparMarkdown((res.output?.message?.content ?? []).map((b) => b.text ?? "").join("")));
    if (!reply) throw new Error("resposta vazia do modelo");

    // 3. Checagem de fundamentação: valores que não estão no contexto viram um aviso para o cliente
    const foraDoContexto = numerosForaDoContexto(reply, contexto, pergunta);
    if (foraDoContexto.length) console.warn("Números fora do contexto:", foraDoContexto, "pergunta:", pergunta);
    return json(200, { reply, fontes: fontesCitadas(reply, estoque), aviso: foraDoContexto.length > 0 });
  } catch (err) {
    console.error("Falha no chat", err);
    return json(503, { error: "O assistente está indisponível no momento. Tente novamente em instantes." });
  }
};
