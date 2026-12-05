/** Per-model compaction limits: omp's compaction.modelThresholds, listed for a scope and written one entry at a time. */

import { resolve } from "path";
import type { CompactionLimitsResponse, ModelRoleScope } from "@/lib/api-types";
import { listCompactionLimits, writeCompactionLimit } from "@/lib/compaction-limits";
import { getAllowedFileRoots, isExistingFilePathAllowed } from "@/lib/file-access";
import { getOmpRuntime, getSettingsForCwd } from "@/lib/omp-runtime";
import { hasJsonContentType, isApiRequestAllowed } from "@/lib/request-security";

/** An absent cwd reads the global limits only, as a settings dialog opened without a project does. */
async function allowedCwd(rawCwd: string | null | undefined): Promise<{ cwd: string | undefined } | { error: Response }> {
  if (!rawCwd) return { cwd: undefined };
  const cwd = resolve(rawCwd);
  if (!isExistingFilePathAllowed(cwd, await getAllowedFileRoots())) {
    return { error: Response.json({ error: "Access denied" }, { status: 403 }) };
  }
  return { cwd };
}

async function respond(cwd: string | undefined, scope: ModelRoleScope): Promise<Response> {
  const settings = await getSettingsForCwd(cwd);
  return Response.json({ limits: listCompactionLimits(settings, scope) } satisfies CompactionLimitsResponse);
}

// GET /api/compaction-limits?scope=global|project[&cwd=<path>] — the limits that scope shows.
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const result = await allowedCwd(params.get("cwd"));
  if ("error" in result) return result.error;
  const scope: ModelRoleScope = params.get("scope") === "project" ? "project" : "global";
  if (scope === "project" && !result.cwd) return Response.json({ error: "cwd required to read a project's limits" }, { status: 400 });
  try {
    return await respond(result.cwd, scope);
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}

/**
 * PUT /api/compaction-limits  body: { cwd?, scope, key, input }
 *
 * Writes the `key` entry of `compaction.modelThresholds` in the global config, or in the project's
 * `.omp/config.yml` for `scope: "project"`; the other entries stay as they are. `input` is omp's own notation
 * (`90k`, `f400k`, `80%`, a plain token count); empty input removes the entry. A key or value omp rejects
 * answers 400 with the SDK's message.
 */
export async function PUT(req: Request) {
  if (!isApiRequestAllowed(req)) return Response.json({ error: "Untrusted API request" }, { status: 403 });
  if (!hasJsonContentType(req)) return Response.json({ error: "Content-Type must be application/json" }, { status: 415 });

  try {
    const body = await req.json() as { cwd?: string; scope?: ModelRoleScope; key?: string; input?: string };
    const result = await allowedCwd(body.cwd);
    if ("error" in result) return result.error;
    const scope: ModelRoleScope = body.scope === "project" ? "project" : "global";
    if (scope === "project" && !result.cwd) return Response.json({ error: "cwd required to write a project's limits" }, { status: 400 });
    if (typeof body.key !== "string" || typeof body.input !== "string") {
      return Response.json({ error: "key and input required" }, { status: 400 });
    }

    const { settings } = await getOmpRuntime();
    await writeCompactionLimit(settings, scope === "project" ? result.cwd : undefined, body.key.trim(), body.input);
    return await respond(result.cwd, scope);
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 400 });
  }
}
