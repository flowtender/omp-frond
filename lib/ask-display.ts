/** The shape of an ask result's questions and answers, and the client's cached request for it; the server builds it in `ask-answers.ts`. */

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

interface CachedView {
  view?: AskAnswersView | null;
  settled: Promise<void>;
}

const cache = new Map<string, CachedView>();

const formHtml = (input: unknown): string =>
  typeof input === "object" && input !== null && "html" in input && typeof input.html === "string" ? input.html : "";

/** The cached request for a tool call's answers; it outlives the card, so only a page reload asks the server again. */
export function askAnswersRequest(toolCallId: string, details: unknown, input: unknown): CachedView | undefined {
  if (typeof details !== "object" || details === null || !("answers" in details) || !Array.isArray(details.answers)) return undefined;
  const html = formHtml(input);
  const key = `${toolCallId}\0${html}`;
  const known = cache.get(key);
  if (known) return known;
  const entry: CachedView = { settled: Promise.resolve() };
  entry.settled = fetch("/api/ask/answers", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ details, html }),
  })
    .then(async (res) => {
      const body = await res.json() as { view?: AskAnswersView | null };
      entry.view = res.ok ? body.view ?? null : null;
    })
    .catch(() => {
      entry.view = null;
    });
  cache.set(key, entry);
  return entry;
}
