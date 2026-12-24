import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../../", import.meta.url);
const page = readFileSync(new URL("site/produto-1.html", root), "utf8");
const ld = JSON.parse(page.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
const ficha = JSON.parse(readFileSync(new URL("data/products.json", root), "utf8")).find((p) => p.id === Number(ld.sku));
const prop = (name) => ld.additionalProperty.find((p) => p.name === name);

test("JSON-LD bate com a ficha do catálogo", () => {
  assert.ok(ficha);
  assert.equal(ld.brand.name, ficha.marca);
  assert.ok(ld.name.startsWith(`${ficha.marca} ${ficha.modelo} ${ficha.versao}`));
  assert.equal(prop("Ano de fabricação").value, String(ficha.anoFabricacao));
  assert.equal(prop("Ano do modelo").value, String(ficha.anoModelo));
  assert.equal(prop("Quilometragem").value, String(ficha.quilometragem));
  assert.equal(prop("Combustível").value, ficha.combustivel);
  assert.equal(prop("Câmbio").value, ficha.cambio);
  assert.equal(prop("Cor").value, ficha.cor);
  assert.equal(Number(ld.offers.price), ficha.preco);
  assert.deepEqual(ld.image, ficha.imagens.map((i) => `__SITE_URL__/${i}`));
});

test("veículo usado não pode declarar condição de novo", () => {
  assert.ok(ficha.quilometragem > 0);
  assert.equal(ld.offers.itemCondition, "https://schema.org/UsedCondition");
});
