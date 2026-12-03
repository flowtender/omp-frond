import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { jsx: { runtime: "automatic" }, tsconfigPaths: true });
const { modelIconProviders } = await jiti.import("./ProviderIcon.tsx");

test("a model served by its own vendor shows only the model's icon", () => {
  assert.deepEqual(modelIconProviders("anthropic", "claude-opus-5-5"), ["claude"]);
  assert.deepEqual(modelIconProviders("google-vertex", "gemini-3-pro"), ["gemini"]);
  assert.deepEqual(modelIconProviders("xai", "grok-4"), ["grok"]);
  assert.deepEqual(modelIconProviders("openai-codex", "gpt-5-codex"), ["openai"]);
});

test("a model served by a reseller shows the provider's icon, then the model's", () => {
  assert.deepEqual(modelIconProviders("github-copilot", "claude-opus-5-5"), ["github-copilot", "claude"]);
  assert.deepEqual(modelIconProviders("strata", "Qwen3.8-Flash-Next-IQ3_S"), ["strata", "qwen"]);
});

test("the same icon is never listed twice", () => {
  assert.deepEqual(modelIconProviders("grok", "grok-4"), ["grok"]);
});

test("a model without a known family shows the provider's icon alone", () => {
  assert.deepEqual(modelIconProviders("openrouter", "olmo-3-32b"), ["openrouter"]);
  assert.deepEqual(modelIconProviders("unknown-host", "olmo-3-32b"), []);
});
