/** Parses the JSON arguments of a tool call that is still streaming, withholding a split escape so a half-arrived `\u00` never decodes into other text. */

import { parseStreamingJson } from "@oh-my-pi/pi-utils/json-parse";

export function parseStreamingToolArgs(raw: string): Record<string, unknown> {
  const escape = /\\(?:u[\da-f]{0,3})?$/i.exec(raw.slice(-5))?.[0];
  let end = raw.length;
  if (escape) {
    const start = end - escape.length;
    let before = start;
    while (raw[before - 1] === "\\") before--;
    // An even run of backslashes before it means this one starts the escape rather than being escaped itself.
    if ((start - before) % 2 === 0) end = start;
  }
  const parsed = parseStreamingJson<unknown>(end === raw.length ? raw : raw.slice(0, end));
  return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
}
