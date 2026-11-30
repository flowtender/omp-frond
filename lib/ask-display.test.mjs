import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { askAnswersView } = await jiti.import("./ask-display.ts");

const HTML = `<form><label>Token <input type="password" name="token"></label><label>Env <input name="env"></label></form>`;

test("each question is paired with its answer, and password answers are masked", () => {
  const details = {
    answers: [
      { name: "env", question: "Env", answer: "staging" },
      { name: "token", question: "Token", answer: "hunter2" },
    ],
  };
  const view = askAnswersView(details, { html: HTML });
  assert.deepEqual(view.rows.map((row) => [row.question, row.shown]), [["Env", "staging"], ["Token", "•••••••"]]);
});

test("option notes attach to their own question only", () => {
  const details = {
    answers: [{ name: "env", question: "Env", answer: "prod" }, { name: "size", question: "Size", answer: "L" }],
    notes: [{ name: "env", question: "Env", option: "Production", value: "prod", text: "after the freeze" }],
  };
  const view = askAnswersView(details, { html: HTML });
  assert.deepEqual(view.rows.map((row) => row.notes), [["Production: after the freeze"], []]);
});

test("a timed-out submission is flagged", () => {
  assert.equal(askAnswersView({ answers: [{ name: "a", question: "A", answer: "x" }], timedOut: true }, {}).timedOut, true);
});

test("the preface is the form's text outside its controls, without labels or markup", () => {
  const html = `<form><h3>Deploy &amp; verify</h3><p>Pick <b>one</b> target.</p><fieldset><legend>Env</legend><label><input type="radio" name="env" value="a"> Staging</label></fieldset></form>`;
  const view = askAnswersView({ answers: [{ name: "env", question: "Env", answer: "a" }] }, { html });
  assert.equal(view.preface, "Deploy & verify\nPick one target.");
});

test("details without answers give no view, so the result text is shown instead", () => {
  assert.equal(askAnswersView({ answers: [] }, { html: HTML }), null);
  assert.equal(askAnswersView(undefined, { html: HTML }), null);
  assert.equal(askAnswersView({ answers: [{ question: 1, answer: "x" }] }, {}), null);
});

test("a legend tells apart fields that share a question", () => {
  const html = `<form><fieldset><legend>Staging</legend><input name="a"></fieldset><fieldset><legend>Production</legend><input name="b"></fieldset></form>`;
  const details = { answers: [{ name: "a", question: "Host", answer: "1" }, { name: "b", question: "Host", answer: "2" }] };
  assert.deepEqual(askAnswersView(details, { html }).rows.map((row) => [row.section, row.shown]), [["Staging", "1"], ["Production", "2"]]);
});

test("a password input is found through character references, and an answer with no known control is masked", () => {
  const html = `<form><input type="pass&#119;ord" name="token"><input name="env"></form>`;
  const details = { answers: [
    { name: "token", question: "Token", answer: "hunter2" },
    { name: "env", question: "Env", answer: "staging" },
    { name: "ghost", question: "Ghost", answer: "secret" },
  ] };
  assert.deepEqual(askAnswersView(details, { html }).rows.map((row) => row.shown), ["•••••••", "staging", "••••••"]);
});
