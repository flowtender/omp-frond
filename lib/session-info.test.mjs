import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";
import { Settings } from "@oh-my-pi/pi-coding-agent";

const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd() } });
const { readSessionInfoDetails } = await jiti.import("./session-info.ts");

const stamped = (version) => ({ type: "message", runtime: { version } });

function session(overrides = {}) {
  return {
    sessionId: "s1",
    localRoot: "/tmp/s1/local",
    sessionManager: { getEntries: () => [stamped("19.3.0")] },
    settings: Settings.isolated({}),
    model: { id: "m-1", provider: "acme", api: "openai-completions", baseUrl: "https://api.acme.test/v1/" },
    isUltrafastModeEnabled: () => false,
    isFastModeEnabled: () => true,
    getEvalPreludes: () => [],
    preferWebsockets: undefined,
    providerSessionState: new Map(),
    modelRegistry: {
      authStorage: {
        credentials: { has: () => false, hasOAuth: () => true },
        keys: { describe: () => "local store · oauth #1 (me@example.com)", source: () => undefined },
      },
    },
    getPromptCacheStatus: () => undefined,
    ...overrides,
  };
}

test("the provider rows say how the chat authenticates and which stored account serves it", () => {
  const { provider, modes } = readSessionInfoDetails(session());

  assert.deepEqual(provider, [
    { label: "Name", value: "acme" },
    { label: "Model", value: "m-1" },
    { label: "API", value: "openai-completions" },
    { label: "Auth", value: "oauth" },
    { label: "Endpoint", value: "https://api.acme.test/v1" },
    { label: "Source", value: "local store · oauth #1 (me@example.com)" },
  ]);
  assert.deepEqual(modes[0], { label: "Fast tier", value: "Fast (priority)" });
  assert.deepEqual(modes.at(-1), { label: "Append-Only", value: "inactive (setting: auto (acme))" });
});

test("a chat without a model has no provider rows", () => {
  assert.deepEqual(readSessionInfoDetails(session({ model: undefined })).provider, []);
});

test("a long build history keeps the first build and the latest ones, and names the running build when it is newer", () => {
  const entries = Array.from({ length: 8 }, (_, index) => stamped(`19.0.${index}`));
  const details = readSessionInfoDetails(session({ sessionManager: { getEntries: () => entries } }));

  assert.deepEqual(details.builds.map((build) => build.n), [1, 6, 7, 8]);
  assert.equal(details.builds.at(-1).label, "19.0.7");
  assert.ok(details.runningBuild);
});

test("a cold prompt cache reports why, in the warning tone, and a missing cache reports nothing", () => {
  const cold = { state: "cold", inferred: false, tier: "short", touchedAt: 0, ttlMs: 300_000, reason: { kind: "expired", at: 300_000 }, cachedTokens: 0, nextTokens: 1000 };
  const rows = readSessionInfoDetails(session({ getPromptCacheStatus: () => cold }), 600_000).promptCache;

  assert.deepEqual(rows[0], { label: "State", value: "Not cached", tone: "warning" });
  assert.equal(rows[1].label, "Why not cached");
  assert.deepEqual(readSessionInfoDetails(session()).promptCache, []);
});
