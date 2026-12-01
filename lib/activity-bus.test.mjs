import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const { isActivityTopic, publishActivity, subscribeActivity } = await jiti.import("./activity-bus.ts");

function state() {
  const ids = { running: ["a"], awaiting: [] };
  const read = (topic) => topic === "running"
    ? { topic, runningSessionIds: ids.running }
    : { topic, awaitingInputSessionIds: ids.awaiting };
  return { ids, read };
}

test("a subscriber gets the current frame of each topic it asked for, and nothing for the others", (t) => {
  const { read } = state();
  const frames = [];
  t.after(subscribeActivity(new Set(["running"]), read, (frame) => frames.push(frame)));
  assert.deepEqual(frames, [{ topic: "running", runningSessionIds: ["a"] }]);
  publishActivity("awaiting");
  assert.equal(frames.length, 1);
});

test("a publish sends a frame only when that topic's state differs from what the subscriber last received", (t) => {
  const { ids, read } = state();
  const frames = [];
  t.after(subscribeActivity(new Set(["running", "awaiting"]), read, (frame) => frames.push(frame)));
  frames.length = 0;

  publishActivity("running");
  assert.deepEqual(frames, []);

  ids.awaiting = ["a"];
  publishActivity("awaiting");
  assert.deepEqual(frames, [{ topic: "awaiting", awaitingInputSessionIds: ["a"] }]);
});

test("subscribers hear a change independently and stop hearing after unsubscribing", () => {
  const { ids, read } = state();
  const first = [];
  const second = [];
  const stopFirst = subscribeActivity(new Set(["running"]), read, (frame) => first.push(frame));
  const stopSecond = subscribeActivity(new Set(["running"]), read, (frame) => second.push(frame));

  ids.running = ["a", "b"];
  publishActivity("running");
  assert.equal(first.length, 2);
  assert.equal(second.length, 2);

  stopFirst();
  ids.running = [];
  publishActivity("running");
  assert.equal(first.length, 2);
  assert.equal(second.length, 3);
  stopSecond();
});

test("a subscriber that throws does not stop the others from hearing", () => {
  const { ids, read } = state();
  const heard = [];
  let armed = false;
  const stopBroken = subscribeActivity(new Set(["running"]), read, () => {
    if (armed) throw new Error("closed stream");
  });
  const stopHealthy = subscribeActivity(new Set(["running"]), read, (frame) => heard.push(frame));
  armed = true;
  ids.running = ["b"];
  publishActivity("running");
  assert.equal(heard.length, 2);
  stopBroken();
  stopHealthy();
});

test("a publish with a delay sends one frame of the latest state per window, however often it is published", async () => {
  const { ids, read } = state();
  const frames = [];
  const stop = subscribeActivity(new Set(["running"]), read, (frame) => frames.push(frame));
  frames.length = 0;

  for (const id of ["b", "c", "d"]) {
    ids.running = [id];
    publishActivity("running", 20);
  }
  assert.deepEqual(frames, []);
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.deepEqual(frames, [{ topic: "running", runningSessionIds: ["d"] }]);

  ids.running = ["e"];
  publishActivity("running", 20);
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(frames.length, 2, "a new window opens after the first fired");
  stop();
});

test("only the known topic names are accepted", () => {
  assert.equal(isActivityTopic("running"), true);
  assert.equal(isActivityTopic("awaiting"), true);
  assert.equal(isActivityTopic("transcript"), false);
});
