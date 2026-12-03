import { S3Client, GetObjectCommand } from "@aws-sdk/client-s3";

const s3 = new S3Client({});
const TTL_MS = 5 * 60 * 1000;
let cache = { at: 0, data: null };

/**
 * Catálogo = o mesmo data/products.json publicado no S3 (fonte única da verdade).
 * Cacheado em memória do container da Lambda por 5 minutos.
 */
export async function getCatalog() {
  if (cache.data && Date.now() - cache.at < TTL_MS) return cache.data;
  const res = await s3.send(
    new GetObjectCommand({ Bucket: process.env.SITE_BUCKET, Key: "data/products.json" })
  );
  const data = JSON.parse(await res.Body.transformToString());
  cache = { at: Date.now(), data };
  return data;
}
