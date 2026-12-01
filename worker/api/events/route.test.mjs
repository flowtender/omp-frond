import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const { GET } = await jiti.import("./route.ts");
const { publishActivity } = await jiti.import("../../../lib/activity-bus.ts");

const request = (topics, signal) => new Request(`http://127.0.0.1:30141/api/events${topics}`, {
  signal,
  headers: { host: "127.0.0.1:30141" },
});

async function readFrames(reader, count) {
  const decoder = new TextDecoder();
  const frames = [];
  let text = "";
  while (frames.length < count) {
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value);
    for (;;) {
      const end = text.indexOf("\n\n");
      if (end < 0) break;
      const block = text.slice(0, end);
      text = text.slice(end + 2);
      if (block.startsWith("data: ")) frames.push(JSON.parse(block.slice(6)));
    }
  }
  return frames;
}

test("a missing or unknown topic is refused", async () => {
  for (const query of ["", "?topics=", "?topics=transcript", "?topics=running,transcript"]) {
    const response = await GET(request(query));
    assert.equal(response.status, 400, query);
  }
});

test("the stream opens with one frame per requested topic and sends nothing for others", async (t) => {
  const controller = new AbortController();
  t.after(() => controller.abort());
  const response = await GET(request("?topics=running,awaiting", controller.signal));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Content-Type"), "text/event-stream");
  const frames = await readFrames(response.body.getReader(), 2);
  assert.deepEqual(frames.map((frame) => frame.topic).sort(), ["awaiting", "running"]);
  assert.ok(Array.isArray(frames.find((frame) => frame.topic === "running").runningSessionIds));
  assert.ok(Array.isArray(frames.find((frame) => frame.topic === "awaiting").awaitingInputSessionIds));
  publishActivity("running");
});
