/** Lists the custom tool icons that apply to a chat's folder and live session, as URLs the browser can cache. */

import { resolveAgentDir } from "@/bin/web-auth-store";
import { getAllowedFileRoots, isExistingFilePathAllowed } from "@/lib/file-access";
import { getChatProjectPolicy } from "@/lib/project-trust";
import { isApiRequestAllowed } from "@/lib/request-security";
import { getRpcSession } from "@/lib/rpc-manager";
import { buildToolIconIndex, toolIconTools } from "@/lib/tool-icons-service";

// GET /api/tool-icons?cwd=&sessionId=&openingId=
export async function GET(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return Response.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    const params = new URL(req.url).searchParams;
    const cwd = params.get("cwd") ?? undefined;
    if (cwd && !isExistingFilePathAllowed(cwd, await getAllowedFileRoots())) {
      return Response.json({ error: "Access denied" }, { status: 403 });
    }
    const agentDir = resolveAgentDir();
    const sessionId = params.get("sessionId") ?? undefined;
    const policy = cwd ? await getChatProjectPolicy(cwd, agentDir, params.get("openingId") ?? undefined, sessionId) : undefined;
    const session = sessionId ? getRpcSession(sessionId) : undefined;
    const index = await buildToolIconIndex({
      agentDir,
      cwd,
      includeProject: policy !== undefined && !(policy.requiresTrust && !policy.trusted),
      tools: session ? toolIconTools(session.inner) : undefined,
    });
    return Response.json(index, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}
