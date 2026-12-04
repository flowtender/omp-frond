import assert from "node:assert/strict";
import test from "node:test";
import { COMPACT_MODES as SDK_MODES, parseCompactArgs as sdkParseCompactArgs } from "@oh-my-pi/pi-coding-agent/session/compact-modes";
import { parseSlashCommand } from "@oh-my-pi/pi-coding-agent/slash-commands/helpers/parse";
import { COMPACT_MODES, compactCommand, compactModeTakesFocus, parseCompactArgs, parseCompactSlashCommand } from "./compact-modes.ts";

test("mirrors the SDK's modes and which of them reject focus", () => {
  assert.deepEqual([...COMPACT_MODES], SDK_MODES.map((mode) => mode.name));
  for (const mode of SDK_MODES) {
    assert.equal(compactModeTakesFocus(mode.name), !mode.rejectsFocus, mode.name);
  }
});

// JSON drops undefined fields, which the SDK sets explicitly where frond omits them.
const plain = (value) => JSON.parse(JSON.stringify(value));

function asSdkShape(request) {
  return "error" in request ? request : { mode: request.mode, instructions: request.focus };
}

test("parses /compact arguments the way the SDK does, including its focus rejection", () => {
  const inputs = [
    "", "  ", "focus on the parser", "focus on soft", "soft", "SOFT focus on X", "handoff  keep the plan", "remote now",
    "snapcompact", "Snapcompact", "snapcompact \n ", "snapcompact focus on X", "soft\tfocus\non X", "softer focus", "soft: focus",
  ];
  for (const args of inputs) {
    assert.deepEqual(plain(asSdkShape(parseCompactArgs(args))), plain(sdkParseCompactArgs(args)), JSON.stringify(args));
  }
});

test("a typed /compact or /handoff splits its name at whitespace or a colon like the SDK's slash parser", () => {
  const inputs = [
    "/compact", "/compact  ", "/compact soft", "/compact:soft", "/compact: soft focus on X", "/compact:focus on X", "/compact\nsoft",
    "/compact snapcompact focus", "/compact:snapcompact focus", "/handoff", "/handoff keep the plan", "/handoff soft keep it",
    "/handoff:keep the plan", "/handoff:  ", "/Compact soft",
  ];
  for (const text of inputs) {
    const parsed = parseSlashCommand(text);
    const expected = parsed.name === "compact"
      ? sdkParseCompactArgs(parsed.args)
      : parsed.name === "handoff"
        ? { mode: "handoff", instructions: parsed.args || undefined }
        : null;
    const actual = parseCompactSlashCommand(text);
    assert.deepEqual(actual && plain(asSdkShape(actual)), plain(expected), text);
  }
  for (const text of ["compact soft", "/compaction", "/compact-soft", "/handoffs", "/", ""]) {
    assert.equal(parseCompactSlashCommand(text), null, text);
  }
});

test("builds the compact command from a request", () => {
  assert.deepEqual(compactCommand({}), { type: "compact" });
  assert.deepEqual(compactCommand({ mode: "handoff", focus: "keep the plan" }), {
    type: "compact",
    mode: "handoff",
    customInstructions: "keep the plan",
  });
});
