import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";
import { Settings } from "@oh-my-pi/pi-coding-agent";
import { AsyncJobManager } from "@oh-my-pi/pi-coding-agent/async";
import { asyncJobSnapshot } from "@oh-my-pi/pi-coding-agent/session/async-job-views";

const jiti = createJiti(import.meta.url, {
  interopDefault: true,
  moduleCache: false,
});
const { AgentSessionWrapper } = await jiti.import("./rpc-manager.ts");
const { registerSessionLivenessProvider } = await jiti.import("./session-liveness.ts");

const nextTurn = () => new Promise((resolve) => setImmediate(resolve));

function makePromptInner(prompt) {
  return {
    sessionId: "session-1",
    isBashRunning: false,
    isStreaming: false,
    extensionRunner: {},
    sessionManager: { getCwd: () => "/tmp", getSessionName: () => undefined },
    settings: Settings.isolated(),
    // The session-level prompt the SDK renders from its current options.
    systemPrompt: "",
    agent: { state: {} },
    getContextUsage: () => null,
    getSteeringMessages: () => [],
    getFollowUpMessages: () => [],
    prompt,
    dispose() {},
  };
}

test("standalone jobs are streamed and recoverable without duplicating agent jobs", async (t) => {
  const manager = new AsyncJobManager({ maxRunningJobs: 2 });
  const inner = makePromptInner(() => Promise.resolve());
  inner.asyncJobManager = manager;
  inner.getAsyncJobSnapshot = () => asyncJobSnapshot(manager, "main");
  const wrapper = new AgentSessionWrapper(inner);
  const settle = Promise.withResolvers();
  t.after(async () => {
    settle.resolve("done");
    wrapper.destroy();
    await manager.dispose();
  });

  const updates = [];
  wrapper.onEvent((event) => {
    if (event.type === "background_jobs") updates.push(event.jobs);
  });
  manager.publishCompleted("task", "Has a subagent row", { text: "done" }, { ownerId: "main", agentId: "child" });
  manager.publishCompleted("eval", "Belongs to a child", { text: "done" }, { ownerId: "child" });
  const id = manager.register("bash", "Standalone command", () => settle.promise, { ownerId: "main" });
  const running = [{ id, type: "bash", label: "Standalone command", status: "running" }];
  assert.deepEqual(updates.at(-1), running);
  assert.deepEqual((await wrapper.send({ type: "get_state" })).backgroundJobs, running);

  settle.resolve("done");
  await manager.getJob(id).promise;
  const completed = [{ ...running[0], status: "completed" }];
  assert.deepEqual(updates.at(-1), completed);
  assert.deepEqual((await wrapper.send({ type: "get_state" })).backgroundJobs, completed);

  const reconnect = [];
  wrapper.onEvent((event) => reconnect.push(event));
  assert.deepEqual(reconnect, [{ type: "background_jobs", jobs: completed }]);
});

test("get_state waits for extension resources before returning the system prompt", async (t) => {
  let finishBinding;
  const inner = makePromptInner(() => Promise.resolve());
  inner.systemPrompt = "before extensions";
  inner.bindExtensions = () => new Promise((resolve) => {
    finishBinding = () => {
      // Binding extensions can rewrite the prompt, so get_state must read it afterwards.
      inner.systemPrompt = "after extensions";
      resolve();
    };
  });

  const wrapper = new AgentSessionWrapper(inner);
  t.after(() => wrapper.destroy());
  wrapper.beginExtensionBinding();

  let settled = false;
  const statePromise = wrapper.send({ type: "get_state" }).then((state) => {
    settled = true;
    return state;
  });
  await nextTurn();

  assert.equal(settled, false);
  finishBinding();
  const state = await statePromise;

  assert.equal(state.systemPrompt, "after extensions");
});

test("get_state reports the prompt of a session that has not run anything yet", async (t) => {
  // Pi 0.86 replays agent.state.systemPrompt from the transcript, so it is empty until the
  // first run persists a system message. Reporting that empty string made the System panel
  // claim "the prompt is empty (tools are disabled)" on every brand-new session.
  const inner = makePromptInner(() => Promise.resolve());
  Object.defineProperty(inner.agent.state, "systemPrompt", {
    get: () => "",
    enumerable: true,
  });
  inner.systemPrompt = "Pi rendered prompt";

  const wrapper = new AgentSessionWrapper(inner);
  t.after(() => wrapper.destroy());

  const state = await wrapper.send({ type: "get_state" });
  assert.equal(state.systemPrompt, "Pi rendered prompt");
});

