import { enterFixtureHome } from "../../../scripts/test-fixture-home.mjs";

// Runs under a fixture HOME: the cases write omp's plugin tree and marketplace registry.
if (await enterFixtureHome(import.meta.filename, { name: "the plugins route passes in its own bun process" })) await import("./route.cases.mjs");
