import assert from "node:assert/strict";
import test from "node:test";
import { IrcBus } from "@oh-my-pi/pi-coding-agent/irc/bus";
import { AgentRegistry, MAIN_AGENT_ID } from "@oh-my-pi/pi-coding-agent/registry/agent-registry";
import { createJiti } from "jiti";

const { RootRoutingIrcBus, rootAgentId } = await createJiti(import.meta.url).import("./root-irc-bus.ts");

/** A live session that records what reaches it. */
function fakeSession() {
  const session = {
    delivered: [],
    relayed: [],
    async deliverIrcMessage(message) {
      session.delivered.push(message);
      return "injected";
    },
    emitIrcRelayObservation(record) {
      session.relayed.push(record);
    },
  };
  return session;
}

/** Two root chats, `older` and `newer`, on one registry behind a routing bus; `newer` registered last. */
function twoRoots() {
  const registry = new AgentRegistry();
  const bus = new RootRoutingIrcBus(new IrcBus(registry, { manages: () => false }), registry);
  const add = (id, kind, extra = {}) => {
    const session = fakeSession();
    registry.register({ id, displayName: id, kind, session, ...extra });
    return session;
  };
  const older = add(rootAgentId("older"), "main");
  const newer = add(rootAgentId("newer"), "main");
  return { registry, bus, add, older, newer };
}

test("a subagent's message to the main agent reaches its own root, not the newest one", async () => {
  const { registry, bus, add, older, newer } = twoRoots();
  add("Child", "sub", { parentId: rootAgentId("older") });
  add("Grandchild", "sub", { parentId: "Child" });
  // A subagent restored from a transcript saved before roots had their own ids.
  add("Legacy", "sub", { parentId: MAIN_AGENT_ID });
  registry.setHistory("Legacy", { rootSessionId: "older" });

  for (const from of ["Child", "Grandchild", "Legacy"]) {
    const receipt = await bus.send({ from, to: MAIN_AGENT_ID, body: `from ${from}` });
    assert.equal(receipt.outcome, "injected");
  }

  assert.deepEqual(older.delivered.map((message) => [message.from, message.to]), [
    ["Child", rootAgentId("older")],
    ["Grandchild", rootAgentId("older")],
    ["Legacy", rootAgentId("older")],
  ]);
  assert.deepEqual(newer.delivered, []);
});

test("traffic between two subagents shows on their root only, and traffic with a root shows nowhere", async () => {
  const { bus, add, older, newer } = twoRoots();
  add("Alpha", "sub", { parentId: rootAgentId("older") });
  add("Beta", "sub", { parentId: rootAgentId("older") });

  await bus.send({ from: "Alpha", to: "Beta", body: "peer note" });
  await bus.send({ from: "Alpha", to: MAIN_AGENT_ID, body: "to my root" });
  await bus.send({ from: rootAgentId("older"), to: "Beta", body: "from my root" });

  assert.deepEqual(older.relayed.map((record) => record.details), [{ from: "Alpha", to: "Beta", body: "peer note" }]);
  assert.equal(older.relayed[0].customType, "irc:relay");
  assert.deepEqual(newer.relayed, []);
});

test("a message to the main agent from an agent outside every chat fails instead of reaching a root", async () => {
  const { bus, older, newer } = twoRoots();

  const receipt = await bus.send({ from: "Stranger", to: MAIN_AGENT_ID, body: "hello?" });

  assert.equal(receipt.outcome, "failed");
  assert.deepEqual([...older.delivered, ...newer.delivered], []);
});
