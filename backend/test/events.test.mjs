import { test } from "node:test";
import assert from "node:assert/strict";
import { toEvent } from "../lib/events.mjs";

const item = { id: "a", pk: "USER#1", sk: "SIM#1", status: "RECEIVED", price: 100, customer: { name: "Maria" } };

test("item novo vira SimulationRequested sem dados pessoais", () => {
  const e = toEvent(item);
  assert.equal(e.DetailType, "SimulationRequested");
  assert.equal("customer" in e.Detail, false);
});

test("item processado vira SimulationProcessed", () => {
  assert.equal(toEvent({ ...item, status: "PROCESSED" }).DetailType, "SimulationProcessed");
});
