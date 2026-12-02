/** Renders a draft prompt file with default tools, for the Prompts settings panel when no chat is open. */

import { requireAllowedCwd } from "@/lib/file-access";
import { renderPromptPreview } from "@/lib/prompt-preview";

// POST /api/prompt-files/preview { cwd, kind: "text" | "template", draft }
// With a chat open the panel sends `preview_system_prompt` to that chat instead.
export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (!body || typeof body !== "object") return Response.json({ error: "Invalid body" }, { status: 400 });
  const { cwd, kind, draft } = body as Record<string, unknown>;
  if (typeof cwd !== "string" || !cwd) return Response.json({ error: "cwd required" }, { status: 400 });
  if (kind !== "text" && kind !== "template") return Response.json({ error: "kind must be \"text\" or \"template\"" }, { status: 400 });
  if (typeof draft !== "string") return Response.json({ error: "draft must be a string" }, { status: 400 });
  try {
    await requireAllowedCwd(cwd);
  } catch {
    return Response.json({ error: "Access denied" }, { status: 403 });
  }
  return Response.json(await renderPromptPreview({ cwd, kind, draft }));
}
