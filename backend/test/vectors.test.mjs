import { test } from "node:test";
import assert from "node:assert/strict";
import { topK, lexicalScores, hibrido, relevante, semCorrespondencia, sugestoes, faixaDePreco } from "../lib/vectors.mjs";

test("topK ordena por similaridade e respeita o limite", () => {
  const r = topK([1, 0], { a: [0, 1], b: [1, 0], c: [0.6, 0.8] }, 2);
  assert.deepEqual(r.map((x) => x.id), ["b", "c"]);
});

test("busca por termos ignora acentos e ordena pela fração de termos", () => {
  const vs = [
    { id: 1, marca: "Fiat", modelo: "Argo", cor: "Branco", cambio: "Manual", descricao: "" },
    { id: 2, marca: "Chevrolet", modelo: "Onix", cor: "Branco", cambio: "Automático", descricao: "" },
  ];
  const r = lexicalScores("carro automatico branco", vs);
  assert.equal(r[0].id, "2");
  assert.equal(lexicalScores("xyzabc", vs).length, 0);
});

test("busca híbrida: atributo citado na consulta sobe o veículo certo", () => {
  const vs = [
    { id: 1, marca: "Fiat", modelo: "Argo", cor: "Branco", cambio: "Manual" },
    { id: 2, marca: "Fiat", modelo: "Palio", cor: "Vermelho", cambio: "Manual" },
  ];
  const itens = { 1: [1, 0], 2: [0.9, 0.436] }; // sem o bônus, o 1 ganharia
  const q = [1, 0];
  assert.equal(hibrido(q, "carro vermelho", itens, vs, 2)[0].id, "2");
  assert.equal(hibrido(q, "carro branca", itens, vs, 2)[0].id, "1");
});

test("palavras genéricas não geram bônus", () => {
  assert.equal(lexicalScores("carro com mais de 50 mil reais", [{ id: 1, marca: "Fiat", modelo: "Argo" }]).length, 0);
});

test("com atributo citado, só exibe quem casa; sem atributo, usa o limite de score", () => {
  const vs = [
    { id: 1, marca: "Fiat", modelo: "Argo", cor: "Branco", cambio: "Manual" },
    { id: 2, marca: "Fiat", modelo: "Palio", cor: "Vermelho", cambio: "Manual" },
  ];
  const itens = { 1: [0.2, 0], 2: [0.1, 0] };
  const porCor = hibrido([1, 0], "carro vermelho", itens, vs, 2);
  assert.deepEqual(porCor.filter((r) => relevante(r, 0.15)).map((r) => r.id), ["2"]);
  const semAtributo = hibrido([1, 0], "carro sem embreagem", itens, vs, 2);
  assert.deepEqual(semAtributo.filter((r) => relevante(r, 0.15)).map((r) => r.id), ["1"]);
});

const estoque = [
  { id: 1, marca: "Fiat", modelo: "Palio", cor: "Prata", cambio: "Manual", anoModelo: 2016, anoFabricacao: 2015, preco: 42900 },
  { id: 2, marca: "Chevrolet", modelo: "Onix", cor: "Branco", cambio: "Automático", anoModelo: 2023, anoFabricacao: 2022, preco: 79900 },
  { id: 3, marca: "Hyundai", modelo: "HB20", cor: "Prata", cambio: "Manual", anoModelo: 2024, anoFabricacao: 2023, preco: 74900 },
];
const emb = { 1: [0.1, 0], 2: [0.1, 0], 3: [0.1, 0] };
const exibidos = (q) => hibrido([1, 0], q, emb, estoque, 3).filter((r) => relevante(r, 0.15)).map((r) => r.id).sort();

test("atributos combinados: só quem tem todos; sem ninguém, não exibe nada e sugere por atributo", () => {
  assert.deepEqual(exibidos("carro prata manual"), ["1", "3"]);
  assert.deepEqual(exibidos("carro prata automático"), []);
  const r = hibrido([1, 0], "carro prata automático", emb, estoque, 3);
  assert.equal(semCorrespondencia(r), true);
  assert.deepEqual(sugestoes("carro prata automático", estoque), [{ termo: "prata", qtd: 2 }, { termo: "automático", qtd: 1 }]);
  assert.equal(semCorrespondencia(hibrido([1, 0], "carro prata manual", emb, estoque, 3)), false);
});

test("palavras descritivas não diluem a pontuação dos atributos", () => {
  assert.deepEqual(exibidos("carro prata para a família"), ["1", "3"]);
});

test("'ou' aceita quem casa com qualquer termo", () => {
  assert.deepEqual(exibidos("modelo 2023 ou 2024"), ["2", "3"]);
});

test("faixa de preço da consulta filtra os veículos", () => {
  assert.deepEqual(faixaDePreco("barato, até 50 mil reais"), { max: 50000 });
  assert.deepEqual(faixaDePreco("acima de R$ 70.000"), { min: 70000 });
  assert.deepEqual(exibidos("carro até 50 mil"), ["1"]);
});

test("faixa de preço filtra antes de cortar no top-k", () => {
  const vs = [
    { id: 1, marca: "A", modelo: "Barato1", preco: 30000 },
    { id: 2, marca: "A", modelo: "Barato2", preco: 40000 },
    { id: 3, marca: "A", modelo: "Caro", preco: 90000 },
  ];
  // o caro tem o melhor score semântico; com k = 2 o barato2 só entra se o filtro vier antes do corte
  const itens = { 1: [0.2, 0], 2: [0.1, 0], 3: [0.9, 0] };
  const r = hibrido([1, 0], "carro até 50 mil", itens, vs, 2);
  assert.deepEqual(r.map((x) => x.id), ["1", "2"]);
});
