import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createJiti } from "jiti";

const { leadingComment, listExtensionFiles, readExtensionSource, scanRegistrations } = await createJiti(import.meta.url).import("./extension-source.ts");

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
  const root = mkdtempSync(join(realpathSync.native(tmpdir()), "omp-extension-files-"));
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
  symlinkSync(join(root, "outside"), join(folder, "linked"), "junction");
  writeFileSync(join(extensionsDir, "single.ts"), "");

  assert.deepEqual(
    listExtensionFiles(extensionsDir, join(folder, "index.ts")).files.map((file) => file.relativePath),
    ["index.ts", "lib/helper.ts"],
  );
  assert.deepEqual(listExtensionFiles(extensionsDir, join(extensionsDir, "single.ts")).files, [
    { path: join(extensionsDir, "single.ts"), relativePath: "single.ts" },
  ]);
});

test("extension reads are confined to regular files under the canonical extension root", (t) => {
  const parent = mkdtempSync(join(realpathSync.native(tmpdir()), "omp-extension-source-"));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const root = join(parent, "extension");
  const peer = join(parent, "extension-peer.ts");
  const main = join(root, "index.ts");
  const alias = join(root, "alias.ts");
  mkdirSync(root);
  writeFileSync(main, "export const enabled = true;");
  writeFileSync(peer, "export const enabled = false;");

  assert.equal(readExtensionSource(root, main), "export const enabled = true;");
  assert.equal(readExtensionSource(root, peer), undefined);
  assert.equal(readExtensionSource(root, root), undefined);
  if (process.platform !== "win32") {
    symlinkSync(main, alias);
    assert.equal(readExtensionSource(root, alias), undefined);
    assert.equal(listExtensionFiles(root, alias), undefined);
  }
  assert.equal(listExtensionFiles(root, peer), undefined);
});