test("get_state keeps reporting the replayed prompt once the transcript has one", async (t) => {
  // After a run the session getter falls back to the base options, which no longer carry the
  // sections a before_agent_start handler changed for that run; the transcript still does.
  const inner = makePromptInner(() => Promise.resolve());
  Object.defineProperty(inner.agent.state, "systemPrompt", {
    get: () => "base prompt\n\nextension section",
    enumerable: true,
  });
  inner.systemPrompt = "base prompt";

  const wrapper = new AgentSessionWrapper(inner);
  t.after(() => wrapper.destroy());

  const state = await wrapper.send({ type: "get_state" });
  assert.equal(state.systemPrompt, "base prompt\n\nextension section");
});

test("prompt commands wait for SDK preflight acceptance before acknowledging", async (t) => {
  let acceptPreflight;
  let finishPrompt;
  const inner = makePromptInner((_message, options) => new Promise((resolve) => {
    acceptPreflight = () => options.preflightResult("started");
    finishPrompt = resolve;
  }));
  const wrapper = new AgentSessionWrapper(inner);
  t.after(() => wrapper.destroy());
  const events = [];
  wrapper.onEvent((event) => events.push(event));

  let acknowledged = false;
  const sending = wrapper.send({ type: "prompt", message: "hello" }).then(() => {
    acknowledged = true;
  });
  await nextTurn();

  assert.equal(acknowledged, false);
  assert.equal(wrapper.isRunning(), true);

  acceptPreflight();
  await sending;

  assert.equal(acknowledged, true);
  assert.equal(wrapper.isRunning(), true);
  assert.equal(events.some((event) => event.type === "prompt_done"), false);

  finishPrompt();
  await nextTurn();

  assert.equal(wrapper.isRunning(), false);
  assert.equal(events.filter((event) => event.type === "prompt_done").length, 1);
});

test("completion notification waits for an accepted agent run to become idle", async (t) => {
  let finishPrompt;
  let sdkListener;
  const completed = [];
  const inner = makePromptInner((_message, options) => new Promise((resolve) => {
    inner.isStreaming = true;
    options.preflightResult("started");
    finishPrompt = () => {
      inner.isStreaming = false;
      resolve();
    };
  }));
  inner.subscribe = (listener) => {
    sdkListener = listener;
    return () => {};
  };

  const wrapper = new AgentSessionWrapper(inner, {
    onAgentRunComplete: (sessionId) => completed.push(sessionId),
  });
  t.after(() => wrapper.destroy());
  wrapper.start();

  await wrapper.send({ type: "prompt", message: "hello" });
  sdkListener({ type: "agent_start" });
  sdkListener({ type: "agent_pause", messages: [], yielded: false, awaiting: false });
  sdkListener({ type: "agent_pause", messages: [], yielded: true, awaiting: false });
  inner.isStreaming = false;
  sdkListener({ type: "agent_end", messages: [] });
  assert.deepEqual(completed, []);

  finishPrompt();
  await nextTurn();
  assert.deepEqual(completed, ["session-1"]);

  sdkListener({ type: "agent_end", messages: [] });
  assert.deepEqual(completed, ["session-1"]);
});

test("a stopped run announces nothing, and its prompt_done says it was stopped", async (t) => {
  let finishPrompt;
  let sdkListener;
  const completed = [];
  const events = [];
  const inner = makePromptInner((_message, options) => new Promise((resolve) => {
    inner.isStreaming = true;
    options.preflightResult("started");
    finishPrompt = (aborted) => {
      // The SDK settles the run before prompt() resolves.
      inner.isStreaming = false;
      sdkListener({
        type: "agent_end",
        messages: [{ role: "assistant", stopReason: aborted ? "aborted" : "stop" }],
      });
      resolve();
    };
  }));
  inner.subscribe = (listener) => {
    sdkListener = listener;
    return () => {};
  };

  const wrapper = new AgentSessionWrapper(inner, {
    onAgentRunComplete: (sessionId) => completed.push(sessionId),
  });
  t.after(() => wrapper.destroy());
  wrapper.start();
  wrapper.onEvent((event) => events.push(event));

  await wrapper.send({ type: "prompt", message: "stop me" });
  sdkListener({ type: "agent_start" });
  finishPrompt(true);
  await nextTurn();
  assert.deepEqual(completed, []);
  assert.deepEqual(events.filter((event) => event.type === "prompt_done"), [{ type: "prompt_done", aborted: true }]);

  // The next prompt that finishes is announced again.
  await wrapper.send({ type: "prompt", message: "finish" });
  sdkListener({ type: "agent_start" });
  finishPrompt(false);
  await nextTurn();
  assert.deepEqual(completed, ["session-1"]);
  assert.deepEqual(events.filter((event) => event.type === "prompt_done").at(-1), { type: "prompt_done" });
});

