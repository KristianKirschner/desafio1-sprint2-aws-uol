// Gera os embeddings dos veículos com o Titan Text Embeddings V2.
// Uso: node scripts/embed-catalog.mjs   (depois de revisar o enriquecimento)
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync } from "node:fs";
import { embed, EMBED_MODEL, DIMENSIONS } from "./lib/aws-cli.mjs";
import { textoEmbedding, nome } from "./lib/catalogo.mjs";

const root = new URL("../", import.meta.url);
const products = JSON.parse(readFileSync(new URL("data/products.json", root), "utf8"));
const enrFile = new URL("data/enrichment.json", root);
const enr = existsSync(enrFile) ? JSON.parse(readFileSync(enrFile, "utf8")) : {};

const items = {};
for (const p of products) {
  items[p.id] = embed(textoEmbedding(p, enr[p.id])).map((x) => Math.round(x * 1e5) / 1e5);
  console.log(`#${p.id} ${nome(p)}${enr[p.id]?.revisado ? " (com enriquecimento)" : ""}`);
}
const loja = JSON.parse(readFileSync(new URL("data/loja.json", root), "utf8"));
const lojaVetores = {};
for (const d of loja) {
  lojaVetores[d.id] = embed(`${d.titulo}. ${d.texto}`).map((x) => Math.round(x * 1e5) / 1e5);
  console.log(`loja: ${d.titulo}`);
}
const saida = JSON.stringify({ model: EMBED_MODEL, dimensions: DIMENSIONS, items, loja: lojaVetores });
writeFileSync(new URL("data/embeddings.json", root), saida);
mkdirSync(new URL("backend/data/", root), { recursive: true });
writeFileSync(new URL("backend/data/embeddings.json", root), saida); // vai junto com as Lambdas
// dados que as Lambdas de busca e de chat leem em tempo de execução
copyFileSync(new URL("data/loja.json", root), new URL("backend/data/loja.json", root));
if (existsSync(enrFile)) copyFileSync(enrFile, new URL("backend/data/enrichment.json", root));
console.log(`\n${products.length} embeddings gravados em data/ e backend/data/`);
