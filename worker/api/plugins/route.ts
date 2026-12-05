/** Serves the omp plugin inventory and standalone extensions, and switches, installs, uninstalls and upgrades plugins. */

import { existsSync, readdirSync, realpathSync, statSync, type Dirent } from "fs";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";
import { getAgentDir } from "@oh-my-pi/pi-utils";
import { PluginManager } from "@oh-my-pi/pi-coding-agent/extensibility/plugins";
import { resolveAgentDir } from "@/bin/web-auth-store";
import { getAllowedFileRoots, isExistingFilePathAllowed } from "@/lib/file-access";
import { hasJsonContentType, isApiRequestAllowed } from "@/lib/request-security";
import { getProjectTrustStatus } from "@/lib/project-trust";
import { canonicalExtensionPath, describeExtension, listExtensionFiles, readExtensionSource } from "@/lib/extension-source";
import { clearPluginCaches, readInstalledPlugins, setPluginEnabled } from "@/lib/omp-plugins";
import { projectConfigDirs, projectSettingsCandidates } from "@/lib/plugin-package-settings";
import {
  createProjectExtensionOverride,
  extensionDisabledId,
  readExtensionSettings,
  removeProjectExtensionOverride,
  setExtensionDisabled,
} from "@/lib/extension-disabled-settings";
import type {
  PluginScope,
  PluginStandaloneExtensionInfo,
  ProjectTrustStatus,
  PluginsResponse,
  PluginUpgradeResult,
} from "@/lib/api-types";

type PluginAction = "install" | "uninstall" | "upgrade" | "disable" | "enable" | "override-extensions" | "use-global-extensions";

/** The actions on npm and git plugins, which omp installs for the user only. */
const PACKAGE_ACTIONS: Partial<Record<PluginAction, true>> = { install: true, uninstall: true, upgrade: true };

const EXTENSION_FILE = /\.(ts|js)$/;

/**
 * Whether this request may read and change the project scope's plugins.
 *
 * omp-frond's session trust gate looks at code-bearing folders (`.omp/tools`,
 * `.mcp.json`, …) and lets a folder that only ships a `settings.json` through.
 * A folder that configures plugins needs an explicit decision first: switching
 * a plugin in a folder the user never trusted would make the panel a remote
 * editor of project configuration.
 */
function projectPluginsTrusted(cwd: string, status: ProjectTrustStatus): boolean {
  if (!status.trusted) return false;
  if (status.decision === true) return true;
  return !projectSettingsCandidates(cwd).some((candidate) => existsSync(candidate));
}

const UNTRUSTED_PROJECT_ERROR = "Project resources must be trusted before modifying project plugins";
const NOT_INSTALLED_ERROR = "Plugin is not installed";
const PROJECT_OVERRIDE_READ_ONLY_ERROR =
  "A project override of an npm plugin is read-only: omp has no writer for .omp/plugin-overrides.json";
const PACKAGE_USER_ONLY_ERROR = "npm and git plugins install for the user only";

