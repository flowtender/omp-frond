import assert from "node:assert/strict";
import os from "node:os";
import test from "node:test";
import { Settings } from "@oh-my-pi/pi-coding-agent";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { interopDefault: true, moduleCache: false });
const { AgentSessionWrapper } = await jiti.import("./rpc-manager.ts");
const { GOAL_CONTINUATION_DELAY_MS } = await jiti.import("./goal-mode.ts");

const tick = () => new Promise((resolve) => setImmediate(resolve));
const afterContinuationDelay = () => new Promise((resolve) => setTimeout(resolve, GOAL_CONTINUATION_DELAY_MS + 150));

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

function makeGoal(overrides = {}) {
  return {
    id: "goal-1",
    objective: "ship the release",
    status: "active",
    tokensUsed: 1200,
    timeUsedSeconds: 90,
    createdAt: 1,
    updatedAt: 2,
    ...overrides,
  };
}

/**
 * An SDK session double that goal mode can run on: the goal runtime call shapes
 * of the real session, with `promptCustomMessage` held open until `finishTurn`.
 */
function makeInner({ entries = [], state, tools = ["read", "bash"] } = {}) {
  let goalState = state;
  let activeTools = tools;
  const listeners = new Set();
  const turn = { gate: deferred() };
  const calls = { customMessages: [], prompts: [], tools: [] };
  const inner = {
    calls,
    sessionId: "goal-session",
    sessionFile: undefined,
    isStreaming: false,
    isCompacting: false,
    isBashRunning: false,
    autoCompactionEnabled: true,
    autoRetryEnabled: true,
    model: undefined,
    agent: { state: {} },
    getAllToolNames: () => ["read", "bash", "edit"],
    extensionRunner: undefined,
    customCommands: [],
    mcpPromptCommands: [],
    skills: [],
    skillsSettings: { enableSkillCommands: false },
    promptTemplates: [],
    setSlashCommands() {},
    sessionManager: {
      getCwd: () => os.tmpdir(),
      getEntries: () => entries,
      appendModeChange() {},
      appendCustomEntry() {},
    },
    settings: Settings.isolated({ "goal.enabled": true, "goal.continuationModes": ["interactive"] }),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getContextUsage: () => null,
    getSteeringMessages: () => [],
    getFollowUpMessages: () => [],
    getActiveToolNames: () => activeTools,
    getEnabledToolNames: () => activeTools,
    getAllTools: () => [],
    setActiveToolsByName: async (names) => { activeTools = names; calls.tools.push(names); },
    pendingMessageCount: 0,
    dispose: () => {},
    abort: async () => {},
    prompt: async (text, options) => {
      calls.prompts.push(text);
      options?.preflightResult?.();
    },
    promptCustomMessage: async (message) => {
      calls.customMessages.push(message);
      await turn.gate.promise;
    },
    getPlanModeState: () => undefined,
    getGoalModeState: () => goalState,
    setGoalModeState: (next) => { goalState = next; },
    sendGoalModeContext: async () => {},
    goalRuntime: {
      createGoal: async ({ objective }) => {
        goalState = { enabled: true, mode: "active", goal: makeGoal({ objective }) };
        return goalState;
      },
      onThreadResumed: async () => {
        if (goalState?.goal?.status === "active") {
          goalState = { enabled: false, mode: "active", goal: { ...goalState.goal, status: "paused" } };
        }
        return goalState;
      },
      buildContinuationPrompt: () => "Keep working on the goal.",
      clearAccounting: () => {},
    },
  };
  return {
    inner,
    emit: (event) => { for (const listener of [...listeners]) listener(event); },
    finishTurn: () => turn.gate.resolve(),
  };
}

/** A wrapper whose browser-facing events are collected, started like a live session. */
function attach(options) {
  const fake = makeInner(options);
  const wrapper = new AgentSessionWrapper(fake.inner);
  const events = [];
  wrapper.onEvent((event) => events.push(event));
  wrapper.start();
  return { ...fake, wrapper, events };
}

/** One operator-visible run that used a tool, ending the way a real turn does. */
function endRunWithToolCall(fake) {
  fake.emit({ type: "agent_start" });
  fake.emit({ type: "tool_execution_start", toolName: "read" });
  fake.emit({ type: "agent_end", messages: [] });
}

test("/goal starts goal mode for the whole session and tells the browser its status", async () => {
  const fake = attach();
  try {
    const result = await fake.wrapper.send({ type: "goal", args: "ship the release" });

    assert.equal(result.message, "Goal mode enabled.");
    assert.equal(result.prompt, "ship the release");
    assert.equal(result.status.objective, "ship the release");
    assert.equal(result.error, undefined);
    assert.deepEqual(fake.inner.calls.tools.at(-1), ["read", "bash", "goal"]);
    const announced = fake.events.filter((event) => event.type === "goal_status");
    assert.equal(announced.at(-1)?.status?.objective, "ship the release");
  } finally {
    fake.wrapper.destroy();
  }
});

