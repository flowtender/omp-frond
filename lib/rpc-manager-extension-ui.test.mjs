import assert from "node:assert/strict";
import test from "node:test";
import { AgentSession, Settings } from "@oh-my-pi/pi-coding-agent";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const { AgentSessionWrapper } = await jiti.import("./rpc-manager.ts");
const { subscribeActivity } = await jiti.import("./activity-bus.ts");
const nextTurn = () => new Promise((resolve) => setImmediate(resolve));

function setup(t, handler = async () => {}) {
  let ui;
  const errors = [];
  const inner = {
    sessionId: "extension-ui-test",
    isStreaming: false, isCompacting: false, isBashRunning: false, isIdle: true,
    sessionManager: { getCwd: () => "/tmp" },
    settings: Settings.isolated(),
    agent: { state: {}, abort() {} },
    abortRetry() {}, abortCompaction() {}, abortBranchSummary() {}, dispose() {},
    // Use the SDK's actual command dispatch and idle-agent abort paths.
    prompt: AgentSession.prototype.prompt,
    _tryExecuteExtensionCommand: AgentSession.prototype._tryExecuteExtensionCommand,
    abort: AgentSession.prototype.abort,
    waitForIdle: AgentSession.prototype.waitForIdle,
    _extensionRunner: {
      getCommand: () => ({ handler: () => handler(ui) }),
      createCommandContext: () => ({}),
      emitError: (error) => errors.push(error),
    },
    extensionRunner: {},
  };
  const wrapper = new AgentSessionWrapper(inner);
  t.after(() => wrapper.destroy());
  ui = wrapper.createExtensionUiContext();
  const events = [];
  wrapper.onEvent((event) => events.push(event));
  return { wrapper, ui, events, errors };
}

for (const method of ["select", "confirm", "input", "editor", "custom"]) {
  test(`Stop unwinds a command waiting on ${method} and closes its UI`, async (t) => {
    let continued = false;
    let disposed = 0;
    const { wrapper, events, errors } = setup(t, async (ui) => {
      if (method === "custom") {
        await ui.custom(() => ({ render: () => ["Choose"], dispose: () => { disposed += 1; } }));
      } else {
        await ui[method]("Choose", method === "select" ? ["A", "B"] : "Details");
      }
      continued = true;
    });
    const sending = wrapper.send({ type: "prompt", message: "/choose" });
    await nextTurn();
    const request = events.find((event) => event.method === method);
    assert.ok(request);
    assert.equal(wrapper.isRunning(), true);

    await wrapper.send({ type: "abort" });
    await sending;
    await nextTurn();
    assert.equal(continued, false);
    assert.equal(wrapper.isRunning(), false);
    assert.equal(wrapper.pendingUiRequests.size, 0);
    assert.equal(wrapper.pendingUiResponses.size, 0);
    assert.equal(wrapper.activeCustomUis.size, 0);
    assert.equal(errors.length, 1);
    assert.match(errors[0].error, /cancelled by Stop/);
    assert.ok(events.some((event) => event.id === request.id && (event.type === "extension_ui_closed" || event.closed)));
    assert.ok(events.some((event) => event.type === "prompt_done"));
    assert.equal(disposed, method === "custom" ? 1 : 0);
    const replay = [];
    wrapper.onEvent((event) => replay.push(event))();
    assert.equal(replay.some((event) => event.id === request.id), false);

    // A later explicit command can ask again; answering still resumes it.
    const nextSending = wrapper.send({ type: "prompt", message: "/choose" });
    await nextTurn();
    const nextRequest = events.findLast((event) => event.method === method && !event.closed);
    assert.notEqual(nextRequest.id, request.id);
    if (method === "custom") wrapper.closeCustomUi(nextRequest.id, "A");
    else await wrapper.send({ type: "extension_ui_response", id: nextRequest.id, value: "A", confirmed: true });
    await nextSending;
    assert.equal(continued, true);
  });
}

