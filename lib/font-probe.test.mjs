import assert from "node:assert/strict";
import test from "node:test";
import { fontAvailability, listFontOptions, probeFamilies, widthsDiffer } from "./font-probe.ts";

test("a font counts as present when its width differs from a bare generic on any one base", () => {
  assert.equal(widthsDiffer([100, 90, 95], [100, 90, 95]), false);
  assert.equal(widthsDiffer([100, 90, 95.0004], [100, 90, 95]), false);
  assert.equal(widthsDiffer([100, 90, 96], [100, 90, 95]), true);
  assert.equal(widthsDiffer([101, 91, 96], [100, 90, 95]), true);
});

test("a name fontconfig answers with a metric-compatible font is marked, not called installed", () => {
  assert.equal(fontAvailability({ family: "Menlo" }, true), "installed");
  assert.equal(fontAvailability({ family: "Arial", substituted: true }, true), "substituted");
  assert.equal(fontAvailability({ family: "Arial", substituted: true }, false), "missing");
  assert.equal(fontAvailability({ family: "Menlo" }, false), "missing");
});

test("probing measures each family under all three generics against the bare generics", () => {
  const measured = [];
  const widths = { monospace: 10, serif: 20, "sans-serif": 30 };
  const present = new Set(["Present"]);
  const measure = (font) => {
    measured.push(font);
    const [, family, base] = font.match(/^72px (?:"(.+)", )?(.+)$/);
    return widths[base] + (present.has(family) ? 1 : 0);
  };
  const result = probeFamilies(["Present", "Absent"], measure);
  assert.deepEqual([...result], [["Present", true], ["Absent", false]]);
  assert.equal(measured.length, 3 + 2 * 3);
  assert.ok(measured.includes('72px "Present", serif'));
});

test("options list bundled, installed, keywords, then marked fonts, minus taken and unmatched names", () => {
  const probe = new Map([["JetBrains Mono", true], ["Fira Code", false], ["Courier New", true], ["Menlo", true]]);
  const names = (options) => options.map((option) => `${option.group}:${option.chip.name}${option.note ? `(${option.note})` : ""}`);
  const all = names(listFontOptions("mono", [], probe, ""));
  assert.equal(all[0], "bundled:JetBrains Mono Variable");
  assert.deepEqual(all.slice(1, 3), ["installed:JetBrains Mono", "installed:Menlo"]);
  assert.deepEqual(all.slice(3, 5), ["keywords:ui-monospace", "keywords:monospace"]);
  assert.ok(all.indexOf("other:Courier New(substituted)") < all.indexOf("other:Fira Code(missing)"));
  assert.ok(all.indexOf("other:Fira Code(missing)") > all.indexOf("keywords:monospace"));
  const filtered = names(listFontOptions("mono", [{ name: "menlo", generic: false }], probe, "ENL"));
  assert.deepEqual(filtered, []);
  assert.deepEqual(names(listFontOptions("mono", [], probe, "cour")), ["other:Courier New(substituted)", "other:Courier(missing)"]);
});
