import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createJiti } from "jiti";

const agentDir = await mkdtemp(path.join(os.tmpdir(), "pi-web-open-in-explorer-agent-"));
process.env.PI_CODING_AGENT_DIR = agentDir;

const jiti = createJiti(import.meta.url, {
  alias: { "@": process.cwd() },
  interopDefault: true,
  moduleCache: false,
});

// A route that accepts a path raises a real file-manager window, so the route
// is loaded from a copy whose launcher import is rewritten to a recorder. Under
// `bun test` jiti cannot alias "@/lib/open-in-file-manager" (tsconfig paths
// resolve it first; see components/SessionSidebar.tabs.test.mjs).
const routeSource = await readFile(new URL("./route.ts", import.meta.url), "utf8");
const recordingRouteSource = routeSource.replace(
  'from "@/lib/open-in-file-manager";',
  'from "./__fixtures__/open-in-file-manager-recorder.mjs";',
);
assert.notEqual(recordingRouteSource, routeSource, "the route's launcher import is rewritten");
const recordingRoutePath = new URL("./route.recording.generated.ts", import.meta.url);
await writeFile(recordingRoutePath, recordingRouteSource);
let POST;
try {
  ({ POST } = await jiti.import("./route.recording.generated.ts"));
} finally {
  await rm(recordingRoutePath, { force: true });
}

const launchedTargets = () => globalThis.__ompWebFileManagerLaunches ?? [];
const { allowFileRoot } = await jiti.import("@/lib/allowed-roots");

test.after(() => rm(agentDir, { recursive: true, force: true }));

function open(target, host = "localhost:30141") {
  return POST(new Request("http://localhost/api/open-in-explorer", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-omp-frond-browser-host": host },
    body: JSON.stringify({ path: target }),
  }));
}

test("rejects a path outside the allowed roots before looking at it", async (t) => {
  const outside = await mkdtemp(path.join(os.tmpdir(), "pi-web-open-in-explorer-outside-"));
  t.after(() => rm(outside, { recursive: true, force: true }));

  // Existing and missing paths answer the same, so the route is no existence oracle.
  for (const target of [outside, path.join(outside, "missing")]) {
    const response = await open(target);
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { error: "access-denied" });
  }
  assert.deepEqual(launchedTargets(), []);
});

test("opens a directory itself and a file's containing directory", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "pi-web-open-in-explorer-root-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  allowFileRoot(root);
  await mkdir(path.join(root, "src"));
  await writeFile(path.join(root, "src", "a.ts"), "");
  globalThis.__ompWebFileManagerLaunches = [];

  assert.equal((await open(path.join(root, "src"))).status, 200);
  assert.equal((await open(path.join(root, "src", "a.ts"))).status, 200);
  assert.deepEqual(launchedTargets(), [path.join(root, "src"), path.join(root, "src")]);
  globalThis.__ompWebFileManagerLaunches = [];
});

test("refuses requests that are not addressed to this machine", async () => {
  const response = await open(os.tmpdir(), "192.168.1.20:30141");
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: "remote" });
});
