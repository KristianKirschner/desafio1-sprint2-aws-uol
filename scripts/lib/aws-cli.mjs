// Chama o Bedrock pela AWS CLI (usa o seu login do SSO; não precisa instalar pacotes).
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const REGION = process.env.AWS_REGION || "us-east-1";
export const CHAT_MODEL = process.env.CHAT_MODEL_ID || "us.amazon.nova-pro-v1:0";
export const EMBED_MODEL = process.env.EMBED_MODEL_ID || "amazon.titan-embed-text-v2:0";
export const DIMENSIONS = 256;

const uri = (prefix, p) => `${prefix}://${p.replace(/\\/g, "/")}`;

function aws(args) {
  const r = spawnSync("aws", [...args, "--region", REGION], { encoding: "utf8" });
  if (r.error || r.status !== 0) throw new Error(`aws ${args.slice(0, 2).join(" ")} falhou: ${r.error ?? r.stderr}`);
  return r.stdout;
}

function comTemp(fn) {
  const dir = mkdtempSync(join(tmpdir(), "kriss-"));
  try { return fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}

export function converse(system, user, { maxTokens = 1500, temperature = 0.2 } = {}) {
  return comTemp((dir) => {
    const req = join(dir, "req.json");
    writeFileSync(req, JSON.stringify({
      modelId: CHAT_MODEL,
      system: [{ text: system }],
      messages: [{ role: "user", content: [{ text: user }] }],
      inferenceConfig: { maxTokens, temperature },
    }));
    const out = JSON.parse(aws(["bedrock-runtime", "converse", "--cli-input-json", uri("file", req)]));
    return out.output.message.content.map((b) => b.text ?? "").join("");
  });
}

export function embed(text) {
  return comTemp((dir) => {
    const body = join(dir, "body.json");
    const out = join(dir, "out.json");
    writeFileSync(body, JSON.stringify({ inputText: text, dimensions: DIMENSIONS, normalize: true }));
    aws(["bedrock-runtime", "invoke-model", "--model-id", EMBED_MODEL, "--content-type", "application/json", "--body", uri("fileb", body), out]);
    return JSON.parse(readFileSync(out, "utf8")).embedding;
  });
}
