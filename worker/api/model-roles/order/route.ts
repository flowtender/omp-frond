/** Moves a role one place in omp's cycle order (`cycleOrder`) and returns the re-ordered role table. */

import type { ModelRoleSettingsResponse } from "@/lib/api-types";
import { moveCycleRole } from "@/lib/cycle-order-settings";
import { modelPresetErrorResponse, rejectUntrustedJsonWrite, requirePresetCwd } from "@/lib/model-preset-http";
import { ModelPresetError } from "@/lib/model-presets";
import { listModelRoles } from "@/lib/model-roles";
import { invalidateModelsCache } from "@/lib/models-cache";
import { getOmpRuntime, getSettingsForCwd } from "@/lib/omp-runtime";

/**
 * PUT /api/model-roles/order  body: { cwd?, scope, role, delta }
 *
 * `delta` is -1 (earlier in the cycle) or 1 (later). `scope: "project"` writes
 * the project's own cycle, starting from the one it inherits, and needs a `cwd`.
 */
export async function PUT(req: Request) {
  const rejected = rejectUntrustedJsonWrite(req);
  if (rejected) return rejected;
  try {
    const body = await req.json() as { cwd?: unknown; scope?: unknown; role?: unknown; delta?: unknown };
    const cwd = await requirePresetCwd(body.cwd);
    const role = typeof body.role === "string" ? body.role.trim() : "";
    if (!role) throw new ModelPresetError("role required", 400);
    if (body.delta !== -1 && body.delta !== 1) throw new ModelPresetError("delta must be -1 or 1", 400);
    if (body.scope === "project" && !cwd) throw new ModelPresetError("cwd required to write a project's cycle", 400);

    const moved = await moveCycleRole(body.scope === "project" && cwd ? { layer: "project", cwd } : { layer: "global" }, role, body.delta);
    if (!moved) throw new ModelPresetError(`${role} cannot move that way in the cycle`, 409);
    invalidateModelsCache();

    const { modelRegistry } = await getOmpRuntime();
    const response: Pick<ModelRoleSettingsResponse, "roles"> = {
      roles: listModelRoles(await getSettingsForCwd(cwd), modelRegistry.getAvailable("all")),
    };
    return Response.json(response);
  } catch (error) {
    return modelPresetErrorResponse(error);
  }
}
