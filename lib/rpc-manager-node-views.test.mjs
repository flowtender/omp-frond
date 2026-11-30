import assert from "node:assert/strict";
import test from "node:test";
import { Settings } from "@oh-my-pi/pi-coding-agent";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const { AgentSessionWrapper } = await jiti.import("./rpc-manager.ts");
const { onCleanup, signal } = await jiti.import("@oh-my-pi/pi-tui");
const { jsx } = await jiti.import("@oh-my-pi/pi-tui/jsx-runtime");
const nextTurn = () => new Promise((resolve) => setImmediate(resolve));

function setup(t) {
  const inner = {
    sessionId: "node-views-test",
    sessionManager: { getCwd: () => "/tmp" },
    settings: Settings.isolated(),
    agent: { state: {}, abort() {} },
    dispose() {},
    extensionRunner: {},
  };
  const wrapper = new AgentSessionWrapper(inner);
  t.after(() => wrapper.destroy());
  const ui = wrapper.createExtensionUiContext();
  const events = [];
  wrapper.onEvent((event) => events.push(event));
  return { wrapper, ui, events };
}

const widgetEvents = (events) => events.filter((event) => event.method === "setWidget");
const customEvents = (events) => events.filter((event) => event.method === "custom");
const text = (lines) => lines.join("\n");

test("a widget factory returning pi-tui nodes draws rows and repaints when a signal it reads changes", (t) => {
  const { ui, events } = setup(t);
  const count = signal(1);
  ui.setWidget("counter", () => jsx("text", { text: () => `count ${count()}` }));

  assert.match(text(widgetEvents(events).at(-1).widgetLines), /count 1/);
  const before = widgetEvents(events).length;
  count.set(2);
  assert.equal(widgetEvents(events).length, before + 1);
  assert.match(text(widgetEvents(events).at(-1).widgetLines), /count 2/);

  ui.setWidget("counter", undefined);
  count.set(3);
  assert.equal(widgetEvents(events).at(-1).widgetLines, undefined);
});

test("a widget factory returning neither nodes nor rows fails with an extension_error", (t) => {
  const { ui, events } = setup(t);
  ui.setWidget("bad", () => ({ dispose() {} }));
  assert.equal(events.at(-1).type, "extension_error");
  assert.match(events.at(-1).error, /pi-tui nodes or a component with render\(width\)/);
});

test("a custom view of nodes takes keys on its focused node and done resolves custom()", async (t) => {
  const { wrapper, ui, events } = setup(t);
  const count = signal(0);
  let finish;
  const pending = ui.custom((_host, _theme, _keys, done) => {
    finish = done;
    return jsx("col", {
      onKey: (key) => {
        if (key.id === "enter") done(`picked ${count.peek()}`);
        else count.set(count.peek() + 1);
        return true;
      },
      children: jsx("text", { text: () => `presses ${count()}` }),
    });
  });
  await nextTurn();
  const open = customEvents(events).at(-1);
  assert.match(text(open.lines), /presses 0/);

  await wrapper.send({ type: "extension_ui_input", id: open.id, data: "x" });
  assert.match(text(customEvents(events).at(-1).lines), /presses 1/);

  await wrapper.send({ type: "extension_ui_input", id: open.id, data: "\r" });
  assert.equal(await pending, "picked 1");
  assert.equal(customEvents(events).at(-1).closed, true);
  assert.equal(wrapper.activeCustomUis.size, 0);
  assert.equal(typeof finish, "function");
});

test("a custom view repaints without requestRender when a signal changes outside input", async (t) => {
  const { ui, events } = setup(t);
  const status = signal("loading");
  void ui.custom(() => jsx("text", { text: () => status() }));
  await nextTurn();
  const before = customEvents(events).length;
  status.set("ready");
  assert.equal(customEvents(events).length, before + 1);
  assert.match(text(customEvents(events).at(-1).lines), /ready/);
});

