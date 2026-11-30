/** Reads an ask result's details into the questions and answers the model keeps in context, with password answers masked. */

export interface AskAnswerRow {
  question: string;
  /** The answer as the model received it; empty when the field was left blank. */
  shown: string;
  /** `option: note` lines the user attached to selected options. */
  notes: string[];
}

export interface AskAnswersView {
  rows: AskAnswerRow[];
  /** The form's text outside its controls (headings, paragraphs, lists), one line per block. */
  preface: string;
  /** The ask timeout submitted the form's current values instead of the user. */
  timedOut: boolean;
}

/** The SDK's `AskToolDetails`, loosely: persisted sessions may hold any shape. */
interface AskDetailsShape {
  answers?: unknown;
  notes?: unknown;
  timedOut?: unknown;
}

interface AnswerEntry { name?: unknown; question?: unknown; answer?: unknown }
interface NoteEntry { name?: unknown; question?: unknown; option?: unknown; text?: unknown }

const MASK_LENGTH = 12;

function attribute(tag: string, name: string): string | undefined {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return match ? (match[1] ?? match[2] ?? match[3]) : undefined;
}

const formHtml = (input: unknown): string =>
  typeof input === "object" && input !== null && "html" in input && typeof input.html === "string" ? input.html : "";

/** Names of the form's password inputs, whose answers are never shown. */
function passwordNames(html: string): Set<string> {
  const names = new Set<string>();
  for (const [tag] of html.matchAll(/<input\b[^>]*>/gi)) {
    const name = attribute(tag, "name");
    if (name && attribute(tag, "type")?.toLowerCase() === "password") names.add(name);
  }
  return names;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** The form's own text, minus the labels, legends and options the question rows already carry. */
function prefaceText(html: string): string {
  return html
    .replace(/<(label|legend|select|textarea|button|script|style|svg)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<\/(p|div|li|h[1-6]|tr|pre|blockquote|ul|ol|table|fieldset)>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, name: string) => ENTITIES[name])
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

const entries = <T extends object>(value: unknown): T[] =>
  Array.isArray(value) ? value.filter((entry): entry is T => typeof entry === "object" && entry !== null) : [];

/** Null when the details carry no answers (cancelled, errored or still waiting). */
export function askAnswersView(details: unknown, input: unknown): AskAnswersView | null {
  if (typeof details !== "object" || details === null) return null;
  const { answers, notes, timedOut } = details as AskDetailsShape;
  const html = formHtml(input);
  const passwords = passwordNames(html);
  const noteEntries = entries<NoteEntry>(notes);
  const rows: AskAnswerRow[] = [];
  for (const entry of entries<AnswerEntry>(answers)) {
    const { name = "", question, answer } = entry;
    if (typeof question !== "string" || typeof answer !== "string") continue;
    rows.push({
      question,
      shown: typeof name === "string" && passwords.has(name) ? "•".repeat(Math.min(answer.length, MASK_LENGTH)) : answer,
      notes: noteEntries.flatMap((note) =>
        note.name === name && note.question === question && typeof note.option === "string" && typeof note.text === "string"
          ? [`${note.option}: ${note.text}`]
          : []),
    });
  }
  return rows.length === 0 ? null : { rows, preface: prefaceText(html), timedOut: timedOut === true };
}
