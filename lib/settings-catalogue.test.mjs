import assert from "node:assert/strict";
import test from "node:test";
import { orderedSettings } from "@oh-my-pi/pi-coding-agent/config/all-settings";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd() }, interopDefault: true });
const { ASSIGNED_ELSEWHERE, CATALOGUE_GROUPS, EDITOR_SETTINGS, GLOBAL_ONLY, NOT_EXPOSED, catalogueIds, catalogueKeys } = await jiti.import("./settings-catalogue.ts");
const { getSupportedLocales, getLocalePlugin } = await jiti.import("./i18n/registry.ts");
const { STRUCTURED_SETTINGS } = await jiti.import("./structured-settings.ts");

const registry = new Map(orderedSettings().map((setting) => [setting.id, setting]));
const catalogue = [...catalogueIds()];
const lists = { catalogue, editors: Object.values(EDITOR_SETTINGS).flat(), notExposed: Object.keys(NOT_EXPOSED), assignedElsewhere: Object.keys(ASSIGNED_ELSEWHERE) };

test("every SDK setting without UI metadata is exposed, left out with a reason, or assigned to an editor", () => {
  const placed = new Set(Object.values(lists).flat());
  const unplaced = [...registry.values()].filter((setting) => !setting.ui && !placed.has(setting.id)).map((setting) => setting.id);
  assert.deepEqual(unplaced, [], "new SDK settings: add each to the catalogue, NOT_EXPOSED or ASSIGNED_ELSEWHERE in lib/settings-catalogue.ts");
});

test("every listed id still exists in the SDK without UI metadata, and appears in exactly one list", () => {
  const seen = new Map();
  for (const [list, ids] of Object.entries(lists)) {
    for (const id of ids) {
      assert.ok(registry.has(id), `${list} lists ${id}, which the SDK no longer registers`);
      assert.equal(registry.get(id).ui, undefined, `${list} lists ${id}, which now has SDK UI metadata`);
      assert.equal(seen.get(id), undefined, `${id} is in ${seen.get(id)} and ${list}`);
      seen.set(id, list);
    }
  }
  for (const id of Object.keys(GLOBAL_ONLY)) assert.ok(catalogue.includes(id), `${id} is global-only but not in the catalogue`);
});

test("catalogue settings have a type a field represents, and every text exists in all locales", () => {
  for (const id of catalogue) {
    const { definition } = registry.get(id);
    if (Object.hasOwn(STRUCTURED_SETTINGS, id)) {
      assert.ok(["record", "array"].includes(definition.type), `${id} has type ${definition.type}`);
      continue;
    }
    assert.ok(["boolean", "number", "string", "enum", "array"].includes(definition.type), `${id} has type ${definition.type}`);
    if (definition.type === "array") assert.equal(definition.pathScoped?.itemType, undefined, `${id} holds objects`);
  }
  for (const id of Object.keys(STRUCTURED_SETTINGS)) assert.ok(catalogue.includes(id), `${id} is structured but not in the catalogue`);
  const keys = [
    ...catalogue.flatMap((id) => Object.values(catalogueKeys(id))),
    ...Object.keys(CATALOGUE_GROUPS).flatMap((group) => [`settingsHidden.group.${group}`, `settingsHidden.groupDescription.${group}`]),
    ...new Set(Object.values(GLOBAL_ONLY).map((kind) => `settingsHidden.warning.${kind}`)),
  ];
  for (const locale of getSupportedLocales()) {
    const { messages } = getLocalePlugin(locale);
    for (const key of keys) assert.ok(messages[key]?.trim(), `${locale} lacks ${key}`);
  }
});