test("aborting the custom signal closes the view and rejects; onHandle.close closes it and leaves the promise to done", async (t) => {
  const { wrapper, ui, events } = setup(t);
  const controller = new AbortController();
  const aborted = assert.rejects(
    ui.custom(() => jsx("text", { text: "abortable" }), { signal: controller.signal }),
    { name: "AbortError" },
  );
  await nextTurn();
  assert.equal(wrapper.activeCustomUis.size, 1);
  controller.abort();
  await aborted;
  assert.equal(customEvents(events).at(-1).closed, true);
  assert.equal(wrapper.activeCustomUis.size, 0);

  let handle;
  let finish;
  const pending = ui.custom((_host, _theme, _keys, done) => {
    finish = done;
    return jsx("text", { text: "closable" });
  }, { overlay: true, onHandle: (received) => { handle = received; } });
  await nextTurn();
  assert.equal(handle.closed, false);
  handle.close();
  assert.equal(handle.closed, true);
  assert.equal(customEvents(events).at(-1).closed, true);
  finish("late");
  assert.equal(await pending, "late");
});

test("a custom rows object keeps working as before", async (t) => {
  const { wrapper, ui, events } = setup(t);
  const inputs = [];
  const pending = ui.custom((_host, _theme, _keys, done) => ({
    render: () => ["rows view"],
    handleInput: (data) => { inputs.push(data); done("rows done"); },
  }));
  await nextTurn();
  const open = customEvents(events).at(-1);
  assert.deepEqual(open.lines, ["rows view"]);
  await wrapper.send({ type: "extension_ui_input", id: open.id, data: "q" });
  assert.equal(await pending, "rows done");
  assert.deepEqual(inputs, ["q"]);
});

test("a replacement of the focused node takes later keys and pastes", async (t) => {
  const { wrapper, ui, events } = setup(t);
  const swapped = signal(false);
  const received = [];
  const node = (name) => jsx("text", {
    text: name,
    onKey: () => { received.push(`key ${name}`); return true; },
    onPaste: () => { received.push(`paste ${name}`); return true; },
  });
  void ui.custom(() => () => (swapped() ? node("second") : node("first")));
  await nextTurn();
  const open = customEvents(events).at(-1);

  await wrapper.send({ type: "extension_ui_input", id: open.id, data: "x" });
  swapped.set(true);
  await wrapper.send({ type: "extension_ui_input", id: open.id, data: "y" });
  await wrapper.send({ type: "extension_ui_input", id: open.id, data: "\x1b[200~pasted\x1b[201~" });
  assert.deepEqual(received, ["key first", "key second", "paste second"]);
});

test("a view that finishes while it mounts is never published", async (t) => {
  const { wrapper, ui, events } = setup(t);
  const pending = ui.custom((_host, _theme, _keys, done) => jsx("text", { text: () => { done("early"); return "mounting"; } }));
  assert.equal(await pending, "early");
  await nextTurn();
  assert.equal(customEvents(events).length, 0);
  assert.equal(wrapper.activeCustomUis.size, 0);
  assert.equal(wrapper.pendingUiRequests.size, 0);
});

test("an overlay handle callback that throws closes the published overlay and settles custom()", async (t) => {
  const { wrapper, ui, events } = setup(t);
  const pending = ui.custom(() => jsx("text", { text: "overlay" }), {
    overlay: true,
    onHandle: () => { throw new Error("handle failed"); },
  });
  assert.equal(await pending, undefined);
  assert.equal(customEvents(events).at(-1).closed, true);
  assert.equal(events.some((event) => event.type === "extension_error" && /handle failed/.test(event.error)), true);
  assert.equal(wrapper.activeCustomUis.size, 0);
  assert.equal(wrapper.pendingUiRequests.size, 0);
});

test("custom() settles when view cleanup throws", async (t) => {
  const { wrapper, ui, events } = setup(t);
  let finish;
  const pending = ui.custom((_host, _theme, _keys, done) => {
    finish = done;
    onCleanup(() => { throw new Error("cleanup failed"); });
    return jsx("text", { text: "cleanup" });
  });
  await nextTurn();
  finish("closed");
  assert.equal(await pending, "closed");
  assert.equal(customEvents(events).at(-1).closed, true);
  assert.equal(wrapper.activeCustomUis.size, 0);
  assert.equal(wrapper.pendingUiRequests.size, 0);
});
