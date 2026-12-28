// Enriquece o catálogo com o Amazon Nova Pro (Bedrock): resumo, perguntas frequentes e palavras-chave.
// Uso: node scripts/enrich-catalog.mjs [--force]
// Gera data/enrichment.json com "revisado": false. Leia, ajuste e troque para true: só os revisados são usados.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { converse, CHAT_MODEL } from "./lib/aws-cli.mjs";
import { nome, problemas, formaValida } from "./lib/catalogo.mjs";

const root = new URL("../", import.meta.url);
const products = JSON.parse(readFileSync(new URL("data/products.json", root), "utf8"));
const destino = new URL("data/enrichment.json", root);
const atual = existsSync(destino) ? JSON.parse(readFileSync(destino, "utf8")) : {};
const force = process.argv.includes("--force");

export const SYSTEM = `Você redige conteúdo de catálogo para uma loja de carros usados, em português do Brasil.
Use EXCLUSIVAMENTE os dados da ficha técnica recebida. Não invente nenhuma informação.
Regras:
- Não cite números (ano, quilometragem, preço, potência, consumo) que não estejam na ficha.
- Não mencione garantia, histórico de manutenção, número de donos, laudo, IPVA, consumo, itens de série ou opcionais que a ficha não cite.
- Se algo não está na ficha, não escreva sobre isso.
- Texto objetivo, sem adjetivos vazios ("incrível", "imperdível").
- Perguntas frequentes só podem ser respondidas com dados da ficha.
Responda SOMENTE com um JSON válido, sem texto antes ou depois, no formato:
{"resumo": "2 frases objetivas",
 "indicadoPara": ["2 a 3 perfis de uso sustentados pela ficha"],
 "palavrasChave": ["6 a 10 termos de busca em português"],
 "perguntasFrequentes": [{"pergunta": "...", "resposta": "..."}]}
Gere 4 perguntas frequentes.`;

for (const p of products) {
  if (atual[p.id] && !force) { console.log(`#${p.id} já enriquecido (use --force para refazer)`); continue; }
  const { id, imagens, ...ficha } = p;
  let e;
  try {
    const bruto = converse(SYSTEM, `Ficha técnica:\n${JSON.stringify(ficha, null, 2)}`);
    e = JSON.parse(bruto.replace(/^```(?:json)?\s*|\s*```$/g, "").trim());
    if (!formaValida(e)) throw new Error("JSON fora do formato esperado");
  } catch (err) {
    console.error(`#${p.id} ${nome(p)}: ${err.message}`);
    continue;
  }
  atual[p.id] = { ...e, modelo: CHAT_MODEL, alertas: problemas(p, e), revisado: false };
  writeFileSync(destino, JSON.stringify(atual, null, 2) + "\n");
  console.log(`#${p.id} ${nome(p)}: ${atual[p.id].alertas.length ? "ALERTAS: " + atual[p.id].alertas.join(" | ") : "ok"}`);
}
console.log("\nRevise data/enrichment.json e troque \"revisado\" para true nos itens aprovados.");
