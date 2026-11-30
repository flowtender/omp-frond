import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { buildAskAnswersView } = await jiti.import("./ask-answers.ts");

const HTML = `<form><label>Token <input type="password" name="token"></label><label>Env <input name="env"></label></form>`;

test("each question is paired with its answer, and password answers are masked", () => {
  const details = {
    answers: [
      { name: "env", question: "Env", answer: "staging" },
      { name: "token", question: "Token", answer: "hunter2" },
    ],
  };
  const view = buildAskAnswersView(details, HTML);
  assert.deepEqual(view.rows.map((row) => [row.question, row.shown]), [["Env", "staging"], ["Token", "•••••••"]]);
});

test("option notes attach to their own question only", () => {
  const details = {
    answers: [{ name: "env", question: "Env", answer: "prod" }, { name: "size", question: "Size", answer: "L" }],
    notes: [{ name: "env", question: "Env", option: "Production", value: "prod", text: "after the freeze" }],
  };
  assert.deepEqual(buildAskAnswersView(details, HTML).rows.map((row) => row.notes), [["Production: after the freeze"], []]);
});

test("a timed-out submission is flagged", () => {
  assert.equal(buildAskAnswersView({ answers: [{ name: "env", question: "Env", answer: "x" }], timedOut: true }, HTML).timedOut, true);
});

test("the preface is the form's text outside its controls, without labels or markup", () => {
  const html = `<form><h3>Deploy &amp; verify</h3><p>Pick <b>one</b> target.</p><fieldset><legend>Env</legend><label><input type="radio" name="env" value="a"> Staging</label></fieldset></form>`;
  const view = buildAskAnswersView({ answers: [{ name: "env", question: "Env", answer: "a" }] }, html);
  assert.equal(view.preface, "Deploy & verify\nPick one target.");
});

test("details without answers give no view, so the result text is shown instead", () => {
  assert.equal(buildAskAnswersView({ answers: [] }, HTML), null);
  assert.equal(buildAskAnswersView(undefined, HTML), null);
  assert.equal(buildAskAnswersView({ answers: [{ question: 1, answer: "x" }] }, HTML), null);
});

test("a legend tells apart fields that share a question", () => {
  const html = `<form><fieldset><legend>Staging</legend><label>Host <input name="a"></label></fieldset><fieldset><legend>Production</legend><label>Host <input name="b"></label></fieldset></form>`;
  const details = { answers: [{ name: "a", question: "Host", answer: "1" }, { name: "b", question: "Host", answer: "2" }] };
  assert.deepEqual(buildAskAnswersView(details, html).rows.map((row) => [row.section, row.shown]), [["Staging", "1"], ["Production", "2"]]);
});

test("a password input is found through character references, and an answer with no control in the form is masked", () => {
  const html = `<form><label>Token <input type="pass&#119;ord" name="token"></label><label>Env <input name="env"></label></form>`;
  const details = { answers: [
    { name: "token", question: "Token", answer: "hunter2" },
    { name: "env", question: "Env", answer: "staging" },
    { name: "unlisted", question: "Unlisted", answer: "secret" },
  ] };
  assert.deepEqual(buildAskAnswersView(details, html).rows.map((row) => row.shown), ["•••••••", "staging", "••••••"]);
});