test("normal cancel and caller abort keep UI defaults and notify all subscribers", async (t) => {
  const { wrapper, ui, events } = setup(t);
  const pending = ui.select("Choose", ["A"]);
  const request = events.at(-1);
  await wrapper.send({ type: "extension_ui_response", id: request.id, cancelled: true });
  assert.equal(await pending, undefined);
  assert.deepEqual(events.at(-1), { type: "extension_ui_closed", id: request.id });

  const controller = new AbortController();
  const confirm = ui.confirm("Confirm", "Continue?", { signal: controller.signal });
  controller.abort();
  assert.equal(await confirm, false);
  assert.equal(wrapper.pendingUiRequests.size, 0);
});

test("select sends option labels as strings and descriptions positionally", async (t) => {
  const { wrapper, ui, events } = setup(t);
  const pending = ui.select("Spend a saved reset?", [
    { label: "Yes", description: "Redeem now" },
    "Maybe",
    { label: "No" },
  ]);
  const request = events.at(-1);
  assert.deepEqual(request.options, ["Yes", "Maybe", "No"]);
  assert.deepEqual(request.optionDetails, [{ description: "Redeem now" }, {}, {}]);
  await wrapper.send({ type: "extension_ui_response", id: request.id, value: "Yes" });
  assert.equal(await pending, "Yes");
});

test("select without descriptions omits optionDetails", async (t) => {
  const { ui, events } = setup(t);
  void ui.select("Choose", ["A", { label: "B", description: "  " }]);
  const request = events.at(-1);
  assert.deepEqual(request.options, ["A", "B"]);
  assert.equal("optionDetails" in request, false);
});

test("Stop cancels a custom UI factory that has not mounted yet", async (t) => {
  const { wrapper, ui, events } = setup(t);
  let finishFactory;
  let disposed = false;
  const pending = ui.custom(() => new Promise((resolve) => { finishFactory = resolve; }));
  const rejected = assert.rejects(pending, { name: "AbortError" });
  await nextTurn();
  await wrapper.send({ type: "abort" });
  await rejected;
  finishFactory({ render: () => ["Late panel"], dispose: () => { disposed = true; } });
  await nextTurn();
  assert.equal(disposed, true);
  assert.equal(events.some((event) => event.method === "custom"), false);
  assert.equal(wrapper.activeCustomUis.size, 0);
  await assert.rejects(ui.select("Reopen after Stop", ["A"]), { name: "AbortError" });
});

test("Stop before custom UI initialization does not invoke the factory", async (t) => {
  const { wrapper, ui } = setup(t);
  let invoked = false;
  const pending = ui.custom(() => { invoked = true; return { render: () => [] }; });
  const rejected = assert.rejects(pending, { name: "AbortError" });
  await wrapper.send({ type: "abort" });
  await rejected;
  assert.equal(invoked, false);
});

test("pendingExtensionUiIds lists the requests a joining client must reconcile, and drops answered ones", async (t) => {
  const { wrapper, ui, events } = setup(t);
  assert.deepEqual(wrapper.pendingExtensionUiIds(), []);
  const pending = ui.select("Choose", ["A"]);
  const request = events.at(-1);
  assert.deepEqual(wrapper.pendingExtensionUiIds(), [request.id]);
  await wrapper.send({ type: "extension_ui_response", id: request.id, value: "A" });
  assert.equal(await pending, "A");
  assert.deepEqual(wrapper.pendingExtensionUiIds(), []);
});

const dialogRequests = (events, method = "confirm") =>
  events.filter((event) => event.type === "extension_ui_request" && event.method === method);

