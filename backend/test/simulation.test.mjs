import { test } from "node:test";
import assert from "node:assert/strict";
import { validateRequest, calculateProposal } from "../lib/simulation.mjs";

const catalog = [{ id: 1, marca: "Chevrolet", modelo: "Celta", versao: "LT 1.0", anoFabricacao: 2013, anoModelo: 2014, preco: 36900 }];
const ok = { name: "Maria Silva", phone: "(14) 99999-0000", email: "maria@ex.com", payment: "avista", vehicleId: 1 };

test("aceita requisição válida à vista", () => {
  const r = validateRequest(ok, catalog);
  assert.ok(r.value);
  assert.equal(r.value.vehicle.preco, 36900);
});

test("rejeita veículo inexistente, e-mail e telefone inválidos", () => {
  const r = validateRequest({ ...ok, vehicleId: 99, email: "x", phone: "1" }, catalog);
  assert.deepEqual(r.errors.sort(), ["email", "phone", "vehicleId"]);
});

test("financiamento exige parcelas válidas e entrada <= preço", () => {
  const r = validateRequest({ ...ok, payment: "financiamento", downPayment: 99999, installments: 7 }, catalog);
  assert.deepEqual(r.errors.sort(), ["downPayment", "installments"]);
});

test("Tabela Price: 12x sobre 20.000 a 1,89% a.m.", () => {
  const p = calculateProposal({ price: 30000, payment: "financiamento", downPayment: 10000, installments: 12 }, 0.0189);
  assert.equal(p.valorFinanciado, 20000);
  assert.ok(Math.abs(p.valorParcela - 1878.44) < 0.01);
});

test("à vista não tem juros", () => {
  assert.deepEqual(calculateProposal({ price: 36900, payment: "avista" }, 0.0189), { tipo: "avista", totalPago: 36900 });
});
