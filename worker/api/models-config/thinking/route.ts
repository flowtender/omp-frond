/** GET the thinking mode and levels omp's catalog resolves for a model id on an API. */

import { resolveCatalogThinking } from "@/lib/model-catalog-thinking";
import { isApiRequestAllowed } from "@/lib/request-security";

const MAX_PARAM_LENGTH = 200;

export async function GET(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return Response.json({ error: "Untrusted API request" }, { status: 403 });
  }
  const params = new URL(req.url).searchParams;
  const id = (params.get("id") ?? "").trim().slice(0, MAX_PARAM_LENGTH);
  const api = (params.get("api") ?? "").trim().slice(0, MAX_PARAM_LENGTH);
  if (!id || !api) return Response.json({ error: "id and api are required" }, { status: 400 });
  const provider = (params.get("provider") ?? "").trim().slice(0, MAX_PARAM_LENGTH);
  try {
    return Response.json({ thinking: resolveCatalogThinking(provider, id, api) });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}