test("a second blocking dialog waits for the first and is shown once it is answered", async (t) => {
  const { wrapper, ui, events } = setup(t);
  const first = ui.confirm("First", "One?");
  const second = ui.select("Second", ["A"]);
  let secondSettled = false;
  void second.then(() => { secondSettled = true; });

  const [firstRequest] = dialogRequests(events);
  assert.equal(dialogRequests(events).length, 1);
  assert.equal(dialogRequests(events, "select").length, 0);
  assert.deepEqual(wrapper.pendingExtensionUiIds(), [firstRequest.id]);
  assert.equal(wrapper.pendingUiResponses.size, 1);

  // A late joiner replays only the dialog on screen.
  const replay = [];
  wrapper.onEvent((event) => replay.push(event))();
  assert.deepEqual(dialogRequests(replay).map((event) => event.id), [firstRequest.id]);
  assert.equal(dialogRequests(replay, "select").length, 0);

  await wrapper.send({ type: "extension_ui_response", id: firstRequest.id, confirmed: true });
  assert.equal(await first, true);
  const [secondRequest] = dialogRequests(events, "select");
  assert.ok(secondRequest);
  assert.equal(secondSettled, false);
  assert.deepEqual(wrapper.pendingExtensionUiIds(), [secondRequest.id]);
  // The first's closing event precedes the second's request.
  const closedAt = events.findIndex((event) => event.type === "extension_ui_closed" && event.id === firstRequest.id);
  assert.ok(closedAt >= 0 && closedAt < events.indexOf(secondRequest));

  await wrapper.send({ type: "extension_ui_response", id: secondRequest.id, value: "A" });
  assert.equal(await second, "A");
  assert.deepEqual(wrapper.pendingExtensionUiIds(), []);
});

test("non-blocking requests are not held behind a dialog", (t) => {
  const { ui, events } = setup(t);
  void ui.confirm("First", "One?");
  ui.notify("hello", "info");
  ui.setStatus("key", "text");
  assert.ok(events.some((event) => event.method === "notify"));
  assert.ok(events.some((event) => event.method === "setStatus"));
});

test("a queued dialog's timer starts when it is shown, and the first's timeout shows it", async (t) => {
  const { ui, events } = setup(t);
  const first = ui.confirm("First", "One?", { timeout: 30 });
  const second = ui.confirm("Second", "Two?", { timeout: 60 });
  const [firstRequest] = dialogRequests(events);
  assert.equal(dialogRequests(events).length, 1);

  assert.equal(await first, false);
  const [, secondRequest] = dialogRequests(events);
  assert.ok(secondRequest);
  assert.equal(secondRequest.timeout, 60);
  // Its deadline counts from the moment it was shown, which is after the first's.
  assert.ok(secondRequest.expiresAt >= firstRequest.expiresAt + 60 - 5);
  assert.equal(await second, false);
  assert.ok(events.some((event) => event.type === "extension_ui_closed" && event.id === secondRequest.id));
});

test("a queued dialog aborted by its own signal is never shown and the next one is", async (t) => {
  const { wrapper, ui, events } = setup(t);
  const first = ui.confirm("First", "One?");
  const controller = new AbortController();
  const second = ui.confirm("Second", "Two?", { signal: controller.signal });
  const third = ui.confirm("Third", "Three?");
  controller.abort();
  assert.equal(await second, false);
  assert.equal(dialogRequests(events).length, 1);
  assert.equal(events.filter((event) => event.type === "extension_ui_closed").length, 0);

  const [firstRequest] = dialogRequests(events);
  await wrapper.send({ type: "extension_ui_response", id: firstRequest.id, confirmed: true });
  assert.equal(await first, true);
  const requests = dialogRequests(events);
  assert.equal(requests.length, 2);
  assert.equal(requests[1].title, "Third");
  await wrapper.send({ type: "extension_ui_response", id: requests[1].id, confirmed: true });
  assert.equal(await third, true);
});

test("a dialog whose signal is already aborted when its turn comes is skipped", async (t) => {
  const { wrapper, ui, events } = setup(t);
  const controller = new AbortController();
  const first = ui.confirm("First", "One?", { signal: controller.signal });
  const second = ui.confirm("Second", "Two?");
  controller.abort();
  assert.equal(await first, false);
  // Aborting the one on screen hands the slot on at once.
  assert.equal(dialogRequests(events).length, 2);
  await wrapper.send({ type: "extension_ui_response", id: dialogRequests(events)[1].id, confirmed: true });
  assert.equal(await second, true);
});

