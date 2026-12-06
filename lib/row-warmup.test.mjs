import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createJiti } from "jiti";

globalThis.document = { visibilityState: "visible", addEventListener() {} };

const jiti = createJiti(import.meta.url, { moduleCache: false });
const { createRowWarmup } = await jiti.import("./row-warmup.ts");
const { createRowHeightCache } = await jiti.import("./row-height-cache.ts");
const cache = createRowHeightCache();
const warmup = createRowWarmup(cache);

async function until(condition) {
  for (let waited = 0; !condition(); waited += 5) {
    if (waited > 2_000) throw new Error("timed out");
    await delay(5);
  }
}

test("rows without a measurement are warmed one at a time, newest first, and each row is tried once", async () => {
  cache.setRowHeight("measured", 40);
  warmup.setWarmCandidates(["oldest", "measured", "newest"]);
  await until(() => warmup.getWarmingRow() !== null);
  assert.equal(warmup.getWarmingRow(), "newest");

  warmup.finishWarmRow("oldest");
  assert.equal(warmup.getWarmingRow(), "newest", "only the row being warmed can finish the turn");

  warmup.finishWarmRow("newest");
  assert.equal(warmup.getWarmingRow(), null);
  await until(() => warmup.getWarmingRow() !== null);
  assert.equal(warmup.getWarmingRow(), "oldest");

  // The row never got a height, but it is not offered again.
  warmup.finishWarmRow("oldest");
  await delay(120);
  assert.equal(warmup.getWarmingRow(), null);
});