test("the session state carries the goal so a reloaded tab sees it", async () => {
  const fake = attach();
  try {
    assert.equal((await fake.wrapper.send({ type: "get_state" })).goal, null);
    const { status } = await fake.wrapper.send({ type: "goal", args: "ship the release" });
    assert.deepEqual((await fake.wrapper.send({ type: "get_state" })).goal, status);
  } finally {
    fake.wrapper.destroy();
  }
});

test("the command palette offers /goal and the browser-native /fork", async () => {
  const fake = attach();
  try {
    const { commands } = await fake.wrapper.send({ type: "get_commands" });
    const goal = commands.find((command) => command.name === "goal");
    assert.equal(goal?.source, "builtin");
    assert.equal(commands.find((command) => command.name === "fork")?.source, "builtin");
  } finally {
    fake.wrapper.destroy();
  }
});

test("a goal saved by an earlier run is restored at attach, without any tab or command", async () => {
  const goal = makeGoal();
  const fake = attach({ entries: [{ type: "mode_change", mode: "goal", data: { goal } }] });
  try {
    await tick();
    await tick();

    // omp pauses a goal whose process went away, so nothing continues unasked.
    assert.equal(fake.inner.getGoalModeState().goal.status, "paused");
    assert.equal(fake.events.filter((event) => event.type === "goal_status").at(-1)?.status?.status, "paused");
    assert.ok(fake.inner.calls.tools.at(-1).includes("goal"), "the goal tool is re-added so the agent can resume it");
  } finally {
    fake.wrapper.destroy();
  }
});

test("a finished goal turn is followed by a hidden continuation that reads as a running turn", async () => {
  const fake = attach();
  try {
    await fake.wrapper.send({ type: "goal", args: "ship the release" });
    endRunWithToolCall(fake);
    assert.equal(fake.inner.calls.customMessages.length, 0, "the operator gets a grace period first");

    await afterContinuationDelay();

    assert.deepEqual(fake.inner.calls.customMessages, [{
      customType: "goal-continuation",
      content: "Keep working on the goal.",
      display: false,
      attribution: "user",
    }]);
    assert.equal(fake.wrapper.isRunning(), true);
    assert.equal(fake.events.some((event) => event.type === "prompt_done"), false);

    fake.finishTurn();
    await tick();
    await tick();

    assert.equal(fake.events.filter((event) => event.type === "prompt_done").length, 1);
    assert.equal(fake.wrapper.isRunning(), false);
  } finally {
    fake.finishTurn();
    fake.wrapper.destroy();
  }
});

test("a failed continuation reaches the browser as a prompt error and the session stops reading as busy", async () => {
  const fake = attach();
  fake.inner.promptCustomMessage = async () => { throw new Error("model unavailable"); };
  try {
    await fake.wrapper.send({ type: "goal", args: "ship the release" });
    endRunWithToolCall(fake);
    await afterContinuationDelay();

    assert.deepEqual(
      fake.events.filter((event) => event.type === "prompt_error").map((event) => event.errorMessage),
      ["model unavailable"],
    );
    assert.equal(fake.wrapper.isRunning(), false);
  } finally {
    fake.wrapper.destroy();
  }
});

test("a prompt from the operator replaces the pending continuation", async () => {
  const fake = attach();
  try {
    await fake.wrapper.send({ type: "goal", args: "ship the release" });
    endRunWithToolCall(fake);

    await fake.wrapper.send({ type: "prompt", message: "actually, check the docs first" });
    await afterContinuationDelay();

    assert.deepEqual(fake.inner.calls.prompts, ["actually, check the docs first"]);
    assert.equal(fake.inner.calls.customMessages.length, 0);
  } finally {
    fake.wrapper.destroy();
  }
});

test("Stop cancels the pending continuation", async () => {
  const fake = attach();
  try {
    await fake.wrapper.send({ type: "goal", args: "ship the release" });
    endRunWithToolCall(fake);

    await fake.wrapper.send({ type: "abort" });
    await afterContinuationDelay();

    assert.equal(fake.inner.calls.customMessages.length, 0);
  } finally {
    fake.wrapper.destroy();
  }
});

test("closing the session ends the continuation loop", async () => {
  const fake = attach();
  await fake.wrapper.send({ type: "goal", args: "ship the release" });
  endRunWithToolCall(fake);

  fake.wrapper.destroy();
  await afterContinuationDelay();

  assert.equal(fake.inner.calls.customMessages.length, 0);
});

test("a tool preset change keeps the goal tool while a goal is live, and only then", async () => {
  const fake = attach();
  try {
    await fake.wrapper.setActiveToolSelection(["read"]);
    assert.deepEqual(fake.inner.calls.tools.at(-1), ["read"]);

    await fake.wrapper.send({ type: "goal", args: "ship the release" });
    await fake.wrapper.setActiveToolSelection(["read", "edit"]);
    assert.deepEqual(fake.inner.calls.tools.at(-1), ["read", "edit", "goal"]);
  } finally {
    fake.wrapper.destroy();
  }
});