test("Stop settles every queued dialog without ever showing it", async (t) => {
  let continued = false;
  const { wrapper, events, errors } = setup(t, async (ui) => {
    await Promise.all([ui.confirm("First", "One?"), ui.confirm("Second", "Two?"), ui.select("Third", ["A"])]);
    continued = true;
  });
  const sending = wrapper.send({ type: "prompt", message: "/ask" });
  await nextTurn();
  assert.equal(dialogRequests(events).length, 1);

  await wrapper.send({ type: "abort" });
  await sending;
  await nextTurn();
  assert.equal(continued, false);
  assert.equal(dialogRequests(events).length, 1);
  assert.equal(dialogRequests(events, "select").length, 0);
  assert.equal(errors.length, 1);
  assert.match(errors[0].error, /cancelled by Stop/);
  assert.equal(wrapper.pendingUiRequests.size, 0);
  assert.equal(wrapper.pendingUiResponses.size, 0);
  assert.equal(wrapper.uiDialogQueue.length, 0);

  // The slot is free again: the next prompt's dialog is shown at once.
  const nextSending = wrapper.send({ type: "prompt", message: "/ask" });
  await nextTurn();
  assert.equal(dialogRequests(events).length, 2);
  await wrapper.send({ type: "abort" });
  await nextSending;
});

test("dispose settles queued dialogs with their defaults without showing them", async (t) => {
  const { wrapper, ui, events } = setup(t);
  const first = ui.confirm("First", "One?");
  const second = ui.confirm("Second", "Two?");
  const third = ui.input("Third");
  wrapper.destroy();
  assert.equal(await first, false);
  assert.equal(await second, false);
  assert.equal(await third, undefined);
  assert.equal(dialogRequests(events).length, 1);
  assert.equal(dialogRequests(events, "input").length, 0);
  assert.equal(wrapper.uiDialogQueue.length, 0);
  assert.equal(wrapper.pendingUiRequests.size, 0);
});

const queueEvents = (events) => events.filter((event) => event.type === "extension_ui_queue").map((event) => event.queued);

test("the queue count is announced when a dialog waits and each time one is handed on", async (t) => {
  const { wrapper, ui, events } = setup(t);
  assert.equal(wrapper.queuedExtensionUiCount(), 0);
  const first = ui.confirm("First", "One?");
  assert.deepEqual(queueEvents(events), [], "a dialog shown at once leaves nothing waiting");
  const second = ui.confirm("Second", "Two?");
  const third = ui.confirm("Third", "Three?");
  assert.equal(wrapper.queuedExtensionUiCount(), 2);
  assert.deepEqual(queueEvents(events), [1, 2]);

  // A client that joins now starts from the count rather than from an event.
  const replay = [];
  wrapper.onEvent((event) => replay.push(event))();
  assert.deepEqual(queueEvents(replay), []);

  await wrapper.send({ type: "extension_ui_response", id: dialogRequests(events)[0].id, confirmed: true });
  assert.equal(await first, true);
  assert.equal(wrapper.queuedExtensionUiCount(), 1);
  assert.deepEqual(queueEvents(events), [1, 2, 1]);
  await wrapper.send({ type: "extension_ui_response", id: dialogRequests(events)[1].id, confirmed: true });
  assert.equal(await second, true);
  assert.deepEqual(queueEvents(events), [1, 2, 1, 0]);
  await wrapper.send({ type: "extension_ui_response", id: dialogRequests(events)[2].id, confirmed: true });
  assert.equal(await third, true);
  assert.equal(wrapper.queuedExtensionUiCount(), 0);
  assert.deepEqual(queueEvents(events), [1, 2, 1, 0], "nothing changes once the last one is answered");
});

test("a queued dialog that is aborted before its turn lowers the announced count", async (t) => {
  const { wrapper, ui, events } = setup(t);
  void ui.confirm("First", "One?");
  const controller = new AbortController();
  const second = ui.confirm("Second", "Two?", { signal: controller.signal });
  void ui.confirm("Third", "Three?");
  assert.deepEqual(queueEvents(events), [1, 2]);
  controller.abort();
  assert.equal(await second, false);
  assert.equal(wrapper.queuedExtensionUiCount(), 1);
  assert.deepEqual(queueEvents(events), [1, 2, 1]);
});

