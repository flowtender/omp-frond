/** Reads an ask call's form and result details into the questions and answers the transcript card shows. */

import { buildAskAnswersView } from "@/lib/ask-answers";

// POST /api/ask/answers { details, html }  -> { view: AskAnswersView | null }
export async function POST(req: Request) {
  const body: unknown = await req.json().catch(() => null);
  if (typeof body !== "object" || body === null || !("html" in body) || typeof body.html !== "string") {
    return Response.json({ error: "html required" }, { status: 400 });
  }
  const details = "details" in body ? body.details : undefined;
  try {
    return Response.json({ view: buildAskAnswersView(details, body.html) });
  } catch (error) {
    return Response.json({ error: String(error) }, { status: 500 });
  }
}