function readDirEntriesSafe(dir: string): Dirent[] {
  try {
    return readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

/** `path` under `baseDir`, forward-slashed; the absolute path when it is outside. */
function relativePathFrom(baseDir: string, path: string): string {
  const rel = relative(baseDir, path);
  return rel && !rel.startsWith("..") ? rel.split(sep).join("/") : path;
}

function canonicalPath(path: string): string | undefined {
  try {
    return realpathSync.native(path);
  } catch {
    return undefined;
  }
}

/** Extensions a package folder declares in its `omp`/`pi` manifest. */
function declaredPackageExtensions(packageDir: string): string[] {
  const text = readExtensionSource(packageDir, join(packageDir, "package.json"));
  if (text === undefined) return [];
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return [];
    const manifest = "omp" in parsed ? parsed.omp : "pi" in parsed ? parsed.pi : parsed;
    if (typeof manifest !== "object" || manifest === null || !("extensions" in manifest)) return [];
    if (!Array.isArray(manifest.extensions)) return [];
    return manifest.extensions
      .filter((item): item is string => typeof item === "string")
      .map((item) => resolve(packageDir, item))
      .filter((item) => canonicalExtensionPath(packageDir, item) && statSync(item, { throwIfNoEntry: false })?.isFile());
  } catch {
    return [];
  }
}

/**
 * The modules of one `extensions/` folder, following omp's own discovery
 * (`discovery/helpers.ts`): top-level `*.ts`/`*.js` files, otherwise a
 * subdirectory's declared extensions or its `index.ts`/`index.js`.
 */
function discoverExtensionModulePaths(extensionsDir: string): string[] {
  const root = canonicalExtensionPath(extensionsDir, extensionsDir);
  if (!root) return [];
  const found: string[] = [];
  for (const entry of readDirEntriesSafe(root)) {
    if (entry.name.startsWith(".")) continue;
    const entryPath = join(root, entry.name);
    if (entry.isFile()) {
      if (EXTENSION_FILE.test(entry.name)) found.push(entryPath);
      continue;
    }
    if (!entry.isDirectory() || !canonicalExtensionPath(root, entryPath)) continue;
    const declared = declaredPackageExtensions(entryPath);
    if (declared.length > 0) {
      found.push(...declared);
      continue;
    }
    for (const indexName of ["index.ts", "index.js"]) {
      const indexPath = join(entryPath, indexName);
      if (canonicalExtensionPath(entryPath, indexPath) && statSync(indexPath, { throwIfNoEntry: false })?.isFile()) {
        found.push(indexPath);
        break;
      }
    }
  }
  return found;
}

/** omp's extension id from its path: the folder of an index module, else the stem. */
function extensionNameFromPath(extensionPath: string): string {
  const file = basename(extensionPath);
  if (file === "index.ts" || file === "index.js") return basename(dirname(extensionPath));
  const ext = extname(file);
  return ext && ext !== file ? file.slice(0, -ext.length) : file;
}

function* standaloneExtensionEntries(baseDir: string, scope: PluginScope) {
  const base = canonicalPath(baseDir);
  if (!base) return;
  const configDirs = scope === "global" ? [base] : projectConfigDirs(base);
  for (const configDir of configDirs) {
    const extensionsDir = join(configDir, "extensions");
    for (const path of discoverExtensionModulePaths(extensionsDir)) {
      yield { configDir, extensionsDir, path, name: extensionNameFromPath(path) };
    }
  }
}

/** List the modules in the agent home and, when trusted, the project's own extension directories. */
function collectStandaloneExtensions(agentDir: string, cwd: string, projectLoaded: boolean, disabledIds: Set<string>): PluginStandaloneExtensionInfo[] {
  const byPath = new Map<string, PluginStandaloneExtensionInfo>();
  const collect = (baseDir: string, scope: PluginScope) => {
    for (const { configDir, extensionsDir, path, name } of standaloneExtensionEntries(baseDir, scope)) {
      if (byPath.has(path)) continue;
      const source = listExtensionFiles(extensionsDir, path);
      if (!source) continue;
      byPath.set(path, {
        kind: "extension",
        name,
        path,
        relativePath: relativePathFrom(configDir, path),
        scope,
        enabled: !disabledIds.has(extensionDisabledId(name)),
        files: source.files,
        ...describeExtension(source.root, source.files),
      });
    }
  };
  collect(agentDir, "global");
  if (projectLoaded) collect(cwd, "project");
  return [...byPath.values()];
}

export async function readStandaloneExtensionSource(cwd: string, scope: PluginScope, extensionPath: string, file: string) {
  if (scope === "project" && !(await getProjectTrustStatus(cwd, resolveAgentDir())).trusted) return undefined;
  const baseDir = scope === "global" ? getAgentDir() : cwd;
  for (const entry of standaloneExtensionEntries(baseDir, scope)) {
    if (entry.path !== extensionPath) continue;
    const source = listExtensionFiles(entry.extensionsDir, entry.path);
    const listed = source?.files.find((item) => item.relativePath === file);
    return source && listed ? { text: readExtensionSource(source.root, listed.path) } : undefined;
  }
  return undefined;
}

async function readPlugins(cwd: string): Promise<PluginsResponse> {
  const projectTrust = await getProjectTrustStatus(cwd, resolveAgentDir());
  const [{ plugins }, extensionSettings] = await Promise.all([
    readInstalledPlugins(cwd, { projectTrusted: projectPluginsTrusted(cwd, projectTrust) }),
    readExtensionSettings(cwd),
  ]);
  return {
    plugins,
    standaloneExtensions: collectStandaloneExtensions(getAgentDir(), cwd, projectTrust.trusted, extensionSettings.disabledIds),
    projectResourcesLoaded: projectTrust.trusted,
    extensionSettings: {
      layer: extensionSettings.layer,
      path: extensionSettings.path,
    },
  };
}

function readScope(scope: unknown): PluginScope {
  return scope === "project" ? "project" : "global";
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const cwd = searchParams.get("cwd");
  if (!cwd) return Response.json({ error: "cwd required" }, { status: 400 });

  try {
    const allowedRoots = await getAllowedFileRoots();
    if (!isExistingFilePathAllowed(cwd, allowedRoots)) {
      return Response.json({ error: "Access denied" }, { status: 403 });
    }
    return Response.json(await readPlugins(cwd));
  } catch (error) {
    return Response.json({ error: String(error) }, { status: 500 });
  }
}

// POST /api/plugins body: { action, source?, scope?, extension?, cwd }
// enable/disable switch the plugin named by `source`: a marketplace id in `scope`
// (`global` is the user registry), or an npm plugin globally. With `extension` they
// switch a standalone extension module instead. install/uninstall/upgrade act on npm and
// git plugins as `omp plugin install|uninstall|upgrade` do, user scope only: `source` is
// the install spec, or the plugin name for the other two.
export async function POST(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return Response.json({ error: "Untrusted API request" }, { status: 403 });
  }
  if (!hasJsonContentType(req)) {
    return Response.json({ error: "Content-Type must be application/json" }, { status: 415 });
  }

  try {
    const body = await req.json() as {
      action?: PluginAction;
      source?: string;
      scope?: PluginScope;
      /** Name of a standalone extension module; enable/disable then act on it, not a plugin. */
      extension?: string;
      cwd?: string;
    };
    if (!body.cwd) return Response.json({ error: "cwd required" }, { status: 400 });
    if (!body.action) return Response.json({ error: "action required" }, { status: 400 });
    const allowedRoots = await getAllowedFileRoots();
    if (!isExistingFilePathAllowed(body.cwd, allowedRoots)) {
      return Response.json({ error: "Access denied" }, { status: 403 });
    }

    const projectTrust = await getProjectTrustStatus(body.cwd, resolveAgentDir());
    const canEditProjectPlugins = projectPluginsTrusted(body.cwd, projectTrust);

    if (body.action === "override-extensions" || body.action === "use-global-extensions") {
      if (!canEditProjectPlugins) return Response.json({ error: UNTRUSTED_PROJECT_ERROR }, { status: 403 });
      const current = await readExtensionSettings(body.cwd);
      if (body.action === "use-global-extensions") {
        await removeProjectExtensionOverride(body.cwd);
      } else if (current.layer === "project") {
        return Response.json({ error: "This project already has its own extension list" }, { status: 409 });
      } else {
        await createProjectExtensionOverride(body.cwd, current.disabledIds);
      }
      return Response.json(await readPlugins(body.cwd));
    }

    if ((body.action === "disable" || body.action === "enable") && body.extension) {
      const known = (await readPlugins(body.cwd)).standaloneExtensions
        .some((extension) => extension.name === body.extension && extension.scope === readScope(body.scope));
      if (!known) return Response.json({ error: "Extension not found" }, { status: 404 });
      // The toggle edits the layer omp applies here, whichever folder the module sits in.
      const { layer } = await readExtensionSettings(body.cwd);
      if (layer === "project" && !canEditProjectPlugins) {
        return Response.json({ error: UNTRUSTED_PROJECT_ERROR }, { status: 403 });
      }
      await setExtensionDisabled(body.cwd, layer, body.extension, body.action === "disable");
      return Response.json(await readPlugins(body.cwd));
    }

    if (PACKAGE_ACTIONS[body.action] && body.scope === "project") {
      return Response.json({ error: PACKAGE_USER_ONLY_ERROR }, { status: 400 });
    }

    const scope = readScope(body.scope);
    if (scope === "project" && !canEditProjectPlugins) {
      return Response.json({ error: UNTRUSTED_PROJECT_ERROR }, { status: 403 });
    }

    const source = body.source?.trim();
    const manager = new PluginManager(body.cwd);
    let upgrade: PluginUpgradeResult | undefined;

    // The SDK's plugin managers do not drop its cached plugin roots, so every change clears them,
    // and the response below is read afterwards.
    try {
      if (PACKAGE_ACTIONS[body.action]) {
        if (!source) return Response.json({ error: "source required" }, { status: 400 });
        if (body.action === "install") {
          await manager.install(source);
        } else if (body.action === "uninstall") {
          await manager.uninstall(source);
        } else {
          try {
            await manager.validateUpgrade(source);
          } catch (error) {
            return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 400 });
          }
          const { from, plugin, changed } = await manager.upgrade(source);
          upgrade = { from: from ?? "", to: plugin.version, changed };
        }
      } else if (body.action === "disable" || body.action === "enable") {
        if (!source) return Response.json({ error: "source required" }, { status: 400 });
        const registryScope = scope === "project" ? "project" : "user";
        const { plugins } = await readInstalledPlugins(body.cwd, { projectTrusted: canEditProjectPlugins });
        const isMarketplaceId = plugins.some((plugin) => plugin.kind === "marketplace" && plugin.id === source);
        if (isMarketplaceId) {
          const inScope = plugins.some((plugin) => plugin.kind === "marketplace" && plugin.id === source && plugin.scope === registryScope);
          if (!inScope) return Response.json({ error: NOT_INSTALLED_ERROR }, { status: 404 });
        } else if (!plugins.some((plugin) => plugin.kind === "npm" && plugin.name === source)) {
          return Response.json({ error: NOT_INSTALLED_ERROR }, { status: 404 });
        } else if (scope === "project") {
          return Response.json({ error: PROJECT_OVERRIDE_READ_ONLY_ERROR }, { status: 409 });
        }
        await setPluginEnabled(body.cwd, {
          name: source,
          enabled: body.action === "enable",
          scope: registryScope,
          projectTrusted: canEditProjectPlugins,
        });
      } else {
        return Response.json({ error: `Unsupported action: ${body.action}` }, { status: 400 });
      }
    } finally {
      await clearPluginCaches(body.cwd);
    }

    const plugins = await readPlugins(body.cwd);
    return Response.json(upgrade ? { ...plugins, upgrade } : plugins);
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}
