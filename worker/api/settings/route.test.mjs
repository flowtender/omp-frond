import assert from "node:assert/strict";
import test from "node:test";
import { getOmpRuntime } from "@/lib/omp-runtime";
import { getSetting, setSetting } from "@/lib/omp-settings";
import { GET, PATCH } from "./route.ts";

async function fields() {
  const response = await GET(new Request("http://localhost/api/settings"));
  assert.equal(response.status, 200);
  return new Map((await response.json()).fields.map((field) => [field.path, field]));
}

function patch(path, value) {
  return PATCH(new Request("http://localhost/api/settings", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path, value }),
  }));
}

test("numbers and string lists without fixed options are exposed as editable fields", async () => {
  const all = await fields();
  assert.equal(all.get("mcp.startupTimeoutMs")?.type, "number");
  assert.equal(all.get("bash.allowedEnvVars")?.type, "list");
  assert.equal(all.get("task.agentIdleTtlMs")?.type, "number");
  assert.equal(all.get("task.perCallModelAllow")?.type, "list");
});

test("a free number is saved and read back, and a non-number is refused", async () => {
  const saved = await patch("mcp.startupTimeoutMs", 4321);
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).value, 4321);
  assert.equal((await fields()).get("mcp.startupTimeoutMs").value, 4321);

  const refused = await patch("mcp.startupTimeoutMs", "soon");
  assert.equal(refused.status, 400);
  assert.equal((await fields()).get("mcp.startupTimeoutMs").value, 4321);
});

test("a free string list is saved and read back, and non-string entries are refused", async () => {
  const saved = await patch("bash.allowedEnvVars", ["EDITOR", "PAGER"]);
  assert.equal(saved.status, 200);
  assert.deepEqual((await fields()).get("bash.allowedEnvVars").value, ["EDITOR", "PAGER"]);

  const refused = await patch("bash.allowedEnvVars", ["EDITOR", 7]);
  assert.equal(refused.status, 400);
  assert.deepEqual((await fields()).get("bash.allowedEnvVars").value, ["EDITOR", "PAGER"]);
});

test("rule-object lists have no editor and a string-list save leaves ordered prompt and deny rules intact", async () => {
  const { settings } = await getOmpRuntime();
  const rules = [{ pattern: "git push *", action: "prompt" }, { pattern: "rm -rf *", action: "deny" }];
  setSetting(settings, "bash.patterns", rules);
  await settings.flush();

  assert.equal((await fields()).has("bash.patterns"), false);
  assert.equal((await patch("bash.patterns", ["git *"])).status, 400);
  assert.deepEqual(getSetting(settings, "bash.patterns"), rules);
  assert.deepEqual(settings.getGlobalSettings().bash.patterns, rules);
});
