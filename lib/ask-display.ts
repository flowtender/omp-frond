/** Reads an ask result's details into the questions and answers the model keeps in context, with password answers masked. */

export interface AskAnswerRow {
  question: string;
  /** The legend of the fieldset holding the field, which tells apart fields that share a question. */
  section?: string;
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

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Named and numeric character references, as the browser and the SDK's HTML parser read them. */
function decodeEntities(text: string): string {
  return text.replace(/&(?:#(\d+)|#x([\da-f]+)|(amp|lt|gt|quot|apos|nbsp));/gi, (match, decimal?: string, hex?: string, name?: string) => {
    if (name) return ENTITIES[name.toLowerCase()];
    const code = decimal !== undefined ? Number(decimal) : parseInt(hex!, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

function attribute(tag: string, name: string): string | undefined {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  const value = match ? (match[1] ?? match[2] ?? match[3]) : undefined;
  return value === undefined ? undefined : decodeEntities(value);
}

const formHtml = (input: unknown): string =>
  typeof input === "object" && input !== null && "html" in input && typeof input.html === "string" ? input.html : "";

/** Controls of the form by name, and which of those names are password inputs, whose answers are never shown. */
function controls(html: string): { names: Set<string>; passwords: Set<string> } {
  const names = new Set<string>();
  const passwords = new Set<string>();
  for (const [tag] of html.matchAll(/<(?:input|select|textarea)\b[^>]*>/gi)) {
    const name = attribute(tag, "name");
    if (!name) continue;
    names.add(name);
    if (attribute(tag, "type")?.trim().toLowerCase() === "password") passwords.add(name);
  }
  return { names, passwords };
}

const plainText = (html: string): string => decodeEntities(html.replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();

/** Each named control's fieldset legend. */
function legendsByName(html: string): Map<string, string> {
  const legends = new Map<string, string>();
  for (const [, body] of html.matchAll(/<fieldset\b[^>]*>([\s\S]*?)<\/fieldset>/gi)) {
    const legend = /<legend\b[^>]*>([\s\S]*?)<\/legend>/i.exec(body);
    const text = legend ? plainText(legend[1]) : "";
    if (!text) continue;
    for (const [tag] of body.matchAll(/<(?:input|select|textarea)\b[^>]*>/gi)) {
      const name = attribute(tag, "name");
      if (name && !legends.has(name)) legends.set(name, text);
    }
  }
  return legends;
}

/** The form's own text, minus the labels, legends and options the question rows already carry. */
function prefaceText(html: string): string {
  return html
    .replace(/<(label|legend|select|textarea|button|script|style|svg)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<\/(p|div|li|h[1-6]|tr|pre|blockquote|ul|ol|table|fieldset)>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(?:#\d+|#x[\da-f]+|amp|lt|gt|quot|apos|nbsp);/gi, decodeEntities)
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
  const { names, passwords } = controls(html);
  const legends = legendsByName(html);
  const noteEntries = entries<NoteEntry>(notes);
  const rows: AskAnswerRow[] = [];
  for (const entry of entries<AnswerEntry>(answers)) {
    const { name = "", question, answer } = entry;
    if (typeof question !== "string" || typeof answer !== "string") continue;
    // A name the form has no control for cannot be shown to be a harmless field.
    const hidden = typeof name !== "string" || passwords.has(name) || !names.has(name);
    const section = typeof name === "string" ? legends.get(name) : undefined;
    rows.push({
      question,
      ...(section && section !== question ? { section } : {}),
      shown: hidden ? "•".repeat(Math.min(answer.length, MASK_LENGTH)) : answer,
      notes: noteEntries.flatMap((note) =>
        note.name === name && note.question === question && typeof note.option === "string" && typeof note.text === "string"
          ? [`${note.option}: ${note.text}`]
          : []),
    });
  }
  return rows.length === 0 ? null : { rows, preface: prefaceText(html), timedOut: timedOut === true };
}
