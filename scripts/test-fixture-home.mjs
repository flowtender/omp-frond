// Runs a test file in a child bun whose HOME, agent directory and cwd sit in a
// throwaway directory, for tests that touch omp's plugin tree
// (`<home>/.omp/plugins`) or marketplace registry (`<home>/.omp/marketplaces.json`).
//
// omp binds its config root to the home directory the process started with:
// Bun caches `os.homedir()` at startup, and `scripts/test-preload.mjs` moves
// only the agent directory, so redirecting HOME inside a running test cannot
// work. The cwd is outside the real home because plugin discovery walks up
// from it. The child gets no bunfig.toml, hence `--timeout`.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";

const ROOT_ENV = "OMP_FROND_FIXTURE_ROOT";
const TEST_TIMEOUT_MS = 30_000;

/** The repository root, for `jiti` aliases: the child's cwd is not the repository. */
export const repoRoot = dirname(import.meta.dirname);

/** The fixture directory (with `home/` and `agent/`) in the child process; undefined in the parent. */
export const fixtureRoot = process.env[ROOT_ENV];

/**
 * In the child, returns the fixture root. In the parent, registers one test that
 * runs `testFile` in the child (after `prepare(root)` has seeded the fixture)
 * and returns undefined; the caller registers its cases only when a root comes back.
 * `bun test` loads every file into one process, so the parent must not exit.
 */
export async function enterFixtureHome(testFile, { name, prepare } = {}) {
  if (fixtureRoot) return fixtureRoot;
  test(name ?? `${testFile} passes under a fixture home`, { timeout: 180_000 }, async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "omp-frond-fixture-home-")));
    try {
      mkdirSync(join(root, "home"));
      mkdirSync(join(root, "agent"));
      await prepare?.(root);
      const child = spawnSync(process.execPath, ["test", "--timeout", String(TEST_TIMEOUT_MS), testFile], {
        cwd: root,
        env: {
          ...process.env,
          [ROOT_ENV]: root,
          HOME: join(root, "home"),
          PI_CODING_AGENT_DIR: join(root, "agent"),
          PI_OFFLINE: "1",
        },
        stdio: "inherit",
      });
      if (child.status !== 0) throw new Error("the fixture's bun test run failed; its output is above");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
  return undefined;
}
