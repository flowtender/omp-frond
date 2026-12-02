import assert from "node:assert/strict";
import test from "node:test";
import { boxTransform, dockSourceProps } from "./dock-flight.ts";
import { asyncResultSourceIds, undeliveredJobs } from "./task-tool-display.ts";

const notice = {
  role: "custom", customType: "async-result", display: true,
  details: { jobs: [
    { jobId: "build-job", type: "bash", status: "completed" },
    { jobId: "review-job", agentId: "reviewer", type: "task", status: "completed" },
  ] },
  content: `<system-notice>
2 background jobs have completed. Resume your work using the results below.

── Job build-job (make) ──
done
── Job review-job (Review) ──
<task-result id="reviewer" agent="explore" status="completed">
<output>
fine
</output>
</task-result>
</system-notice>`,
};

test("a box drawn at another box's size and place is that offset and scale from its own", () => {
  const row = { left: 900, top: 600, width: 288, height: 47 };
  const block = { left: 300, top: 200, width: 720, height: 188 };
  assert.equal(boxTransform(row, block), "translate(600px, 400px) scale(0.4, 0.25)");
  assert.equal(boxTransform(block, block), "translate(0px, 0px) scale(1, 1)");
});

test("a delivered result answers to each job id and its agent's id", () => {
  assert.deepEqual(asyncResultSourceIds(notice), ["build-job", "review-job", "reviewer"]);
  assert.deepEqual(asyncResultSourceIds({ role: "user", content: "hi" }), []);
  assert.deepEqual(dockSourceProps("reviewer"), { "data-dock-source": "reviewer" });
});

test("jobs whose results reached the transcript leave the dock; the others stay", () => {
  const jobs = [{ id: "build-job" }, { id: "watch-job" }, { id: "review-job" }];
  assert.deepEqual(undeliveredJobs(jobs, [{ role: "user", content: "hi" }, notice]), [{ id: "watch-job" }]);
  assert.deepEqual(undeliveredJobs(jobs, []), jobs);
});
