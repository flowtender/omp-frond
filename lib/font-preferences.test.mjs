import assert from "node:assert/strict";
import test from "node:test";
import {
  FONT_FAMILY_MAX_LENGTH, FONT_WEIGHT_OPTIONS, fitsFontFamilyLimit, fontChipFromText, fontFamilyCss, fontFamilyOverride,
  moveFontChip, parseFontList, readFontPreference, readFontWeight, serializeFontList,
} from "./font-preferences.ts";

test("font preferences preserve editable whitespace and bound malformed storage", () => {
  assert.equal(readFontPreference("Times New "), "Times New ");
  for (const value of [null, undefined, 123, {}, "a".repeat(FONT_FAMILY_MAX_LENGTH + 1)]) {
    assert.equal(readFontPreference(value), "");
  }
  assert.equal(readFontPreference("a".repeat(FONT_FAMILY_MAX_LENGTH)).length, FONT_FAMILY_MAX_LENGTH);
});

test("font weights default to Regular, accept 100-600 and reject heavier or invalid storage", () => {
  assert.deepEqual(FONT_WEIGHT_OPTIONS.map(({ value }) => value), [100, 200, 300, 400, 500, 600]);
  for (const { value } of FONT_WEIGHT_OPTIONS) {
    assert.equal(readFontWeight(value), value);
    assert.equal(readFontWeight(String(value)), value);
  }
  for (const value of [undefined, null, "", "Light", "normal", "400px", {}, true, 0, -100, 700, 900, 1000, 550, NaN, Infinity]) {
    assert.equal(readFontWeight(value), 400);
  }
});

test("font names support lists, Chinese, optional quotes, and explicit generic families", () => {
  assert.equal(fontFamilyCss('  JetBrains Mono, "PingFang SC", 微软雅黑, monospace, '), '"JetBrains Mono", "PingFang SC", "微软雅黑", monospace');
  assert.equal(fontFamilyCss("'Times New Roman', SERIF"), '"Times New Roman", serif');
  assert.equal(fontFamilyCss('"monospace", system-ui'), '"monospace", system-ui');
  assert.equal(fontFamilyCss(" , , \t"), "");
  assert.equal(fontFamilyCss('""'), "");
  assert.equal(fontFamilyCss(null), "");
});

test("names are CSS string data, not variables, keywords, declarations or downloads", () => {
  for (const value of ['A "quoted" font', "C:\\fonts", "inherit", "initial", "var(--font-ui)", "url(https://example.com/font.woff2)", 'x\";color:red}/*', "</style><script>alert(1)</script>"]) {
    assert.equal(fontFamilyCss(value), JSON.stringify(value));
  }
});

test("custom fonts retain the original stacks and empty input removes only the override", () => {
  assert.equal(fontFamilyOverride("ui", "Arial"), '"Arial", var(--font-ui-default)');
  assert.equal(fontFamilyOverride("mono", "Menlo, monospace"), '"Menlo", monospace, var(--font-mono-default)');
  assert.equal(fontFamilyOverride("ui", ""), "");
  assert.equal(fontFamilyOverride("mono", " , "), "");
});

test("a stored list loads as chips and serializes to the same CSS", () => {
  const stored = `  JetBrains Mono, "PingFang SC", 'Times New Roman' , SERIF, "monospace", , 微软雅黑 `;
  const chips = parseFontList(stored);
  assert.deepEqual(chips, [
    { name: "JetBrains Mono", generic: false },
    { name: "PingFang SC", generic: false },
    { name: "Times New Roman", generic: false },
    { name: "serif", generic: true },
    { name: "monospace", generic: false },
    { name: "微软雅黑", generic: false },
  ]);
  const serialized = serializeFontList(chips);
  assert.equal(serialized, 'JetBrains Mono, PingFang SC, Times New Roman, serif, "monospace", 微软雅黑');
  assert.equal(fontFamilyCss(serialized), fontFamilyCss(stored));
  assert.deepEqual(parseFontList(serialized), chips);
});

test("a family named like a generic keyword stays a family, and a bare keyword stays a keyword", () => {
  const family = [{ name: "monospace", generic: false }];
  assert.equal(fontFamilyCss(serializeFontList(family)), '"monospace"');
  assert.equal(fontFamilyCss(serializeFontList([{ name: "monospace", generic: true }])), "monospace");
  assert.deepEqual(fontChipFromText("  System-UI "), { name: "system-ui", generic: true });
});

test("typed text becomes one entry: commas dropped, whitespace collapsed, empty refused", () => {
  assert.deepEqual(fontChipFromText("Fira,  Code"), { name: "Fira Code", generic: false });
  assert.deepEqual(fontChipFromText(' "Noto Sans" '), { name: "Noto Sans", generic: false });
  assert.equal(fontChipFromText(" , "), null);
  assert.equal(fontChipFromText('""'), null);
});

test("a list that would pass the stored length limit is refused", () => {
  const name = "F".repeat(98);
  const four = Array.from({ length: 4 }, (_, index) => ({ name: `${name}${index}`, generic: false }));
  assert.equal(serializeFontList(four).length, 4 * 99 + 3 * 2);
  assert.equal(fitsFontFamilyLimit(four), true);
  assert.equal(fitsFontFamilyLimit([...four, { name: "x".repeat(97), generic: false }]), false);
  assert.equal(fitsFontFamilyLimit([...four, { name: "x".repeat(96), generic: false }]), true);
  assert.equal(serializeFontList([...four, { name: "x".repeat(96), generic: false }]).length, FONT_FAMILY_MAX_LENGTH);
});

test("moving an entry swaps it with its neighbour and stops at the ends", () => {
  const chips = ["a", "b", "c"].map((name) => ({ name, generic: false }));
  assert.deepEqual(moveFontChip(chips, 1, -1).map((chip) => chip.name), ["b", "a", "c"]);
  assert.deepEqual(moveFontChip(chips, 1, 1).map((chip) => chip.name), ["a", "c", "b"]);
  assert.deepEqual(moveFontChip(chips, 0, -1).map((chip) => chip.name), ["a", "b", "c"]);
  assert.deepEqual(moveFontChip(chips, 2, 1).map((chip) => chip.name), ["a", "b", "c"]);
});
