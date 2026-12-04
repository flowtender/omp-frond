import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { sessionBuildRows, editRejectionsValue, routedModelsValue, creditRows } = await jiti.import("./session-info-view.ts");

const t = (key, params = {}) => `${key}${Object.keys(params).length ? JSON.stringify(params) : ""}`;

test("a session written by one build lists it as the build, and a different running build after it", () => {
  const rows = sessionBuildRows({ builds: [{ n: 1, label: "19.4.0" }], runningBuild: "19.5.0" }, t);

  assert.deepEqual(rows, [["session.build", "19.4.0"], ["session.runningBuild", "19.5.0"]]);
});

test("a long build history shows the first build, a row for the elided ones, then the latest", () => {
  const builds = [{ n: 1, label: "a" }, { n: 6, label: "f" }, { n: 7, label: "g" }];
  const rows = sessionBuildRows({ builds }, t);

  assert.deepEqual(rows, [
    ["session.buildN{\"n\":1}", "a"],
    ['session.buildsHidden{"from":2,"to":5}', 'session.buildsHiddenCount{"count":4}'],
    ["session.buildN{\"n\":6}", "f"],
    ["session.buildN{\"n\":7}", "g"],
  ]);
});

test("edit rejections total the kinds, most frequent first, and read the kind names as words", () => {
  assert.equal(editRejectionsValue({ no_match: 1, old_text_missing: 2, anchor_stale: 1 }), "4 (old text missing 2, anchor stale 1, no match 1)");
});

test("a model that served several replies shows its count; one that served one does not", () => {
  assert.equal(routedModelsValue({ "gpt-b": 1, "gpt-a": 3, "gpt-c": 1 }), "gpt-a ×3, gpt-b, gpt-c");
});

test("AI credits that missed a billing frame are a lower bound and say how many calls lacked it", () => {
  const rows = creditRows({ aiu: { nano: 2_500_000_000, unknownCalls: 2 } }, t, "en-US");

  assert.deepEqual(rows, [["session.aiCredits", "2.5000+"], ["session.callsWithoutBilling", "2"]]);
});

test("premium requests round to two decimals and stay hidden at zero; credits show all three figures", () => {
  assert.deepEqual(creditRows({ premiumRequests: 0.004 }, t, "en-US"), []);
  assert.deepEqual(creditRows({ premiumRequests: 1.236, credits: { cost: 1234.56789, committedCost: 0, acuCost: 3 } }, t, "en-US"), [
    ["session.premiumRequests", "1.24"],
    ["session.credits", "1,234.5679"],
    ["session.committedCredits", "0"],
    ["session.committedAcu", "3"],
  ]);
});
