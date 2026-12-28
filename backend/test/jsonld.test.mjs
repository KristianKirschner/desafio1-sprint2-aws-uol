import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");
const catalogo = JSON.parse(read("data/products.json"));

const jsonLdDe = (id) => JSON.parse(read(`site/produto-${id}.html`).match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);

for (const ficha of catalogo) {
  test(`JSON-LD do veículo ${ficha.id} bate com a ficha`, () => {
    const ld = jsonLdDe(ficha.id);
    const prop = (name) => ld.additionalProperty.find((p) => p.name === name).value;
    assert.equal(ld.sku, String(ficha.id));
    assert.equal(ld.brand.name, ficha.marca);
    assert.ok(ld.name.startsWith(`${ficha.marca} ${ficha.modelo} ${ficha.versao}`));
    assert.equal(prop("Ano de fabricação"), String(ficha.anoFabricacao));
    assert.equal(prop("Ano do modelo"), String(ficha.anoModelo));
    assert.equal(prop("Quilometragem"), String(ficha.quilometragem));
    assert.equal(prop("Combustível"), ficha.combustivel);
    assert.equal(prop("Câmbio"), ficha.cambio);
    assert.equal(prop("Cor"), ficha.cor);
    assert.equal(Number(ld.offers.price), ficha.preco);
    assert.deepEqual(ld.image, ficha.imagens.map((i) => `__SITE_URL__/${i}`));
    assert.equal(ld.offers.itemCondition, ficha.quilometragem > 0 ? "https://schema.org/UsedCondition" : "https://schema.org/NewCondition");
  });
}

test("sitemap e llms.txt listam todos os veículos", () => {
  const sitemap = read("site/sitemap.xml");
  const llms = read("site/llms.txt");
  for (const p of catalogo) {
    assert.ok(sitemap.includes(`/produto-${p.id}.html`));
    assert.ok(llms.includes(`/produto-${p.id}.html`));
  }
});

test("páginas compartilháveis: Open Graph nas páginas de produto e no index", () => {
  for (const ficha of catalogo) {
    const html = read(`site/produto-${ficha.id}.html`);
    for (const tag of ["og:title", "og:description", "og:url", "og:image", "og:type"]) assert.ok(html.includes(`property="${tag}"`), `${tag} em produto-${ficha.id}`);
    assert.ok(html.includes(`content="__SITE_URL__/${ficha.imagens[0]}"`));
  }
  const index = read("site/index.html");
  for (const tag of ["og:title", "og:description", "og:url", "og:image"]) assert.ok(index.includes(`property="${tag}"`), `${tag} no index`);
});