test("completion notification covers extension-injected runs without an SSE client", (t) => {
  let sdkListener;
  const completed = [];
  const inner = makePromptInner(() => Promise.resolve());
  inner.subscribe = (listener) => {
    sdkListener = listener;
    return () => {};
  };

  const wrapper = new AgentSessionWrapper(inner, {
    onAgentRunComplete: (sessionId) => completed.push(sessionId),
  });
  t.after(() => wrapper.destroy());
  wrapper.start();

  inner.isStreaming = true;
  sdkListener({ type: "agent_start" });
  sdkListener({ type: "agent_pause", messages: [], yielded: false, awaiting: false });
  assert.deepEqual(completed, []);

  inner.isStreaming = false;
  sdkListener({ type: "agent_end", messages: [] });
  assert.deepEqual(completed, ["session-1"]);
});

test("a run that ends on a model error is flagged until the next run starts", (t) => {
  let sdkListener;
  const inner = makePromptInner(() => Promise.resolve());
  inner.subscribe = (listener) => {
    sdkListener = listener;
    return () => {};
  };
  const wrapper = new AgentSessionWrapper(inner);
  t.after(() => wrapper.destroy());
  wrapper.start();

  sdkListener({ type: "agent_start" });
  sdkListener({ type: "agent_end", messages: [{ role: "assistant", stopReason: "error" }] });
  assert.equal(wrapper.didLastRunError(), true);

  sdkListener({ type: "agent_start" });
  assert.equal(wrapper.didLastRunError(), false);
  sdkListener({ type: "agent_end", messages: [{ role: "assistant", stopReason: "stop" }] });
  assert.equal(wrapper.didLastRunError(), false);
});

test("a run paused on background work reaches the browser as a non-terminal agent_end", (t) => {
  let sdkListener;
  const completed = [];
  const events = [];
  const inner = makePromptInner(() => Promise.resolve());
  inner.subscribe = (listener) => {
    sdkListener = listener;
    return () => {};
  };

  const wrapper = new AgentSessionWrapper(inner, {
    onAgentRunComplete: (sessionId) => completed.push(sessionId),
  });
  t.after(() => wrapper.destroy());
  wrapper.start();
  wrapper.onEvent((event) => events.push(event));

  inner.isStreaming = true;
  sdkListener({ type: "agent_start" });
  // The model loop stops while a background job can still wake the run: nothing streams.
  inner.isStreaming = false;
  sdkListener({ type: "agent_pause", messages: [], yielded: true, awaiting: true });
  assert.deepEqual(completed, []);
  assert.deepEqual(events.filter((event) => event.type === "agent_end" || event.type === "agent_pause"), [
    { type: "agent_end", messages: [], isTerminal: false, yielded: true, awaitingAsyncWork: true },
  ]);

  inner.isStreaming = true;
  sdkListener({ type: "agent_start" });
  inner.isStreaming = false;
  sdkListener({ type: "agent_end", messages: [] });
  assert.deepEqual(completed, ["session-1"]);
  assert.deepEqual(events.filter((event) => event.type === "agent_end").at(-1), {
    type: "agent_end",
    messages: [],
    isTerminal: true,
    yielded: true,
  });
});

test("new event listeners receive the latest active tool update", (t) => {
  let sdkListener;
  const inner = makePromptInner(() => Promise.resolve());
  inner.subscribe = (listener) => {
    sdkListener = listener;
    return () => {};
  };

  const wrapper = new AgentSessionWrapper(inner);
  t.after(() => wrapper.destroy());
  wrapper.start();
  const events = [];
  const stopListening = wrapper.onEvent((event) => events.push(event));

  sdkListener({ type: "tool_execution_start", toolCallId: "tool-1", toolName: "bash" });
  sdkListener({ type: "tool_execution_update", toolCallId: "tool-1", toolName: "bash", partialResult: { content: [{ type: "text", text: "one" }] } });
  const latest = { type: "tool_execution_update", toolCallId: "tool-1", toolName: "bash", partialResult: { content: [{ type: "text", text: "one\ntwo" }] } };
  sdkListener(latest);

  const replayed = [];
  const unsubscribe = wrapper.onEvent((event) => replayed.push(event));
  const startedAt = events[0].executionStartedAt;
  assert.equal(typeof startedAt, "number");
  assert.deepEqual(replayed, [{ ...latest, executionStartedAt: startedAt }]);

  unsubscribe();
  stopListening();
  sdkListener({ type: "tool_execution_end", toolCallId: "tool-1", toolName: "bash" });
  const afterEnd = [];
  wrapper.onEvent((event) => afterEnd.push(event));
  assert.deepEqual(afterEnd, []);
});

