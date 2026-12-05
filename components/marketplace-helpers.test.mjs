import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const { filterCatalog, installedMarketplaceEntries, marketplacePluginId, marketplaceUpdate } = await jiti.import("./marketplace-helpers.ts");

const catalog = [
  { name: "lint-helper", source: "./lint", description: "Runs the Linter on save", author: { name: "Ada" }, category: "quality", keywords: ["eslint"] },
  { name: "deploy-kit", source: "./deploy", description: "Ship to staging", tags: ["release", "ci"] },
  { name: "bare", source: "./bare" },
];

const names = (plugins) => plugins.map((plugin) => plugin.name);

test("a catalog search needs every word, in any field, in any case", () => {
  assert.deepEqual(names(filterCatalog(catalog, "")), ["lint-helper", "deploy-kit", "bare"]);
  assert.deepEqual(names(filterCatalog(catalog, "  ")), ["lint-helper", "deploy-kit", "bare"]);
  assert.deepEqual(names(filterCatalog(catalog, "LINTER save")), ["lint-helper"]);
  assert.deepEqual(names(filterCatalog(catalog, "ada quality")), ["lint-helper"]);
  assert.deepEqual(names(filterCatalog(catalog, "eslint")), ["lint-helper"]);
  assert.deepEqual(names(filterCatalog(catalog, "ci staging")), ["deploy-kit"]);
  assert.deepEqual(names(filterCatalog(catalog, "lint staging")), []);
});

test("a catalog plugin is matched to its installed entries by id", () => {
  const installed = [
    { kind: "npm", name: "lint-helper", version: "1.0.0", path: "/x", globalEnabled: true, projectDisabled: false, effective: true },
    { kind: "marketplace", id: "lint-helper@acme", scope: "user", entryEnabled: true, effective: true },
    { kind: "marketplace", id: "lint-helper@acme", scope: "project", entryEnabled: true, effective: true },
    { kind: "marketplace", id: "lint-helper@other", scope: "user", entryEnabled: true, effective: true },
  ];
  const id = marketplacePluginId("lint-helper", "acme");
  assert.equal(id, "lint-helper@acme");
  assert.deepEqual(installedMarketplaceEntries(installed, id).map((entry) => entry.scope), ["user", "project"]);
  assert.deepEqual(installedMarketplaceEntries(installed, "deploy-kit@acme"), []);
});

test("an update belongs to the plugin id in the scope it is installed in", () => {
  const updates = [
    { pluginId: "lint-helper@acme", scope: "project", from: "1.0.0", to: "1.1.0" },
  ];
  assert.equal(marketplaceUpdate(updates, "lint-helper@acme", "project")?.to, "1.1.0");
  assert.equal(marketplaceUpdate(updates, "lint-helper@acme", "user"), undefined);
  assert.equal(marketplaceUpdate(updates, "lint-helper@other", "project"), undefined);
});
