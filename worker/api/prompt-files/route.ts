/** Serves each prompt block's candidate files, the model-template entries with their content hashes and omp's bundled prompts, and saves edits to a prompt file, for the Prompts settings panel. */

import { getAllowedFileRoots, requireAllowedCwd } from "@/lib/file-access";
import { PromptFileConflictError, PromptFileRefusedError, savePromptFile } from "@/lib/prompt-file-write";
import { readBundledPrompts } from "@/lib/bundled-prompts";
import { readPromptBlocks } from "@/lib/prompt-sources";
import { readPromptTemplates } from "@/lib/prompt-templates";
import type { PromptBlocksResponse, PromptFileConflictResponse, PromptFileSaveRequest } from "@/lib/api-types";

// GET /api/prompt-files?cwd=<session cwd>
export async function GET(req: Request) {
  const cwd = new URL(req.url).searchParams.get("cwd");
  if (!cwd) return Response.json({ error: "cwd required" }, { status: 400 });
  try {
    await requireAllowedCwd(cwd);
  } catch {
    return Response.json({ error: "Access denied" }, { status: 403 });
  }
  try {
    const [blocks, templates, bundled] = await Promise.all([readPromptBlocks(cwd, await getAllowedFileRoots()), readPromptTemplates(), readBundledPrompts()]);
    const body: PromptBlocksResponse = { blocks, templates, bundled };
    return Response.json(body);
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}

function parseSaveRequest(body: unknown): PromptFileSaveRequest | undefined {
  if (body === null || typeof body !== "object") return undefined;
  const { cwd, path, content, baseHash, force } = body as Record<string, unknown>;
  if (typeof cwd !== "string" || typeof path !== "string" || typeof content !== "string") return undefined;
  if (baseHash !== null && typeof baseHash !== "string") return undefined;
  if (force !== undefined && typeof force !== "boolean") return undefined;
  return { cwd, path, content, baseHash, force };
}

// PUT /api/prompt-files { cwd, path, content, baseHash, force? }
export async function PUT(req: Request) {
  const request = parseSaveRequest(await req.json().catch(() => undefined));
  if (!request) return Response.json({ error: "cwd, path, content and baseHash required" }, { status: 400 });
  try {
    await requireAllowedCwd(request.cwd);
  } catch {
    return Response.json({ error: "Access denied" }, { status: 403 });
  }
  try {
    return Response.json(await savePromptFile(request, await getAllowedFileRoots()));
  } catch (error) {
    if (error instanceof PromptFileRefusedError) return Response.json({ error: error.message }, { status: 403 });
    if (error instanceof PromptFileConflictError) {
      const body: PromptFileConflictResponse = { error: error.message, content: error.content, hash: error.hash };
      return Response.json(body, { status: 409 });
    }
    return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}
