/** Per-agent settings: the agents omp discovers with their task.* settings, listed for a scope and written one agent's entry at a time. */

import { resolve } from "path";
import type { AgentsResponse, AgentsUpdateResponse, ModelRoleScope } from "@/lib/api-types";
import {
  agentRequestBudgetDefault,
  isAgentTextProperty,
  isDiscoveredAgent,
  listAgentAccounts,
  listAgentModelChoices,
  listAgentServiceTiers,
  listAgentSettings,
  writeAgentAccountPool,
  writeAgentEnabled,
  writeAgentSetting,
} from "@/lib/agent-settings";
import { requireAllowedCwd } from "@/lib/file-access";
import { getOmpRuntime, getSettingsForCwd } from "@/lib/omp-runtime";
import { hasJsonContentType, isApiRequestAllowed } from "@/lib/request-security";

function errorResponse(error: unknown, status: number): Response {
  const message = error instanceof Error ? error.message : String(error);
  return Response.json({ error: message }, { status: message === "Access denied" ? 403 : status });
}

// GET /api/agents?cwd=<project>&scope=global|project — every agent omp discovers for the project, with the
// settings `scope` shows, plus what the panel's pickers offer: models, stored OAuth accounts, service tiers.
export async function GET(req: Request) {
  try {
    const params = new URL(req.url).searchParams;
    const rawCwd = params.get("cwd");
    if (!rawCwd) return Response.json({ error: "cwd required to list agents" }, { status: 400 });
    const cwd = await requireAllowedCwd(resolve(rawCwd));
    const scope: ModelRoleScope = params.get("scope") === "project" ? "project" : "global";
    const { modelRegistry, authStorage } = await getOmpRuntime();
    const settings = await getSettingsForCwd(cwd);
    return Response.json({
      agents: await listAgentSettings(settings, cwd, scope),
      models: await listAgentModelChoices(modelRegistry, settings),
      accounts: listAgentAccounts(authStorage),
      serviceTiers: listAgentServiceTiers(),
      requestBudgetDefault: agentRequestBudgetDefault(settings),
    } satisfies AgentsResponse);
  } catch (error) {
    return errorResponse(error, 500);
  }
}

/**
 * PUT /api/agents  body: { cwd, scope, agent, property, value }
 *
 * Changes one agent's entry in the global config, or in the project's `.omp/config.yml` for `scope: "project"`;
 * every other agent's entry and the other layer stay as they are. `property` is `model`, `prewalk`, `prewalkAuto`,
 * `advisor`, `requestBudget`, `serviceTier` or `compactionLimit` with a text `value` (empty removes the entry), `enabled`
 * with a boolean (global only: a project's own `task.disabledAgents` would replace the global list whole), or
 * `accountPool` with `{ provider, keys }` (no keys lifts that provider's restriction). A value omp rejects answers
 * 400 with the SDK's message.
 */
export async function PUT(req: Request) {
  if (!isApiRequestAllowed(req)) return Response.json({ error: "Untrusted API request" }, { status: 403 });
  if (!hasJsonContentType(req)) return Response.json({ error: "Content-Type must be application/json" }, { status: 415 });

  try {
    const body = await req.json() as { cwd?: string; scope?: ModelRoleScope; agent?: string; property?: string; value?: unknown };
    if (!body.cwd) return Response.json({ error: "cwd required to write an agent's settings" }, { status: 400 });
    const cwd = await requireAllowedCwd(resolve(body.cwd));
    const scope: ModelRoleScope = body.scope === "project" ? "project" : "global";
    if (typeof body.agent !== "string" || body.agent === "" || !(await isDiscoveredAgent(cwd, body.agent))) {
      return Response.json({ error: "Unknown agent" }, { status: 400 });
    }

    const { settings: shared } = await getOmpRuntime();
    const project = scope === "project" ? cwd : undefined;
    const { property, value } = body;
    if (property === "enabled") {
      if (project) return Response.json({ error: "Whether an agent is enabled is saved globally: a project's own list would replace the global one" }, { status: 400 });
      if (typeof value !== "boolean") return Response.json({ error: "value must be true or false" }, { status: 400 });
      await writeAgentEnabled(shared, body.agent, value);
    } else if (property === "accountPool") {
      const pool = value as { provider?: unknown; keys?: unknown } | undefined;
      if (typeof pool?.provider !== "string" || pool.provider === "" || !Array.isArray(pool.keys) || pool.keys.some((key) => typeof key !== "string")) {
        return Response.json({ error: "value must be { provider, keys } with a list of identity keys" }, { status: 400 });
      }
      await writeAgentAccountPool(shared, project, body.agent, pool.provider, pool.keys as string[]);
    } else if (isAgentTextProperty(property)) {
      if (typeof value !== "string") return Response.json({ error: "value must be text" }, { status: 400 });
      await writeAgentSetting(shared, project, body.agent, property, value);
    } else {
      return Response.json({ error: "Unknown property" }, { status: 400 });
    }

    return Response.json({ agents: await listAgentSettings(await getSettingsForCwd(cwd), cwd, scope) } satisfies AgentsUpdateResponse);
  } catch (error) {
    return errorResponse(error, 400);
  }
}
