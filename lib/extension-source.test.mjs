import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createJiti } from "jiti";

const { leadingComment, listExtensionFiles, scanRegistrations } = await createJiti(import.meta.url).import("./extension-source.ts");

test("leadingComment reads a block comment, a run of line comments, and skips license banners", () => {
  assert.equal(leadingComment("/**\n * Adds a git summary.\n *\n * Silent when clean.\n */\nexport default () => {};"), "Adds a git summary.\n\nSilent when clean.");
  assert.equal(leadingComment("#!/usr/bin/env bun\n// First line\n// second line\nconst x = 1;"), "First line\nsecond line");
  assert.equal(leadingComment("/* Copyright 2026 Someone */\nexport default () => {};"), undefined);
  assert.equal(leadingComment("export default () => {};"), undefined);
});

test("scanRegistrations matches calls on the receiver the default export names", () => {
  const source = `
    export default function ext(api: ExtensionAPI) {
      api.on("before_agent_start", async () => {});
      api.registerCommand("pirate", { handler() {} });
      api.registerTool({ label: "x", name: "lookup", parameters: {} });
      api.registerShortcut("ctrl+p", {});
      api.registerFlag("verbose", {});
      process.on("exit", () => {});
      pi.on("agent_end", () => {});
    }`;
  assert.deepEqual(scanRegistrations(source), {
    hooks: ["before_agent_start"],
    commands: ["pirate"],
    tools: ["lookup"],
    shortcuts: ["ctrl+p"],
    flags: ["verbose"],
  });
});

test("listExtensionFiles lists a folder extension's own source files, entry first, without following links", (t) => {
  const root = mkdtempSync(join(tmpdir(), "omp-extension-files-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const extensionsDir = join(root, "extensions");
  const folder = join(extensionsDir, "multi");
  mkdirSync(join(folder, "lib"), { recursive: true });
  mkdirSync(join(folder, "node_modules", "dep"), { recursive: true });
  mkdirSync(join(root, "outside"));
  writeFileSync(join(folder, "index.ts"), "");
  writeFileSync(join(folder, "lib", "helper.ts"), "");
  writeFileSync(join(folder, "notes.txt"), "");
  writeFileSync(join(folder, "node_modules", "dep", "index.js"), "");
  writeFileSync(join(root, "outside", "secret.ts"), "");
  symlinkSync(join(root, "outside"), join(folder, "linked"));
  writeFileSync(join(extensionsDir, "single.ts"), "");

  assert.deepEqual(
    listExtensionFiles(extensionsDir, join(folder, "index.ts")).map((file) => file.relativePath),
    ["index.ts", "lib/helper.ts"],
  );
  assert.deepEqual(listExtensionFiles(extensionsDir, join(extensionsDir, "single.ts")), [
    { path: join(extensionsDir, "single.ts"), relativePath: "single.ts" },
  ]);
});
