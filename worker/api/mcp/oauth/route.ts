/** Runs an MCP server's OAuth sign-in as an event stream and clears its stored sign-in. The browser pastes back the redirect address it ends on, since it may not reach this machine's loopback callback. */

import { validateServerName } from "@oh-my-pi/pi-coding-agent/mcp/config-writer";
import { McpReauthRefusalError } from "@oh-my-pi/pi-coding-agent/mcp/oauth-reauth";
import { resolveAgentDir } from "@/bin/web-auth-store";
import { getAllowedFileRoots, isExistingFilePathAllowed } from "@/lib/file-access";
import { openMcpOAuthFlow, submitMcpOAuthInput } from "@/lib/mcp-oauth-flows";
import { signInMcpServer, signOutMcpServer, type McpServerSelector } from "@/lib/mcp-oauth";
import { getSetting } from "@/lib/omp-settings";
import { getOmpRuntime, getSettingsForCwd } from "@/lib/omp-runtime";
import { getChatProjectPolicy } from "@/lib/project-trust";
import { hasJsonContentType, isApiRequestAllowed } from "@/lib/request-security";

class BadRequest extends Error {}

/** The server a request names, with project servers excluded unless this chat's project is trusted and enabled. */
async function selectorFrom(req: Request): Promise<McpServerSelector> {
  const params = new URL(req.url).searchParams;
  const name = params.get("name");
  const scope = params.get("scope");
  const cwd = params.get("cwd") ?? undefined;
  if (!name || validateServerName(name)) throw new BadRequest("Invalid MCP server name");
  if (scope !== "user" && scope !== "project") throw new BadRequest("Invalid MCP scope");
  if (cwd && !isExistingFilePathAllowed(cwd, await getAllowedFileRoots())) throw new BadRequest("Access denied");
  let enableProjectConfig = false;
  if (cwd) {
    const policy = await getChatProjectPolicy(cwd, resolveAgentDir(), params.get("openingId") ?? undefined, params.get("sessionId") ?? undefined);
    enableProjectConfig = policy.trusted && getSetting<boolean>(await getSettingsForCwd(cwd), "mcp.enableProjectConfig") !== false;
  }
  return { name, scope, cwd, enableProjectConfig };
}

function errorResponse(error: unknown): Response {
  const message = error instanceof Error ? error.message : String(error);
  const known = error instanceof BadRequest || error instanceof McpReauthRefusalError;
  return Response.json({ error: known ? message : "MCP sign-out failed" }, { status: message === "Access denied" ? 403 : known ? 400 : 500 });
}

const untrusted = () => Response.json({ error: "Untrusted API request" }, { status: 403 });

export async function GET(req: Request) {
  if (!isApiRequestAllowed(req)) return untrusted();
  let selector: McpServerSelector;
  try {
    selector = await selectorFrom(req);
  } catch (error) {
    return errorResponse(error);
  }

  const abort = new AbortController();
  req.signal.addEventListener("abort", () => abort.abort());
  const flow = openMcpOAuthFlow();
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: unknown) => {
        if (!abort.signal.aborted) controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      };
      try {
        send({ type: "started", token: flow.token });
        const { authStorage } = await getOmpRuntime();
        const outcome = await signInMcpServer({
          ...selector,
          authStorage,
          signal: abort.signal,
          // The full authorization address, since the loopback launch address is on this machine, not the browser's.
          onAuth: (info) => send({ type: "auth", url: info.url, instructions: info.instructions ?? null }),
          onProgress: (message) => send({ type: "progress", message }),
          nextPastedInput: (signal) => flow.channel.next(signal),
        });
        send(outcome.status === "success" ? { type: "success" }
          : outcome.status === "cancelled" ? { type: "cancelled" }
          : { type: "error", message: outcome.message });
      } finally {
        flow.close();
        if (!abort.signal.aborted) controller.close();
      }
    },
    cancel() {
      abort.abort();
      flow.close();
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" },
  });
}

export async function POST(req: Request) {
  if (!isApiRequestAllowed(req)) return untrusted();
  if (!hasJsonContentType(req)) return Response.json({ error: "Expected JSON" }, { status: 415 });
  const body = await req.json().catch(() => null) as { token?: unknown; code?: unknown } | null;
  if (typeof body?.token !== "string" || typeof body.code !== "string" || !body.code.trim()) {
    return Response.json({ error: "token and code required" }, { status: 400 });
  }
  if (!submitMcpOAuthInput(body.token, body.code)) return Response.json({ error: "No sign-in is waiting for this address" }, { status: 404 });
  return Response.json({ ok: true });
}

export async function DELETE(req: Request) {
  if (!isApiRequestAllowed(req)) return untrusted();
  try {
    const selector = await selectorFrom(req);
    const { authStorage } = await getOmpRuntime();
    return Response.json(await signOutMcpServer({ ...selector, authStorage }));
  } catch (error) {
    return errorResponse(error);
  }
}
