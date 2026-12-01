/** Git worktrees. */

import { existsSync } from "fs";
import { addWorktree, cwdOrInferredRepo, listWorktrees, removeWorktree, resolveProject, worktreeRemovalRequiresForce } from "@/lib/worktree";
import { allowFileRoot, getAllowedFileRoots, isExistingFilePathAllowed, isFilePathAllowed } from "@/lib/file-access";
import { projectIdentityKey } from "@/lib/project-identity";
import { hasJsonContentType, isApiRequestAllowed } from "@/lib/request-security";
import { isWorkerWorkspacePath, workerWorkspaceRoot } from "@/lib/worker-workspace";

/** Same gate as /api/files: only session cwds / project roots / explicitly
 *  allowed dirs may be inspected or mutated through this endpoint. */
async function checkCwdAllowed(cwd: string): Promise<Response | null> {
  const allowedRoots = await getAllowedFileRoots();
  if (!isFilePathAllowed(cwd, allowedRoots) || !isExistingFilePathAllowed(cwd, allowedRoots)) {
    return Response.json({ error: "Access denied" }, { status: 403 });
  }
  return null;
}

// GET /api/worktrees?cwd=  →  { projectRoot, projectKey, isGit, isTopLevel, currentWorktreePath, worktrees }
export async function GET(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return Response.json({ error: "Untrusted API request" }, { status: 403 });
  }

  try {
    const cwd = new URL(req.url).searchParams.get("cwd");
    if (!cwd) {
      return Response.json({ error: "cwd is required" }, { status: 400 });
    }
    // A removed worktree's cwd (a finished subagent's) lists its repository's
    // worktrees instead; the repository must itself be an allowed root.
    const repoCwd = cwdOrInferredRepo(cwd);
    const denied = await checkCwdAllowed(repoCwd);
    if (denied) return denied;

    const project = await resolveProject(repoCwd);
    if (!isWorkerWorkspacePath(project.projectRoot)) {
      return Response.json({ error: "Project root is outside this worker's workspace" }, { status: 403 });
    }
    let worktrees: Awaited<ReturnType<typeof listWorktrees>> = [];
    let isGit = true;
    try {
      worktrees = await listWorktrees(repoCwd);
    } catch {
      isGit = false;
    }
    if (workerWorkspaceRoot) worktrees = worktrees.filter(({ path }) => isWorkerWorkspacePath(path));
    // Every listed path is a git-verified worktree of this project; allow the
    // file explorer to browse them even before they have any session (the
    // in-memory allowlist from addWorktree does not survive server restarts).
    for (const w of worktrees) allowFileRoot(w.path);
    return Response.json({
      projectRoot: project.projectRoot,
      projectKey: projectIdentityKey(project.projectRoot),
      isGit,
      isTopLevel: project.isTopLevel,
      ...(project.currentWorktreePath ? { currentWorktreePath: project.currentWorktreePath } : {}),
      worktrees,
    });
  } catch (error) {
    return Response.json({ error: String(error) }, { status: 500 });
  }
}

// POST /api/worktrees  body: { cwd, branch }  →  { path, branch }
export async function POST(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return Response.json({ error: "Untrusted API request" }, { status: 403 });
  }
  if (!hasJsonContentType(req)) {
    return Response.json({ error: "Content-Type must be application/json" }, { status: 415 });
  }

  try {
    const body = await req.json() as { cwd?: string; branch?: string };
    if (!body.cwd || typeof body.cwd !== "string") {
      return Response.json({ error: "cwd is required" }, { status: 400 });
    }
    if (!body.branch || typeof body.branch !== "string") {
      return Response.json({ error: "branch is required" }, { status: 400 });
    }
    const denied = await checkCwdAllowed(body.cwd);
    if (denied) return denied;
    if (!existsSync(body.cwd)) {
      return Response.json({ error: `Directory does not exist: ${body.cwd}` }, { status: 400 });
    }

    const result = await addWorktree(body.cwd, body.branch);
    return Response.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return Response.json({ error: message }, { status: 400 });
  }
}

// DELETE /api/worktrees  body: { cwd, path, force? }
export async function DELETE(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return Response.json({ error: "Untrusted API request" }, { status: 403 });
  }
  if (!hasJsonContentType(req)) {
    return Response.json({ error: "Content-Type must be application/json" }, { status: 415 });
  }

  try {
    const body = await req.json() as { cwd?: string; path?: string; force?: boolean };
    if (!body.cwd || typeof body.cwd !== "string") {
      return Response.json({ error: "cwd is required" }, { status: 400 });
    }
    if (!body.path || typeof body.path !== "string") {
      return Response.json({ error: "path is required" }, { status: 400 });
    }
    const denied = await checkCwdAllowed(body.cwd);
    if (denied) return denied;
    if (!isWorkerWorkspacePath(body.path)) {
      return Response.json({ error: "Worktree is outside this worker's workspace" }, { status: 403 });
    }

    await removeWorktree(body.cwd, body.path, body.force === true);
    return Response.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // git refuses to remove dirty worktrees without --force; surface that so
    // the UI can offer a force-remove confirmation.
    const dirty = worktreeRemovalRequiresForce(message);
    return Response.json({ error: message, dirty }, { status: dirty ? 409 : 400 });
  }
}
