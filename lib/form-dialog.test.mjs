import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { formDataFromState, parseFormDialogState, prepareFormDialog } = await jiti.import("./form-dialog.ts");

const FORM = `<form>
<h3>Deploy</h3>
<img alt="logo" src="/etc/passwd.png">
<svg viewBox="0 0 10 10" aria-label="bar"><rect width="10" height="10"/></svg>
<fieldset>
  <legend>Target</legend>
  <label><input type="radio" name="env" value="staging" checked> Staging</label>
  <label><input type="radio" name="env" value="prod"> Production</label>
  <label><input type="radio" name="legacy" value="x" disabled> Legacy</label>
</fieldset>
<p>Which checks?</p>
<label><input type="checkbox" name="checks" value="lint" checked> Lint</label>
<label><input type="checkbox" name="checks" value="tests"> Tests</label>
<label>Replicas <input type="number" name="replicas" value="2"></label>
<label>Notes <textarea name="notes">draft</textarea></label>
<input type="text" placeholder="nameless">
<input type="hidden" name="source" value="smoke">
</form>`;

const empty = { choices: {}, texts: {} };

test("an untouched form submits its hidden, preselected and prefilled values", () => {
  const { form } = prepareFormDialog(FORM);
  assert.deepEqual(formDataFromState(form, empty), {
    source: "smoke",
    env: "staging",
    checks: ["lint"],
    replicas: 2,
    notes: "draft",
  });
});

test("the browser's choices replace preselections, and unchecking everything drops the field", () => {
  const { form } = prepareFormDialog(FORM);
  const data = formDataFromState(form, {
    choices: { env: { checked: [1] }, checks: { checked: [0, 1] } },
    texts: { replicas: "4" },
  });
  assert.equal(data.env, "prod");
  assert.deepEqual(data.checks, ["lint", "tests"]);
  assert.equal(data.replicas, 4);

  const cleared = formDataFromState(form, { choices: { env: { checked: [] } }, texts: {} });
  assert.equal("env" in cleared, false);
});

test("a typed Other answer replaces a radio's value and joins a checkbox group's array", () => {
  const { form } = prepareFormDialog(FORM);
  const data = formDataFromState(form, {
    choices: { env: { checked: [], other: "canary" }, checks: { checked: [1], other: "e2e" } },
    texts: {},
  });
  assert.equal(data.env, "canary");
  assert.deepEqual(data.checks, ["tests", "e2e"]);
});

test("a disabled option never submits, even when the browser reports it checked", () => {
  const { form } = prepareFormDialog(FORM);
  const data = formDataFromState(form, { choices: { legacy: { checked: [0] } }, texts: {} });
  assert.equal("legacy" in data, false);
});

test("pictures stay on the server and the browser gets numbered media blocks", () => {
  const { client, media } = prepareFormDialog(FORM);
  assert.deepEqual(media, [
    { kind: "image", src: "/etc/passwd.png" },
    { kind: "svg", markup: media[1].markup },
  ]);
  const blocks = client.sections.flatMap((section) => section.blocks);
  assert.deepEqual(blocks.filter((block) => block.kind === "media"), [
    { kind: "media", index: 0, alt: "logo" },
    { kind: "media", index: 1, alt: "bar" },
  ]);
  assert.equal(JSON.stringify(client).includes("passwd"), false);
});

test("controls without a name are not drawn, and each field carries the question it answers", () => {
  const { client } = prepareFormDialog(FORM);
  const fields = client.sections.flatMap((section) => section.blocks.flatMap((block) => (block.kind === "field" ? [block.field] : [])));
  assert.deepEqual(fields.map((field) => field.name), ["env", "legacy", "checks", "replicas", "notes"]);
  assert.equal(fields.find((field) => field.name === "checks").question, "Which checks?");
});

test("a malformed or hostile answer is rejected rather than trusted", () => {
  assert.equal(parseFormDialogState("not json"), undefined);
  assert.equal(parseFormDialogState("[]"), undefined);
  assert.equal(parseFormDialogState(JSON.stringify({ choices: { a: { checked: ["0"] } }, texts: {} })), undefined);
  assert.equal(parseFormDialogState(JSON.stringify({ choices: {}, texts: { a: 1 } })), undefined);
  assert.equal(parseFormDialogState(JSON.stringify({ choices: {}, texts: {}, timedOut: "yes" })), undefined);
});

test("field names from the model cannot reach Object.prototype through the answer", () => {
  const state = parseFormDialogState('{"choices":{},"texts":{"__proto__":"polluted","constructor":"x"}}');
  assert.deepEqual(Object.keys(state.texts), ["__proto__", "constructor"]);
  assert.equal({}.polluted, undefined);

  const { form } = prepareFormDialog('<form><input type="text" name="constructor" value="mine"></form>');
  assert.equal(formDataFromState(form, empty).constructor, "mine");
  assert.equal(formDataFromState(form, { choices: {}, texts: {} }).hasOwnProperty("constructor"), true);
});

test("a state flagged timedOut survives parsing", () => {
  assert.equal(parseFormDialogState(JSON.stringify({ choices: {}, texts: {}, timedOut: true })).timedOut, true);
});

const deck = (attrs, cards) => `<form><p>Intro</p><booldeck${attrs}>${cards}</booldeck></form>`;

test("a booldeck's cards reach the browser with default or relabelled sides", () => {
  const plain = prepareFormDialog(deck("", `<card name="a"><p>First?</p></card>`)).client.cards;
  assert.deepEqual([plain[0].name, plain[0].question, plain[0].yes, plain[0].no], ["a", "First?", "Yes", "No"]);
  const relabelled = prepareFormDialog(deck(` yes="Agree" no="Disagree"`, `<card name="a"><p>First?</p></card>`)).client.cards;
  assert.deepEqual([relabelled[0].yes, relabelled[0].no], ["Agree", "Disagree"]);
});

test("a card's picture becomes a numbered media block and never carries its source", () => {
  const { client, media } = prepareFormDialog(deck("", `<card name="a"><p>Looks right?</p><img alt="shot" src="/etc/passwd.png"></card>`));
  assert.deepEqual(client.cards[0].blocks.map((block) => block.kind), ["text", "media"]);
  assert.equal(client.cards[0].title, 0);
  assert.equal(media.length, 1);
  assert.equal(JSON.stringify(client).includes("passwd"), false);
});

test("answered cards submit their verdict and skipped cards are omitted", () => {
  const { form } = prepareFormDialog(deck("", `<card name="a"><p>A?</p></card><card name="b"><p>B?</p></card><card name="c"><p>C?</p></card>`));
  assert.deepEqual(formDataFromState(form, { choices: {}, texts: {}, cards: { a: true, c: false, stray: true } }), { a: true, c: false });
});

test("a deck with no cards draws none and submits nothing", () => {
  const { client, form } = prepareFormDialog(deck("", ""));
  assert.deepEqual(client.cards, []);
  assert.deepEqual(formDataFromState(form, { choices: {}, texts: {}, cards: {} }), {});
});

test("card verdicts must be booleans", () => {
  assert.equal(parseFormDialogState(JSON.stringify({ choices: {}, texts: {}, cards: { a: "yes" } })), undefined);
  assert.deepEqual(parseFormDialogState(JSON.stringify({ choices: {}, texts: {}, cards: { a: true } })).cards, { a: true });
});
