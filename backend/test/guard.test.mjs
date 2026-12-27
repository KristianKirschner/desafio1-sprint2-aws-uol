import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { problemas, formaValida } from "../../scripts/lib/catalogo.mjs";

const root = new URL("../../", import.meta.url);
const catalogo = JSON.parse(readFileSync(new URL("data/products.json", root), "utf8"));
const base = { resumo: "Celta 2013/2014 com 161.700 km.", indicadoPara: ["uso urbano"], palavrasChave: ["celta"], perguntasFrequentes: [{ pergunta: "Qual o câmbio?", resposta: "Manual." }] };

test("texto fiel à ficha passa na checagem", () => {
  assert.deepEqual(problemas(catalogo[0], base), []);
});

test("número e afirmação fora da ficha são apontados", () => {
  const p = problemas(catalogo[0], { ...base, resumo: "Tem 2 anos de garantia e 85 cv." });
  assert.ok(p.some((x) => x.includes("85")));
  assert.ok(p.some((x) => x.includes("garantia")));
});

test("formaValida exige os campos", () => {
  assert.ok(formaValida(base));
  assert.equal(formaValida({ resumo: "x" }), false);
});

test("enriquecimentos revisados passam na checagem", { skip: !existsSync(new URL("data/enrichment.json", root)) }, () => {
  const enr = JSON.parse(readFileSync(new URL("data/enrichment.json", root), "utf8"));
  for (const [id, e] of Object.entries(enr).filter(([, e]) => e.revisado)) {
    assert.ok(formaValida(e), `#${id} fora do formato`);
    assert.deepEqual(problemas(catalogo.find((p) => p.id === Number(id)), e), [], `#${id} com alertas`);
  }
});