test("only a mounted command replaces bash on a running call and its replay", (t) => {
  let sdkListener;
  const inner = makePromptInner(() => Promise.resolve());
  inner.getToolCommandEntries = () => [{ name: "lsp", summary: "Language server commands" }];
  inner.subscribe = (listener) => {
    sdkListener = listener;
    return () => {};
  };
  const wrapper = new AgentSessionWrapper(inner);
  t.after(() => wrapper.destroy());
  wrapper.start();
  const events = [];
  wrapper.onEvent((event) => events.push(event));
  for (const [id, args] of [
    ["mounted", { command: "  lsp diagnostics" }],
    ["shell", { command: "echo lsp" }],
    ["unmounted", { command: "git status" }],
    ["pty", { command: "lsp diagnostics", pty: true }],
  ]) {
    sdkListener({ type: "tool_execution_start", toolCallId: id, toolName: "bash", args });
  }
  assert.deepEqual(events.map((event) => event.pendingShellToolName), ["lsp", undefined, undefined, undefined]);

  sdkListener({ type: "tool_execution_update", toolCallId: "mounted", toolName: "bash" });
  const replayed = [];
  wrapper.onEvent((event) => replayed.push(event))();
  assert.equal(replayed.find((event) => event.toolCallId === "mounted")?.pendingShellToolName, "lsp");
});

test("each message_end the browser shows carries its place in a count the connected frame reports", (t) => {
  let sdkListener;
  const inner = makePromptInner(() => Promise.resolve());
  inner.subscribe = (listener) => {
    sdkListener = listener;
    return () => {};
  };
  const wrapper = new AgentSessionWrapper(inner);
  t.after(() => wrapper.destroy());
  wrapper.start();
  const events = [];
  wrapper.onEvent((event) => events.push(event));

  assert.equal(wrapper.messageEndSeq(), 0);
  sdkListener({ type: "message_end", message: { role: "user", content: "hi" } });
  sdkListener({ type: "message_end", message: { role: "system", content: "prompt" } });
  sdkListener({ type: "message_end", message: { role: "toolResult", toolCallId: "t" } });

  assert.deepEqual(
    events.filter((event) => event.type === "message_end").map((event) => [event.message.role, event.messageEndSeq]),
    [["user", 1], ["system", undefined], ["toolResult", 2]],
    "a transcript system message never reaches the browser, so it takes no place in the count",
  );
  assert.equal(wrapper.messageEndSeq(), 2);
});

test("the todo list is streamed when it changes and replayed to new listeners and get_state", async (t) => {
  let sdkListener;
  let phases = [];
  const inner = makePromptInner(() => Promise.resolve());
  inner.getTodoPhases = () => phases;
  inner.subscribe = (listener) => {
    sdkListener = listener;
    return () => {};
  };
  const wrapper = new AgentSessionWrapper(inner);
  t.after(() => wrapper.destroy());
  wrapper.start();
  const events = [];
  wrapper.onEvent((event) => events.push(event));
  assert.deepEqual(events, [{ type: "todo_phases", phases: [] }]);

  sdkListener({ type: "message_end", message: { role: "user" } });
  assert.equal(events.filter((event) => event.type === "todo_phases").length, 1, "an unchanged list is not re-sent");

  phases = [{ name: "Build", tasks: [{ content: "write it", status: "in_progress" }] }];
  sdkListener({ type: "tool_execution_end", toolCallId: "todo-1", toolName: "todo" });
  assert.deepEqual(events.at(-1), { type: "todo_phases", phases });

  const replayed = [];
  wrapper.onEvent((event) => replayed.push(event))();
  assert.deepEqual(replayed, [{ type: "todo_phases", phases }]);
  assert.deepEqual((await wrapper.send({ type: "get_state" })).todoPhases, phases);
});

function startToolEventWrapper(t) {
  let sdkListener;
  const inner = makePromptInner(() => Promise.resolve());
  inner.subscribe = (listener) => {
    sdkListener = listener;
    return () => {};
  };
  const wrapper = new AgentSessionWrapper(inner);
  t.after(() => wrapper.destroy());
  wrapper.start();
  const replay = () => {
    const replayed = [];
    wrapper.onEvent((event) => replayed.push(event))();
    return replayed;
  };
  return { emit: (event) => sdkListener(event), replay };
}

