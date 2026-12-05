/** Lists, adds, removes and refreshes omp plugin marketplaces through the SDK's `MarketplaceManager`; local sources must lie in the allowed file roots. */

import path from "node:path";
import { clearPluginRootsAndCaches } from "@oh-my-pi/pi-coding-agent/discovery/helpers";
import { classifySource } from "@oh-my-pi/pi-coding-agent/extensibility/plugins/marketplace";
import { expandTilde } from "@oh-my-pi/pi-utils";
import type { MarketplaceInfo, MarketplacesResponse } from "@/lib/api-types";
import { getAllowedFileRoots, isExistingFilePathAllowed } from "@/lib/file-access";
import { createMarketplaceManager } from "@/lib/omp-plugins";

// GET  /api/plugins/marketplaces -> { marketplaces }
// POST /api/plugins/marketplaces body: { action: "add", source } | { action: "remove", name } | { action: "update", name? }
// Marketplace registries are user-level, so no cwd or project trust is involved. Omitting `name` on update refreshes all.

async function respondWithMarketplaces(extra: Partial<MarketplacesResponse> = {}): Promise<Response> {
  const marketplaces: MarketplaceInfo[] = await createMarketplaceManager().listMarketplaces();
  return Response.json({ marketplaces, ...extra } satisfies MarketplacesResponse);
}

export async function GET() {
  try {
    return await respondWithMarketplaces();
  } catch (error) {
    return Response.json({ error: String(error) }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { action?: string; source?: unknown; name?: unknown } | null;
  const manager = createMarketplaceManager();
  try {
    switch (body?.action) {
      case "add": {
        if (typeof body.source !== "string" || !body.source) {
          return Response.json({ error: "source required" }, { status: 400 });
        }
        if (
          classifySource(body.source) === "local"
          && !isExistingFilePathAllowed(path.resolve(expandTilde(body.source)), await getAllowedFileRoots())
        ) {
          return Response.json({ error: "Access denied" }, { status: 403 });
        }
        const added = await manager.addMarketplace(body.source);
        clearPluginRootsAndCaches();
        return await respondWithMarketplaces({ marketplace: added });
      }
      case "remove": {
        if (typeof body.name !== "string" || !body.name) {
          return Response.json({ error: "name required" }, { status: 400 });
        }
        await manager.removeMarketplace(body.name);
        clearPluginRootsAndCaches();
        return await respondWithMarketplaces();
      }
      case "update": {
        if (body.name !== undefined && (typeof body.name !== "string" || !body.name)) {
          return Response.json({ error: "name must be a marketplace name" }, { status: 400 });
        }
        if (body.name === undefined) await manager.updateAllMarketplaces();
        else await manager.updateMarketplace(body.name);
        clearPluginRootsAndCaches();
        return await respondWithMarketplaces();
      }
      default:
        return Response.json({ error: "action must be add, remove or update" }, { status: 400 });
    }
  } catch (error) {
    // The SDK's messages describe what the caller got wrong (duplicate, unknown name, renamed catalog, bad catalog).
    return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 400 });
  }
}
