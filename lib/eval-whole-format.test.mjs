import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { formatWholeEvalCode, peekWholeEvalCode } = await jiti.import("./eval-whole-format.ts");
const request = { formatter: "auto", cwd: "/whole-eval-test" };

test("JavaScript cells go to one worker request, concurrent calls share it, and a dead worker returns the source", async (t) => {
  const original = globalThis.Worker;
  const instances = [];
  globalThis.Worker = class {
    constructor(url) { this.url = url; this.messages = []; this.terminated = false; instances.push(this); }
    postMessage(message) { this.messages.push(message); }
    terminate() { this.terminated = true; }
  };
  t.after(() => { globalThis.Worker = original; });

  const source = "const wholeCell=1;";
  assert.equal(peekWholeEvalCode(source, "js", request), undefined);
  const first = formatWholeEvalCode(source, "js", request);
  assert.equal(formatWholeEvalCode(source, "js", request), first);
  assert.equal(instances.length, 1);
  assert.match(String(instances[0].url), /eval-format\.worker\.ts$/);
  assert.deepEqual(instances[0].messages.map((message) => message.source), [source]);
  assert.equal(peekWholeEvalCode(source, "js", request), undefined);
  instances[0].onmessage({ data: { id: instances[0].messages[0].id, formatted: "const wholeCell = 1;" } });
  assert.equal(await first, "const wholeCell = 1;");
  assert.equal(peekWholeEvalCode(source, "js", request), "const wholeCell = 1;");
  assert.equal(await formatWholeEvalCode(source, "js", request), "const wholeCell = 1;");
  assert.equal(instances[0].messages.length, 1);

  const stranded = formatWholeEvalCode("const stranded=1;", "js", request);
  instances[0].onerror();
  assert.equal(await stranded, "const stranded=1;");
  assert.ok(instances[0].terminated);
  void formatWholeEvalCode("const again=1;", "js", request);
  assert.equal(instances.length, 2);
});

test("a percent command is never sent to the formatter", async (t) => {
  const original = globalThis.Worker;
  let created = 0;
  globalThis.Worker = class { constructor() { created++; } };
  t.after(() => { globalThis.Worker = original; });
  assert.equal(await formatWholeEvalCode('%load "demo.js"', "js", request), '%load "demo.js"');
  assert.equal(created, 0);
});

test("Python asks the server once per cell and keys the answer by settings", async (t) => {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (_url, options) => {
    const body = JSON.parse(options.body);
    calls.push(body);
    return Response.json({ formatted: `${body.source} formatted in ${body.cwd}` });
  };
  t.after(() => { globalThis.fetch = original; });
  const source = "x=1\ny=2 # whole cell test";
  const first = formatWholeEvalCode(source, "python", request);
  assert.equal(formatWholeEvalCode(source, "python", request), first);
  assert.equal(await first, `${source} formatted in ${request.cwd}`);
  assert.equal(peekWholeEvalCode(source, "python", request), `${source} formatted in ${request.cwd}`);
  assert.equal(calls.length, 1);
  await formatWholeEvalCode(source, "python", { ...request, cwd: "/other" });
  assert.equal(calls.length, 2);
});

test("a formatter failure leaves the cell as written", async (t) => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("offline"); };
  t.after(() => { globalThis.fetch = original; });
  assert.equal(await formatWholeEvalCode("failure_example=1", "python", request), "failure_example=1");
});

test("the worker formats a whole JavaScript cell and keeps one the formatter rejects", async (t) => {
  const original = globalThis.self;
  const replies = [];
  globalThis.self = { postMessage: (message) => replies.push(message) };
  t.after(() => { globalThis.self = original; });
  await jiti.import("./eval-format.worker.ts");
  await globalThis.self.onmessage({ data: { id: 1, source: "const x=1;\nconst y=2;" } });
  await globalThis.self.onmessage({ data: { id: 2, source: "const = ;" } });
  assert.deepEqual(replies, [
    { id: 1, formatted: "const x = 1;\nconst y = 2;" },
    { id: 2, formatted: "const = ;" },
  ]);
});
