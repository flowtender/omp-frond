/** Indexes the file lines that read, edit and write calls in a transcript showed, by file path and snapshot tag, so an edit's preview can show the lines it touches. */

import type { AgentMessage } from "./types";

/** The lines of `path` at snapshot `tag`, keyed by line number, that some tool result in the transcript showed; undefined when none did. */
export type SnapshotLines = (path: string, tag: string) => ReadonlyMap<number, string> | undefined;

const SNAPSHOT_HEADER = /^\[(.+)#([0-9A-F]{4})\]$/i;
const NUMBERED_LINE = /^(\d+)[:|](.*)$/;

function writtenContent(messages: readonly AgentMessage[]): Map<string, string> {
  const written = new Map<string, string>();
  for (const message of messages) {
    if (message.role !== "assistant") continue;
    for (const block of message.content) {
      if (block.type === "toolCall" && block.toolName === "write" && typeof block.input.content === "string") {
        written.set(block.toolCallId, block.input.content);
      }
    }
  }
  return written;
}

/** A write's result shows only its tag, and the tool may reformat or strip what it was given. Its call's content stands for the snapshot only when the result reports exactly that many bytes and no stripping. */
function writtenLines(content: string, resultText: string): Map<number, string> | undefined {
  const reported = /Successfully wrote (\d+) bytes/.exec(resultText);
  if (!reported || Number(reported[1]) !== new TextEncoder().encode(content).length || /auto-stripped/.test(resultText)) return undefined;
  const rows = content.split(/\r?\n/);
  if (rows.at(-1) === "") rows.pop();
  return new Map(rows.map((row, index) => [index + 1, row]));
}

function indexSnapshots(messages: readonly AgentMessage[]): Map<string, Map<number, string>> {
  const index = new Map<string, Map<number, string>>();
  const written = writtenContent(messages);
  for (const message of messages) {
    if (message.role !== "toolResult") continue;
    const content = message.toolName === "write" ? written.get(message.toolCallId) : undefined;
    const contentRows = content === undefined ? undefined : writtenLines(content, message.content.map((block) => block.type === "text" ? block.text : "").join("\n"));
    let lines: Map<number, string> | undefined;
    for (const block of message.content) {
      if (block.type !== "text") continue;
      for (const row of block.text.split(/\r?\n/)) {
        const header = SNAPSHOT_HEADER.exec(row);
        if (header) {
          const key = `${header[1]}#${header[2].toUpperCase()}`;
          lines = index.get(key) ?? new Map();
          if (contentRows) for (const [lineNo, text] of contentRows) lines.set(lineNo, text);
          index.set(key, lines);
          continue;
        }
        const numbered = lines && NUMBERED_LINE.exec(row);
        if (numbered) lines!.set(Number(numbered[1]), numbered[2]);
      }
    }
  }
  return index;
}

/** A lookup over `messages`; the index is built on the first call, since most transcripts never ask. */
export function createSnapshotLines(messages: readonly AgentMessage[]): SnapshotLines {
  let index: Map<string, Map<number, string>> | undefined;
  return (path, tag) => {
    index ??= indexSnapshots(messages);
    return index.get(`${path}#${tag.toUpperCase()}`);
  };
}
