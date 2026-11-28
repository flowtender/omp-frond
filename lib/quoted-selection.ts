/** Builds a Markdown block quote from selected text, prefixed by an intro line and followed by a question. */

export function buildQuotedSelection(text: string, intro: string, question: string): string {
  const quote = text.trim().split("\n").map((line) => `> ${line}`).join("\n");
  return `${intro}\n\n${quote}\n\n${question}`;
}
