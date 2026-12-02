/** Adds and removes entries of the global `systemPromptTemplates` map for the model-template tabs of the Prompts settings panel. */

import { addPromptTemplate, PromptTemplateInputError, removePromptTemplate } from "@/lib/prompt-templates";
import type { PromptTemplatesView } from "@/lib/api-types";

async function respond(change: () => Promise<PromptTemplatesView>): Promise<Response> {
  try {
    return Response.json(await change());
  } catch (error) {
    const status = error instanceof PromptTemplateInputError ? 400 : 500;
    return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status });
  }
}

// POST /api/prompt-files/templates { pattern, fileName }
export async function POST(req: Request) {
  const body = await req.json().catch(() => undefined);
  const { pattern, fileName } = (body ?? {}) as Record<string, unknown>;
  if (typeof pattern !== "string" || typeof fileName !== "string") return Response.json({ error: "pattern and fileName required" }, { status: 400 });
  return respond(() => addPromptTemplate(pattern, fileName));
}

// DELETE /api/prompt-files/templates { pattern }
export async function DELETE(req: Request) {
  const body = await req.json().catch(() => undefined);
  const { pattern } = (body ?? {}) as Record<string, unknown>;
  if (typeof pattern !== "string") return Response.json({ error: "pattern required" }, { status: 400 });
  return respond(() => removePromptTemplate(pattern));
}
