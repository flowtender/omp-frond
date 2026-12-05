import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, {
  jsx: { runtime: "automatic" },
  tsconfigPaths: true,
});
const { packagesToSwitch, pluginStatus } = await jiti.import("./PluginsConfig.tsx");

const plugins = [
  { kind: "npm", name: "global-on", globalEnabled: true, projectDisabled: false, effective: true },
  { kind: "npm", name: "global-off", globalEnabled: false, projectDisabled: false, effective: false },
  { kind: "npm", name: "overridden", globalEnabled: true, projectDisabled: true, effective: false },
  { kind: "marketplace", id: "project-on@market", scope: "project", entryEnabled: true, effective: true },
  { kind: "marketplace", id: "user-off@market", scope: "user", entryEnabled: false, effective: false },
];

const names = (items) => items.map((plugin) => plugin.name ?? plugin.id);

test("a group switch targets the plugins whose own switch would change", () => {
  assert.deepEqual(names(packagesToSwitch(plugins, true)), ["global-off", "user-off@market"]);
  assert.deepEqual(names(packagesToSwitch(plugins, false)), ["global-on", "overridden", "project-on@market"]);
  assert.deepEqual(packagesToSwitch(plugins.filter((plugin) => plugin.effective), true), []);
});

test("a plugin that is not loaded names the layer that keeps it out", () => {
  const statuses = Object.fromEntries([
    ...plugins.map((plugin) => [plugin.name ?? plugin.id, pluginStatus(plugin)]),
    ["shadowed@market", pluginStatus({
      kind: "marketplace", id: "shadowed@market", scope: "user", entryEnabled: true, shadowedBy: "project", effective: false,
    })],
  ]);
  assert.deepEqual(statuses, {
    "global-on": "loaded",
    "global-off": "disabled",
    overridden: "disabledByProject",
    "project-on@market": "loaded",
    "user-off@market": "disabled",
    "shadowed@market": "shadowed",
  });
});
