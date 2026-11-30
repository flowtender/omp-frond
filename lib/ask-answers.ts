/** Builds an ask result's questions and answers from the SDK's parse of the form, with password and unidentified answers masked. Server only: the SDK cannot load in the browser. */

import { blockText, fieldQuestions } from "@oh-my-pi/pi-coding-agent/tools/html-form/data";
import { parseHtmlForm, spansText } from "@oh-my-pi/pi-coding-agent/tools/html-form/parse";
import type { AskAnswerRow, AskAnswersView } from "./ask-display";

const MASK_LENGTH = 12;

/** The SDK's `AskToolDetails`, loosely: persisted sessions may hold any shape. */
interface AskDetailsShape {
  answers?: unknown;
  notes?: unknown;
  timedOut?: unknown;
}

interface AnswerEntry { name?: unknown; question?: unknown; answer?: unknown }
interface NoteEntry { name?: unknown; question?: unknown; option?: unknown; text?: unknown }

const entries = <T extends object>(value: unknown): T[] =>
  Array.isArray(value) ? value.filter((entry): entry is T => typeof entry === "object" && entry !== null) : [];

const collapse = (text: string): string => text.replace(/\s+/g, " ").trim();

/** Null when the details carry no answers (cancelled, errored or still waiting). */
export function buildAskAnswersView(details: unknown, html: string): AskAnswersView | null {
  if (typeof details !== "object" || details === null) return null;
  const { answers, notes, timedOut } = details as AskDetailsShape;
  const form = parseHtmlForm(html);
  const questions = new Set([...fieldQuestions(form).values()].map(collapse));
  const sectionOf = new Map<string, string>();
  for (const section of form.sections) {
    const title = section.fieldset ? collapse(spansText(section.title)) : "";
    for (const block of section.blocks) if (title && block.kind === "field" && block.field.name) sectionOf.set(block.field.name, title);
  }
  const noteEntries = entries<NoteEntry>(notes);
  const rows: AskAnswerRow[] = [];
  for (const { name, question, answer } of entries<AnswerEntry>(answers)) {
    if (typeof question !== "string" || typeof answer !== "string") continue;
    const field = typeof name === "string" ? form.fields.find((candidate) => candidate.name === name) : undefined;
    // An answer the form has no control for cannot be shown to be a harmless field.
    const hidden = field === undefined || (field.kind === "text" && field.type.toLowerCase() === "password");
    const section = typeof name === "string" ? sectionOf.get(name) : undefined;
    rows.push({
      question,
      ...(section && section !== collapse(question) ? { section } : {}),
      shown: hidden ? "•".repeat(Math.min(answer.length, MASK_LENGTH)) : answer,
      notes: noteEntries.flatMap((note) =>
        note.name === name && note.question === question && typeof note.option === "string" && typeof note.text === "string"
          ? [`${note.option}: ${note.text}`]
          : []),
    });
  }
  if (rows.length === 0) return null;
  const preface = form.sections
    .flatMap((section) => section.blocks.map(blockText))
    .filter((text): text is string => text !== undefined && collapse(text) !== "" && !questions.has(collapse(text)))
    .join("\n");
  return { rows, preface, timedOut: timedOut === true };
}
