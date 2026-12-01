import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd() } });
const { BlobStore } = await jiti.import("@oh-my-pi/pi-coding-agent/session/blob-store");
const { getBlobsDir } = await jiti.import("@oh-my-pi/pi-utils");
const { GET } = await jiti.import("./route.ts");
const { MAX_BLOB_IMAGE_BYTES } = await jiti.import("@/lib/blob-images.ts");

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);
const store = new BlobStore(getBlobsDir());

function get(hash) {
  return GET(new Request(`http://localhost/api/blobs/${hash}`, { headers: { host: "localhost" } }), {
    params: Promise.resolve({ hash }),
  });
}

test("serves a stored image with its sniffed type and an immutable cache header", async () => {
  const { hash } = await store.put(PNG);
  const response = await get(hash);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "image/png");
  assert.equal(response.headers.get("cache-control"), "private, max-age=31536000, immutable");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), PNG);
});

test("refuses a hash that is malformed or not stored, without caching the error", async () => {
  for (const hash of ["../../etc/passwd", "abc", "0".repeat(64)]) {
    const response = await get(hash);
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("cache-control"), null);
  }
});

test("refuses a blob that is not an image, whatever it claims to be", async () => {
  const { hash } = await store.put(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>1</script></svg>"));
  assert.equal((await get(hash)).status, 415);
});

test("refuses a blob over the size cap", async () => {
  const { hash } = await store.put(Buffer.concat([PNG, Buffer.alloc(MAX_BLOB_IMAGE_BYTES)]));
  assert.equal((await get(hash)).status, 413);
});
