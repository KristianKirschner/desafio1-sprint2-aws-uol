import { listVehicles } from "./lib/catalog.mjs";
import { json } from "./lib/simulation.mjs";

/** GET /vehicles (público) */
export const handler = async () => json(200, await listVehicles());
