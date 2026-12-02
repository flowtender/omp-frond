import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd() } });
const { GET } = await jiti.import("./route.ts");
const { buildToolIconIndex } = await jiti.import("@/lib/tool-icons-service.ts");

const agentDir = mkdtempSync(join(tmpdir(), "frond-tool-icon-route-"));
after(() => rmSync(agentDir, { recursive: true, force: true }));

function get(file) {
  return GET(new Request(`http://localhost/api/tool-icons/${file}`, { headers: { host: "localhost" } }), {
    params: Promise.resolve({ file }),
  });
}

test("serves a stored icon as an immutable, script-free image", async () => {
  const markup = '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h1v1z"/></svg>';
  mkdirSync(join(agentDir, "tool-icons"));
  writeFileSync(join(agentDir, "tool-icons", "served.svg"), markup);
  const index = await buildToolIconIndex({ agentDir, includeProject: false });
  const response = await get(index.exact.served.url.replace("/api/tool-icons/", ""));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "image/svg+xml; charset=utf-8");
  assert.equal(response.headers.get("cache-control"), "private, max-age=31536000, immutable");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.match(response.headers.get("content-security-policy"), /default-src 'none'/);
  assert.equal(await response.text(), markup);
});

test("refuses a name that is not a stored hash, without caching the error", async () => {
  for (const file of ["../../etc/passwd", "abc.svg", `${"0".repeat(64)}.svg`, "0".repeat(64)]) {
    const response = await get(file);
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("cache-control"), null);
  }
});
