/** Restarts a launcher-managed worker by ID, first refusing with a 409 when it has running sessions or a warm prompt cache unless forced. */

import { NextResponse } from "next/server";
import { promptCacheViewAt, type PromptCacheReports } from "@/lib/prompt-cache-shared";
import { isApiRequestAllowed } from "@/lib/request-security";
import { configuredWorker, requestWorker, WorkerUnavailableError } from "@/lib/worker-client";
import { configuredLauncher, LauncherRequestError, restartLauncherWorker } from "@/lib/worker-control";

export const dynamic = "force-dynamic";

interface RestartLosses {
  /** Sessions of the worker that are mid-run. */
  runningSessions: number;
  /** Sessions whose own prompt-cache warmer is warm; the restart stops the warmer and rebuilds the prompt. */
  warmCacheSessions: number;
}

/** What a restart would cost; a stopped worker has nothing to lose. */
async function countRestartLosses(req: Request): Promise<RestartLosses> {
  const none = { runningSessions: 0, warmCacheSessions: 0 };
  const worker = configuredWorker();
  if (!worker) return none;
  try {
    const host = req.headers.get("host");
    const response = await requestWorker(worker, new Request(new URL("/api/agent/running", req.url), {
      headers: host ? { host } : {},
      signal: req.signal,
    }));
    if (!response.ok) return none;
    const { runningSessionIds, livePromptCaches } = await response.json() as {
      runningSessionIds?: string[];
      livePromptCaches?: PromptCacheReports;
    };
    const now = Date.now();
    const warmCacheSessions = Object.values(livePromptCaches ?? {})
      .filter((report) => report.live && promptCacheViewAt(report.info, now).state === "warm").length;
    return { runningSessions: runningSessionIds?.length ?? 0, warmCacheSessions };
  } catch (error) {
    if (error instanceof WorkerUnavailableError) return none;
    throw error;
  }
}

// POST /api/workers/[id]/restart { force?: boolean } - Stops the worker (if it
// runs) and starts it again, so changed tools or a rebuilt worker take effect.
// A worker in the middle of a run, or holding a warm prompt cache (the restart
// stops the warmer, and the rebuilt prompt may not match the cached one), answers
// 409 { busy: true, runningSessions, warmCacheSessions } until the caller repeats
// the request with `force`.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isApiRequestAllowed(req)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const launcher = configuredLauncher();
  if (!launcher) {
    return NextResponse.json({ error: "This worker is not managed by the launcher" }, { status: 409 });
  }

  const { id } = await params;
  let force = false;
  try {
    force = (await req.json() as { force?: unknown }).force === true;
  } catch { /* no body: not forced */ }

  if (!force) {
    const losses = await countRestartLosses(req);
    if (losses.runningSessions > 0 || losses.warmCacheSessions > 0) {
      return NextResponse.json({ busy: true, ...losses }, { status: 409 });
    }
  }

  try {
    await restartLauncherWorker(launcher, id);
  } catch (error) {
    const status = error instanceof LauncherRequestError && error.status === 404 ? 404 : 502;
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status });
  }
  return NextResponse.json({ ok: true });
}