test("does not replay the nested calls of a running codemode script", (t) => {
  const { emit, replay } = startToolEventWrapper(t);
  const parentStart = { type: "tool_execution_start", toolCallId: "call-1", toolName: "codemode", args: { code: "" } };
  emit(parentStart);
  const startedAt = replay()[0].executionStartedAt;
  emit({ type: "tool_execution_start", toolCallId: "call-1/1", toolName: "read", args: {}, parentToolCallId: "call-1" });
  emit({ type: "tool_execution_update", toolCallId: "call-1/1", toolName: "read", args: {}, partialResult: {}, parentToolCallId: "call-1" });
  const snapshot = {
    type: "tool_execution_update",
    toolCallId: "call-1",
    toolName: "codemode",
    partialResult: { content: [], details: { calls: [{ id: "call-1/?", name: "read", status: "running" }] } },
  };
  emit(snapshot);
  emit({ type: "tool_execution_start", toolCallId: "call-1/2", toolName: "read", args: {}, parentToolCallId: "call-1" });

  assert.deepEqual(replay(), [{ ...snapshot, executionStartedAt: startedAt }]);
});

test("a tool call's end also forgets calls recorded under its id", (t) => {
  const { emit, replay } = startToolEventWrapper(t);
  const other = { type: "tool_execution_start", toolCallId: "call-2", toolName: "bash", args: {} };
  emit({ type: "tool_execution_start", toolCallId: "call-1", toolName: "codemode", args: {} });
  // A nested call that reached the wrapper without its parent id.
  emit({ type: "tool_execution_start", toolCallId: "call-1/1", toolName: "read", args: {} });
  emit({ type: "tool_execution_start", toolCallId: "call-1/1/1", toolName: "read", args: {} });
  emit(other);
  const [activeTool] = replay().filter((event) => event.toolCallId === other.toolCallId);
  emit({ type: "tool_execution_end", toolCallId: "call-1", toolName: "codemode", isError: false });

  assert.deepEqual(replay(), [activeTool]);
});

test("tolerates a nested end after its parent ended", (t) => {
  const { emit, replay } = startToolEventWrapper(t);
  const other = { type: "tool_execution_start", toolCallId: "call-2", toolName: "bash", args: {} };
  emit({ type: "tool_execution_start", toolCallId: "call-1", toolName: "codemode", args: {} });
  emit(other);
  const [activeTool] = replay().filter((event) => event.toolCallId === other.toolCallId);
  emit({ type: "tool_execution_end", toolCallId: "call-1", toolName: "codemode", isError: false });
  emit({ type: "tool_execution_end", toolCallId: "call-1/1", toolName: "read", isError: true, parentToolCallId: "call-1" });

  assert.deepEqual(replay(), [activeTool]);
});

test("replays no tool call once the run has ended", (t) => {
  const { emit, replay } = startToolEventWrapper(t);
  emit({ type: "tool_execution_start", toolCallId: "call-1", toolName: "bash", args: {} });
  emit({ type: "tool_execution_update", toolCallId: "call-1", toolName: "bash", partialResult: {} });
  emit({ type: "agent_end", messages: [] });

  assert.deepEqual(replay(), []);
});

test("suppressed sessions do not emit completion notifications", (t) => {
  let sdkListener;
  const completed = [];
  const inner = makePromptInner(() => Promise.resolve());
  inner.subscribe = (listener) => {
    sdkListener = listener;
    return () => {};
  };

  const wrapper = new AgentSessionWrapper(inner, {
    onAgentRunComplete: (sessionId) => completed.push(sessionId),
    suppressCompletionNotifications: true,
  });
  t.after(() => wrapper.destroy());
  wrapper.start();

  inner.isStreaming = true;
  sdkListener({ type: "agent_start" });
  inner.isStreaming = false;
  sdkListener({ type: "agent_end", messages: [] });
  assert.deepEqual(completed, []);
});

test("prompt commands reject when SDK preflight fails", async (t) => {
  const inner = makePromptInner(() => Promise.reject(new Error("Authentication failed")));
  const wrapper = new AgentSessionWrapper(inner);
  t.after(() => wrapper.destroy());
  const events = [];
  wrapper.onEvent((event) => events.push(event));

  await assert.rejects(
    wrapper.send({ type: "prompt", message: "hello" }),
    /Authentication failed/,
  );

  assert.equal(wrapper.isRunning(), false);
  assert.deepEqual(events, []);
});

