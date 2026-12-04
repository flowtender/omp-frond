/** Resolves a chat's pinned role snapshot to the models its roles run, without writing anything. */

import type { ModelRoleSettingsResponse } from "@/lib/api-types";
import { overlayChatModelRoles, parseChatModelRolesInput } from "@/lib/chat-model-roles";
import { modelPresetErrorResponse, rejectUntrustedJsonWrite, requirePresetCwd } from "@/lib/model-preset-http";
import { listModelRoles } from "@/lib/model-roles";
import { getOmpRuntime, getSettingsForCwd } from "@/lib/omp-runtime";

/**
 * POST /api/model-roles/resolve  body: { cwd?, modelRoles }
 *
 * Lays the snapshot over the settings of `cwd` the way a chat does, so the
 * browser sees the roles that chat would run on. A POST because the snapshot is
 * a body; nothing is saved.
 */
export async function POST(req: Request) {
  const rejected = rejectUntrustedJsonWrite(req);
  if (rejected) return rejected;
  try {
    const body = await req.json() as { cwd?: unknown; modelRoles?: unknown };
    const cwd = await requirePresetCwd(body.cwd);
    const chatRoles = parseChatModelRolesInput(body.modelRoles);
    const { modelRegistry } = await getOmpRuntime();
    const overlay = overlayChatModelRoles(await getSettingsForCwd(cwd), chatRoles);
    const response: Pick<ModelRoleSettingsResponse, "roles"> = { roles: listModelRoles(overlay, modelRegistry.getAvailable("all")) };
    return Response.json(response);
  } catch (error) {
    return modelPresetErrorResponse(error);
  }
}
