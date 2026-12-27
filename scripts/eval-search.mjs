// Avalia a busca semântica contra critérios objetivos tirados da ficha. Uso: node scripts/eval-search.mjs
import { readFileSync } from "node:fs";
import { embed } from "./lib/aws-cli.mjs";
import { topK, hibrido, relevante, semCorrespondencia } from "../backend/lib/vectors.mjs";
import { nome } from "./lib/catalogo.mjs";

const root = new URL("../", import.meta.url);
const products = JSON.parse(readFileSync(new URL("data/products.json", root), "utf8"));
const { items } = JSON.parse(readFileSync(new URL("data/embeddings.json", root), "utf8"));

const consultas = [
  ["carro automático", (p) => p.cambio === "Automático"],
  ["carro branco", (p) => p.cor === "Branco"],
  ["carro vermelho", (p) => p.cor === "Vermelho"],
  ["carro prata com câmbio manual", (p) => p.cor === "Prata" && p.cambio === "Manual"],
  ["veículo barato, até 50 mil reais", (p) => p.preco <= 50000],
  ["carro com pouca quilometragem", (p) => p.quilometragem < 45000],
  ["modelo mais novo, 2023 ou 2024", (p) => p.anoModelo >= 2023],
  ["carro da Volkswagen", (p) => p.marca === "Volkswagen"],
  ["carro da Fiat", (p) => p.marca === "Fiat"],
  ["carro com câmbio sem embreagem", (p) => p.cambio === "Automático"],
  ["carro prata automático (não existe no estoque)", (p) => p.cor === "Prata" && p.cambio === "Automático"],
];
const negativas = ["receita de bolo de chocolate", "passagem aérea para Lisboa", "como trocar o pneu de uma bicicleta"];

const nomeDe = (id) => nome(products.find((p) => p.id === Number(id)));
const linhas = [];
let exibidosOk = 0, exibidosTotal = 0, somaS = 0, somaH = 0, top1S = 0, top1H = 0;
for (const [q, esperado] of consultas) {
  const certos = new Set(products.filter(esperado).map((p) => p.id));
  if (certos.size === 0) { // consulta sem resposta no estoque: o certo é não exibir ninguém
    const r5 = hibrido(embed(q), q, items, products, 5);
    linhas.push(`| ${q} | 0 | - | - | exibidos: ${r5.filter((r) => relevante(r, 0.15)).length}${semCorrespondencia(r5) ? " (avisa que não há correspondência)" : ""} | - |`);
    continue;
  }
  const k = certos.size;
  const v = embed(q);
  const sem = topK(v, items, k);
  const hib = hibrido(v, q, items, products, k);
  const acertos = (rank) => rank.filter((r) => certos.has(Number(r.id))).length;
  somaS += acertos(sem) / k; somaH += acertos(hib) / k;
  if (certos.has(Number(sem[0].id))) top1S++;
  if (certos.has(Number(hib[0].id))) top1H++;
  const ranking5 = hibrido(v, q, items, products, 5);
  const exibidos = ranking5.filter((r) => relevante(r, 0.15)); // o que o site mostraria
  const certosExibidos = exibidos.filter((r) => certos.has(Number(r.id))).length;
  exibidosOk += certosExibidos; exibidosTotal += exibidos.length;
  linhas.push(`| ${q} | ${k} | ${acertos(sem)}/${k} | ${acertos(hib)}/${k} | ${certosExibidos}/${exibidos.length} | ${nomeDe(hib[0].id)} |`);
}
console.log("| Consulta | Esperados | Semântica pura | Híbrida | Exibidos no site (corretos/total) | 1º resultado (híbrida) |\n|---|---|---|---|---|---|");
console.log(linhas.join("\n"));
const n = consultas.filter(([, e]) => products.some(e)).length;
console.log(`\nPrecisão média (R-precision): semântica ${(somaS / n).toFixed(2)} · híbrida ${(somaH / n).toFixed(2)}`);
console.log(`Veículos exibidos no site: ${exibidosOk}/${exibidosTotal} corretos (precisão ${(exibidosOk / exibidosTotal).toFixed(2)})`);
console.log(`1º resultado correto: semântica ${top1S}/${n} · híbrida ${top1H}/${n}`);

console.log("\nConsultas fora do assunto (para calibrar MIN_SCORE): maior score híbrido de cada uma");
for (const q of negativas) {
  const r = hibrido(embed(q), q, items, products, 5);
  console.log(`- ${q}: maior score ${r[0].score.toFixed(3)}; exibiria ${r.filter((x) => relevante(x, 0.15)).length} veículos`);
}