test("accepted prompt failures still finish through the event stream", async (t) => {
  let failPrompt;
  const inner = makePromptInner((_message, options) => {
    options.preflightResult("started");
    return new Promise((_resolve, reject) => {
      failPrompt = () => reject(new Error("post-accept failure"));
    });
  });
  const wrapper = new AgentSessionWrapper(inner);
  t.after(() => wrapper.destroy());
  const events = [];
  wrapper.onEvent((event) => events.push(event));

  await wrapper.send({ type: "prompt", message: "hello" });
  failPrompt();
  await nextTurn();

  assert.deepEqual(events.map((event) => event.type), ["prompt_error", "prompt_done"]);
});

test("queued prompt commands forward their streaming behavior and acknowledge acceptance", async (t) => {
  let receivedOptions;
  const inner = makePromptInner((_message, options) => {
    receivedOptions = options;
    options.preflightResult("queued");
    return Promise.resolve();
  });
  const wrapper = new AgentSessionWrapper(inner);
  t.after(() => wrapper.destroy());
  const events = [];
  wrapper.onEvent((event) => events.push(event));

  await wrapper.send({
    type: "prompt",
    message: "next",
    streamingBehavior: "followUp",
  });
  await nextTurn();

  assert.equal(receivedOptions.streamingBehavior, "followUp");
  assert.equal(receivedOptions.source, "rpc");
  assert.equal(wrapper.isRunning(), false);
  assert.deepEqual(events, []);
});

test("an exact system prompt is reported by get_state without touching the SDK prompt state", async (t) => {
  // Since Pi 0.86 the SDK prompt state is a getter replayed from the transcript.
  // The exact prompt reaches the model through before_agent_start instead, so
  // the wrapper must never assign it, even around prompt preflight.
  const inner = makePromptInner((_message, options) => {
    options.preflightResult("started");
    return Promise.resolve();
  });
  Object.defineProperty(inner.agent.state, "systemPrompt", {
    get: () => "Pi structured sections",
    enumerable: true,
  });
  const wrapper = new AgentSessionWrapper(inner, {
    exactSystemPrompt: () => "context prompt",
  });
  t.after(() => wrapper.destroy());

  await wrapper.send({ type: "prompt", message: "hello" });
  await nextTurn();

  const state = await wrapper.send({ type: "get_state" });
  assert.equal(state.systemPrompt, "context prompt");
  assert.equal(inner.agent.state.systemPrompt, "Pi structured sections");
  assert.equal(inner.agent.prepareNextTurnWithContext, undefined);
});

test("prompt admission waits for the preceding preflight and keeps overlapping runs counted", async (t) => {
  let callCount = 0;
  let acceptFirst;
  let finishFirst;
  const inner = makePromptInner((_message, options) => {
    callCount += 1;
    if (callCount === 1) {
      return new Promise((resolve) => {
        acceptFirst = () => {
          inner.isStreaming = true;
          options.preflightResult("started");
        };
        finishFirst = () => {
          inner.isStreaming = false;
          resolve();
        };
      });
    }

    assert.equal(inner.isStreaming, true);
    options.preflightResult("started");
    return Promise.resolve();
  });
  const wrapper = new AgentSessionWrapper(inner);
  t.after(() => wrapper.destroy());

  const first = wrapper.send({ type: "prompt", message: "first" });
  await nextTurn();
  const queued = wrapper.send({
    type: "prompt",
    message: "queued",
    streamingBehavior: "followUp",
  });
  await nextTurn();

  assert.equal(callCount, 1);
  acceptFirst();
  await Promise.all([first, queued]);
  await nextTurn();

  assert.equal(callCount, 2);
  assert.equal((await wrapper.send({ type: "get_state" })).isPromptRunning, true);

  finishFirst();
  await nextTurn();

  assert.equal((await wrapper.send({ type: "get_state" })).isPromptRunning, false);
});

test("prompt admission continues after the preceding preflight rejects", async (t) => {
  let callCount = 0;
  let rejectFirst;
  const inner = makePromptInner((_message, options) => {
    callCount += 1;
    if (callCount === 1) {
      return new Promise((_resolve, reject) => {
        rejectFirst = () => reject(new Error("first rejected"));
      });
    }
    options.preflightResult("started");
    return Promise.resolve();
  });
  const wrapper = new AgentSessionWrapper(inner);
  t.after(() => wrapper.destroy());

  const firstRejected = assert.rejects(
    wrapper.send({ type: "prompt", message: "first" }),
    /first rejected/,
  );
  await nextTurn();
  const second = wrapper.send({ type: "prompt", message: "second" });
  await nextTurn();
  assert.equal(callCount, 1);

  rejectFirst();
  await Promise.all([firstRejected, second]);

  assert.equal(callCount, 2);
  assert.equal(wrapper.isRunning(), false);
});

