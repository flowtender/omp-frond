/** TEMPORARY: writes each Anthropic request body to the directory in OMP_FROND_REQUEST_LOG, so cache prefixes can be diffed across a preset switch. */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

declare global {
  var __ompRequestLogInstalled: boolean | undefined;
}

const dir = process.env.OMP_FROND_REQUEST_LOG;

if (dir && !globalThis.__ompRequestLogInstalled) {
  globalThis.__ompRequestLogInstalled = true;
  mkdirSync(dir, { recursive: true });
  const original = globalThis.fetch;
  let counter = 0;
  globalThis.fetch = Object.assign(async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const url = input instanceof Request ? input.url : String(input);
    const body = init?.body;
    if (/\/v1\/messages(\?|$)/.test(url) && (typeof body === "string" || body instanceof Uint8Array)) {
      writeFileSync(join(dir, `${String(++counter).padStart(3, "0")}-${Date.now()}.json`), body);
    }
    return original(input, init);
  }, original) as typeof fetch;
}
