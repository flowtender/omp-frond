import assert from "node:assert/strict";
import test from "node:test";
import { shellToolCommand } from "./inline-tool-display.ts";

test("a plain lsp command line binds its action and flags", () => {
  assert.deepEqual(shellToolCommand("lsp diagnostics --file components/CardBloom.tsx --timeout 20"), {
    tool: "lsp", args: { action: "diagnostics", file: "components/CardBloom.tsx", timeout: 20 },
  });
  assert.deepEqual(shellToolCommand(`lsp rename --file 'a b.ts' --new-name="Next Name" --symbol x`), {
    tool: "lsp", args: { action: "rename", file: "a b.ts", new_name: "Next Name", symbol: "x" },
  });
});

test("a line that needs a shell, another program, or help output stays a shell command", () => {
  assert.equal(shellToolCommand("lsp diagnostics --file a.ts | tail -5"), undefined);
  assert.equal(shellToolCommand("lsp diagnostics --file a.ts 2>&1"), undefined);
  assert.equal(shellToolCommand('lsp diagnostics --file "$FILE"'), undefined);
  assert.equal(shellToolCommand("lsp diagnostics extra"), undefined);
  assert.equal(shellToolCommand("lsp --help"), undefined);
  assert.equal(shellToolCommand("lsp diagnostics --file 'unterminated"), undefined);
  assert.equal(shellToolCommand("lspci -v"), undefined);
});