test("a failing event listener cannot reject prompt completion", async (t) => {
  const originalConsoleError = console.error;
  t.after(() => {
    console.error = originalConsoleError;
  });
  console.error = () => {};

  const inner = makePromptInner((_message, options) => {
    options.preflightResult("started");
    return Promise.resolve();
  });
  const wrapper = new AgentSessionWrapper(inner);
  t.after(() => wrapper.destroy());
  const delivered = [];
  wrapper.onEvent(() => {
    throw new Error("listener failed");
  });
  wrapper.onEvent((event) => delivered.push(event.type));

  await wrapper.send({ type: "prompt", message: "hello" });
  await nextTurn();

  assert.deepEqual(delivered, ["prompt_done"]);
  assert.equal(wrapper.isRunning(), false);
});

// The wrapper builds an RpcSubagentRegistry, which subscribes to the session's
// event bus; these shutdown tests only care about teardown ordering, so hand it
// a bus that records nothing.
function makeEventBus() {
  return { on: () => () => {} };
}

test("session shutdown notifies extensions before disposing the SDK session", async () => {
  const calls = [];
  const inner = {
    isBashRunning: false,
    extensionRunner: {
      async emit(event) {
        calls.push(["emit", event]);
      },
    },
    dispose() {
      calls.push(["dispose"]);
    },
  };
  const wrapper = new AgentSessionWrapper(inner, makeEventBus());
  wrapper.onDestroy(() => calls.push(["destroy"]));

  await Promise.all([wrapper.shutdown(), wrapper.shutdown()]);

  assert.deepEqual(calls, [
    ["emit", { type: "session_shutdown", reason: "quit" }],
    ["dispose"],
    ["destroy"],
  ]);
  assert.equal(wrapper.isAlive(), false);
});

test("session shutdown still disposes the SDK session when an extension fails", async () => {
  const calls = [];
  const inner = {
    isBashRunning: false,
    extensionRunner: {
      async emit() {
        calls.push("emit");
        throw new Error("shutdown hook failed");
      },
    },
    dispose() {
      calls.push("dispose");
    },
  };
  const wrapper = new AgentSessionWrapper(inner, makeEventBus());
  wrapper.onDestroy(() => calls.push("destroy"));

  await assert.rejects(wrapper.shutdown(), /shutdown hook failed/);

  assert.deepEqual(calls, ["emit", "dispose", "destroy"]);
  assert.equal(wrapper.isAlive(), false);
});

test("destroy notifies event listeners so attached SSE streams can close", () => {
  const inner = {
    isBashRunning: false,
    extensionRunner: {},
    dispose() {},
  };
  const wrapper = new AgentSessionWrapper(inner);
  const events = [];
  wrapper.onEvent((event) => events.push(event.type));
  wrapper.destroy();
  assert.deepEqual(events, ["session_shutdown"]);
});

test("a listener that unsubscribes while handling an event does not hide it from the next one", () => {
  const inner = {
    isBashRunning: false,
    extensionRunner: {},
    dispose() {},
  };
  const wrapper = new AgentSessionWrapper(inner);
  const received = [];
  const stopFirst = wrapper.onEvent((event) => {
    received.push(["first", event.type]);
    stopFirst();
  });
  wrapper.onEvent((event) => received.push(["second", event.type]));
  wrapper.onEvent((event) => received.push(["third", event.type]));

  wrapper.destroy();

  assert.deepEqual(received, [
    ["first", "session_shutdown"],
    ["second", "session_shutdown"],
    ["third", "session_shutdown"],
  ]);
});

test("direct destruction disposes the SDK session before unregistering the wrapper", () => {
  const calls = [];
  const inner = {
    isBashRunning: false,
    extensionRunner: {},
    dispose() {
      calls.push("dispose");
    },
  };
  const wrapper = new AgentSessionWrapper(inner, makeEventBus());
  wrapper.onDestroy(() => calls.push("destroy"));

  wrapper.destroy();
  wrapper.destroy();

  assert.deepEqual(calls, ["dispose", "destroy"]);
  assert.equal(wrapper.isAlive(), false);
});