test("presenting and settling a dialog publishes the awaiting topic", async (t) => {
  const { wrapper, ui, events } = setup(t);
  const heard = [];
  const stop = subscribeActivity(
    new Set(["awaiting"]),
    (topic) => ({ topic, awaitingInputSessionIds: wrapper.isAwaitingInput() ? ["extension-ui-test"] : [] }),
    (frame) => heard.push(frame.awaitingInputSessionIds.length),
  );
  t.after(stop);
  assert.deepEqual(heard, [0]);
  const answer = ui.confirm("First", "One?");
  assert.deepEqual(heard, [0, 1]);
  await wrapper.send({ type: "extension_ui_response", id: dialogRequests(events)[0].id, confirmed: true });
  await answer;
  assert.deepEqual(heard, [0, 1, 0]);
});

test("a session is awaiting input while an ask dialog is on screen and stops when it settles", async (t) => {
  const { wrapper, ui, events } = setup(t);
  assert.equal(wrapper.isAwaitingInput(), false);
  const answer = ui.askDialog([{ id: "q", question: "Which?", options: [{ label: "A" }] }]);
  assert.equal(wrapper.isAwaitingInput(), true);
  await wrapper.send({ type: "extension_ui_response", id: dialogRequests(events, "ask")[0].id, cancelled: true });
  await answer;
  assert.equal(wrapper.isAwaitingInput(), false);
});

test("a session stays awaiting input while a queued dialog follows the one answered", async (t) => {
  const { wrapper, ui, events } = setup(t);
  const first = ui.confirm("First", "One?");
  const second = ui.confirm("Second", "Two?");
  await wrapper.send({ type: "extension_ui_response", id: dialogRequests(events)[0].id, confirmed: true });
  await first;
  assert.equal(wrapper.isAwaitingInput(), true);
  await wrapper.send({ type: "extension_ui_response", id: dialogRequests(events)[1].id, confirmed: true });
  await second;
  assert.equal(wrapper.isAwaitingInput(), false);
});

test("an open custom view counts as awaiting input until it closes", async (t) => {
  const { wrapper, ui } = setup(t);
  let done;
  const view = ui.custom((_tui, _theme, _keys, finish) => {
    done = finish;
    return { render: () => ["panel"] };
  });
  await nextTurn();
  assert.equal(wrapper.isAwaitingInput(), true);
  done("ok");
  await view;
  assert.equal(wrapper.isAwaitingInput(), false);
});

test("Stop empties the announced queue", async (t) => {
  const { wrapper, events } = setup(t, async (ui) => {
    await Promise.all([ui.confirm("First", "One?"), ui.confirm("Second", "Two?"), ui.select("Third", ["A"])]);
  });
  const sending = wrapper.send({ type: "prompt", message: "/ask" });
  await nextTurn();
  assert.equal(wrapper.queuedExtensionUiCount(), 2);
  assert.deepEqual(queueEvents(events), [1, 2]);
  await wrapper.send({ type: "abort" });
  await sending;
  await nextTurn();
  assert.equal(wrapper.queuedExtensionUiCount(), 0);
  assert.equal(queueEvents(events).at(-1), 0, "clients are told the queue is empty, not left showing a stale hint");
});

test("onEvent replays the assistant reply in progress until its message or run ends", (t) => {
  const { wrapper } = setup(t);
  const message = { role: "assistant", content: [{ type: "text", text: "Hel" }] };
  const update = {
    type: "message_update",
    message,
    assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "l", partial: message },
  };
  wrapper.trackStreamingMessageEvent(update);
  const joined = [];
  wrapper.onEvent((event) => joined.push(event));
  // The listener starts from the reply so far: replaying the block event too would apply its text twice.
  assert.deepEqual(joined.filter((event) => event.type === "message_update"), [{ type: "message_update", message }]);
  wrapper.trackStreamingMessageEvent({ type: "message_end", message: update.message });
  const afterEnd = [];
  wrapper.onEvent((event) => afterEnd.push(event));
  assert.deepEqual(afterEnd.filter((event) => event.type === "message_update"), []);
  wrapper.trackStreamingMessageEvent(update);
  wrapper.trackStreamingMessageEvent({ type: "agent_end", messages: [] });
  const afterRun = [];
  wrapper.onEvent((event) => afterRun.push(event));
  assert.deepEqual(afterRun.filter((event) => event.type === "message_update"), []);
});
