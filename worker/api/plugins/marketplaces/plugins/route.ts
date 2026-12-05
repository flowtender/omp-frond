/**
 * Browses marketplace catalogs and previews, installs, upgrades and removes marketplace plugins through the SDK's `MarketplaceManager`.
 * The manager clears the SDK's plugin caches itself after each change, so the route does not.
 */

import { resolveOrDefaultProjectRegistryPath } from "@oh-my-pi/pi-coding-agent/discovery/helpers";
import type { MarketplacePluginEntry } from "@oh-my-pi/pi-coding-agent/extensibility/plugins/marketplace";
import { resolveAgentDir } from "@/bin/web-auth-store";
import type {
  InstalledPluginsResponse,
  MarketplaceInstallPreviewResponse,
  MarketplacePluginInfo,
  MarketplacePluginsResponse,
  MarketplaceUpgradePreviewResponse,
} from "@/lib/api-types";
import { getAllowedFileRoots, isExistingFilePathAllowed } from "@/lib/file-access";
import { createMarketplaceManager, readInstalledPlugins } from "@/lib/omp-plugins";
import { getProjectTrustStatus } from "@/lib/project-trust";
import { projectPluginsTrusted } from "@/lib/project-plugin-trust";
import { hasJsonContentType, isApiRequestAllowed } from "@/lib/request-security";

type RegistryScope = "user" | "project";

interface PluginsRequest {
  action?: string;
  cwd?: unknown;
  /** The catalog plugin to preview or install. */
  name?: unknown;
  marketplace?: unknown;
  /** The installed plugin, `name@marketplace`, to preview an upgrade of, upgrade or uninstall. */
  id?: unknown;
  scope?: unknown;
  force?: unknown;
}

const UNTRUSTED_PROJECT_ERROR = "Project resources must be trusted before modifying project plugins";

// GET  /api/plugins/marketplaces/plugins?cwd=<project>&marketplace=<name>
//   -> { plugins, versions, updates }: the catalog's plugins (every marketplace's when `marketplace` is omitted, though an
//   entry does not name its marketplace), and every installed plugin's version beside the catalog's (`versions`) with the
//   rows that are upgrades (`updates`).
// POST /api/plugins/marketplaces/plugins body: { cwd, action, scope?, ... }
//   action "preview-install" | "install": { name, marketplace, force? }; "install" answers the plugin inventory.
//   action "preview-upgrade" | "upgrade": { id }; "upgrade" answers the inventory, "preview-upgrade" what it would reinstall.
//   action "uninstall": { id }; answers the inventory.
// `scope` is the SDK's registry scope, "user" (the default for an install) or "project". The project registry is only
// opened for a trusted project, so an untrusted project's plugins stay out of reach; "project" there answers 403.

function catalogPlugin(entry: MarketplacePluginEntry): MarketplacePluginInfo {
  const { name, source, description, version, author, homepage, repository, license, keywords, category, tags } = entry;
  return { name, source, description, version, author, homepage, repository, license, keywords, category, tags };
}

/** The manager over the user registry, plus the project's when the project's plugins are trusted. */
async function openManager(cwd: string) {
  const projectTrusted = projectPluginsTrusted(cwd, await getProjectTrustStatus(cwd, resolveAgentDir()));
  const manager = createMarketplaceManager(projectTrusted ? await resolveOrDefaultProjectRegistryPath(cwd) : undefined);
  return { manager, projectTrusted };
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const cwd = params.get("cwd");
  if (!cwd) return Response.json({ error: "cwd required" }, { status: 400 });
  try {
    if (!isExistingFilePathAllowed(cwd, await getAllowedFileRoots())) return Response.json({ error: "Access denied" }, { status: 403 });
    const { manager } = await openManager(cwd);
    const [plugins, versions, updates] = await Promise.all([
      manager.listAvailablePlugins(params.get("marketplace") ?? undefined),
      manager.listCatalogVersions(),
      manager.checkForUpdates(),
    ]);
    return Response.json({ plugins: plugins.map(catalogPlugin), versions, updates } satisfies MarketplacePluginsResponse);
  } catch (error) {
    // The SDK's messages say what the caller got wrong (unknown marketplace, missing or invalid catalog).
    return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 400 });
  }
}

export async function POST(req: Request) {
  if (!isApiRequestAllowed(req)) return Response.json({ error: "Untrusted API request" }, { status: 403 });
  if (!hasJsonContentType(req)) return Response.json({ error: "Content-Type must be application/json" }, { status: 415 });

  const body = (await req.json().catch(() => null)) as PluginsRequest | null;
  const cwd = text(body?.cwd);
  if (!body || !cwd) return Response.json({ error: "cwd required" }, { status: 400 });
  if (body.scope !== undefined && body.scope !== "user" && body.scope !== "project") {
    return Response.json({ error: "scope must be user or project" }, { status: 400 });
  }
  const scope: RegistryScope | undefined = body.scope;
  const name = text(body.name);
  const marketplace = text(body.marketplace);
  const id = text(body.id);

  try {
    if (!isExistingFilePathAllowed(cwd, await getAllowedFileRoots())) return Response.json({ error: "Access denied" }, { status: 403 });
    const { manager, projectTrusted } = await openManager(cwd);
    if (scope === "project" && !projectTrusted) return Response.json({ error: UNTRUSTED_PROJECT_ERROR }, { status: 403 });
    const inventory = async () => Response.json(await readInstalledPlugins(cwd, { projectTrusted }) satisfies InstalledPluginsResponse);

    switch (body.action) {
      case "preview-install":
      case "install": {
        if (!name || !marketplace) return Response.json({ error: "name and marketplace required" }, { status: 400 });
        const options = { scope, force: body.force === true };
        if (body.action === "preview-install") {
          await manager.validateInstallPlugin(name, marketplace, options);
          return Response.json({ valid: true } satisfies MarketplaceInstallPreviewResponse);
        }
        await manager.installPlugin(name, marketplace, options);
        return await inventory();
      }
      case "preview-upgrade":
        if (!id) return Response.json({ error: "id required" }, { status: 400 });
        return Response.json({ upgrades: await manager.previewUpgradePlugin(id, scope) } satisfies MarketplaceUpgradePreviewResponse);
      case "upgrade":
        if (!id) return Response.json({ error: "id required" }, { status: 400 });
        await manager.upgradePlugin(id, scope);
        return await inventory();
      case "uninstall":
        if (!id) return Response.json({ error: "id required" }, { status: 400 });
        await manager.uninstallPlugin(id, scope);
        return await inventory();
      default:
        return Response.json({ error: "action must be preview-install, install, preview-upgrade, upgrade or uninstall" }, { status: 400 });
    }
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 400 });
  }
}