test("direct destruction emits session_shutdown before dispose when extensions are present", async () => {
  const calls = [];
  const inner = {
    isBashRunning: false,
    extensionRunner: {
      async emit(event) {
        calls.push(["emit", event]);
      },
    },
    dispose() {
      calls.push(["dispose"]);
    },
  };
  const wrapper = new AgentSessionWrapper(inner);
  wrapper.onDestroy(() => calls.push(["destroy"]));

  wrapper.destroy();
  wrapper.destroy();

  await new Promise((resolve) => setImmediate(resolve));

  assert.deepEqual(calls, [
    ["emit", { type: "session_shutdown", reason: "quit" }],
    ["dispose"],
    ["destroy"],
  ]);
  assert.equal(wrapper.isAlive(), false);
});

test("direct destruction still disposes when session_shutdown throws synchronously", async (t) => {
  t.mock.method(console, "error", () => {});
  const calls = [];
  const inner = {
    isBashRunning: false,
    extensionRunner: {
      emit() {
        throw new Error("shutdown hook failed");
      },
    },
    dispose() {
      calls.push("dispose");
    },
  };
  const wrapper = new AgentSessionWrapper(inner);

  wrapper.destroy();
  await nextTurn();

  assert.deepEqual(calls, ["dispose"]);
  assert.equal(wrapper.isAlive(), false);
});

test("idle timer preserves extension-owned session work until it becomes inactive", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const calls = [];
  let active = true;
  const inner = makePromptInner(() => Promise.resolve());
  inner.subscribe = () => () => {};
  inner.extensionRunner = {
    async emit(event) {
      calls.push(["emit", event]);
    },
  };
  inner.dispose = () => calls.push(["dispose"]);
  const release = registerSessionLivenessProvider({
    name: "test-extension",
    sessionId: "session-1",
    isActive: () => active,
  });
  const wrapper = new AgentSessionWrapper(inner);
  t.after(release);
  t.after(() => wrapper.destroy());
  wrapper.start();

  t.mock.timers.tick(10 * 60 * 1000);
  await nextTurn();
  assert.equal(wrapper.isAlive(), true);
  assert.deepEqual(calls, []);

  active = false;
  t.mock.timers.tick(10 * 60 * 1000);
  await nextTurn();
  assert.equal(wrapper.isAlive(), false);
  assert.deepEqual(calls, [
    ["emit", { type: "session_shutdown", reason: "quit" }],
    ["dispose"],
  ]);
});

test("idle timer preserves active work but reaps a run stuck after Stop", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const calls = [];
  let resolveAbort;
  const inner = makePromptInner(() => Promise.resolve());
  inner.isStreaming = true;
  inner.subscribe = () => () => {};
  inner.abort = () => {
    calls.push(["abort"]);
    return new Promise((resolve) => { resolveAbort = resolve; });
  };
  inner.extensionRunner = {
    async emit(event) {
      calls.push(["emit", event]);
    },
  };
  inner.dispose = () => calls.push(["dispose"]);
  const release = registerSessionLivenessProvider({
    name: "test-extension",
    sessionId: "session-1",
    isActive: () => true,
  });
  const wrapper = new AgentSessionWrapper(inner);
  t.after(release);
  t.after(() => wrapper.destroy());
  wrapper.start();

  t.mock.timers.tick(10 * 60 * 1000);
  await nextTurn();
  assert.equal(wrapper.isAlive(), true);
  assert.deepEqual(calls, []);

  const stopping = wrapper.send({ type: "abort" });
  await nextTurn();
  await wrapper.send({ type: "get_state" });
  t.mock.timers.tick(10 * 60 * 1000);
  await nextTurn();

  assert.equal(wrapper.isAlive(), false);
  assert.deepEqual(calls, [
    ["abort"],
    ["emit", { type: "session_shutdown", reason: "quit" }],
    ["dispose"],
  ]);

  inner.isStreaming = false;
  resolveAbort();
  await stopping;
});

test("direct bash commands run through the SDK with the requested context exclusion", async (t) => {
  let received;
  const inner = {
    isBashRunning: false,
    isStreaming: false,
    isCompacting: false,
    extensionRunner: {},
    settingsManager: {},
    sessionManager: {
      getCwd: () => process.cwd(),
      getSessionFile: () => undefined,
    },
    agent: { state: {} },
    getContextUsage: () => null,
    getSteeringMessages: () => [],
    getFollowUpMessages: () => [],
    executeBash: async (command, _onChunk, options) => {
      received = { command, options };
      return { output: "", exitCode: 0 };
    },
    dispose() {},
  };
  const wrapper = new AgentSessionWrapper(inner);
  t.after(() => wrapper.destroy());

  await wrapper.send({
    type: "bash",
    command: "echo ready",
    excludeFromContext: true,
  });

  assert.equal(received.command, "echo ready");
  assert.equal(received.options.excludeFromContext, true);
});
