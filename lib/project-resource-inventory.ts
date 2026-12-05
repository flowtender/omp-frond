/** Lists the project's tools, extensions, plugin installs, hooks, MCP configs, account policies and template paths that need a trust decision. A link that points outside the checkout is listed but never read. */

import { lstatSync, readdirSync, realpathSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { expandTilde } from "@oh-my-pi/pi-utils";
import { parse as parseYaml } from "yaml";
import type { ProjectExecutableResource } from "./api-types";
import { isExistingPathWithinRoots, isPathWithinRoots } from "./path-security";
import { readRegularFileText } from "./regular-file";

const CONFIG_DIRS = [".omp", ".pi", ".claude", ".agents", ".codex"];
const MODULE = /\.(?:[cm]?ts|[cm]?js)$/;
const HOOK = /\.(?:[cm]?ts|[cm]?js|sh|bash|py|ps1|cmd|bat)$/;
const MCP_FILES = [
  "mcp.json", ".mcp.json", ".omp/mcp.json", ".omp/.mcp.json", ".pi/mcp.json",
  ".claude/mcp.json", ".claude/.mcp.json", ".cursor/mcp.json", ".vscode/mcp.json",
  ".windsurf/mcp_config.json",
];
const MAX_CONFIG_BYTES = 1024 * 1024;

function missing(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException).code;
  return code === "ENOENT" || code === "ENOTDIR";
}

/** Only inspect metadata or parse inert configuration. A link out of the checkout is listed, never read. `agentDir` is the one place outside the checkout a project may name a prompt template. */
export function listProjectExecutableResources(cwd: string, checkoutRoot: string, agentDir: string): ProjectExecutableResource[] {
  const resources: ProjectExecutableResource[] = [];
  const roots = new Set([checkoutRoot]);
  const templateRoots = new Set([checkoutRoot, agentDir]);
  const add = (kind: ProjectExecutableResource["kind"], path: string) => {
    resources.push({ kind, path: relative(checkoutRoot, path) });
  };

  function target(kind: ProjectExecutableResource["kind"], path: string): string | undefined {
    try {
      const actual = realpathSync(path);
      if (isPathWithinRoots(actual, roots)) return actual;
      add(kind, path);
    } catch (error) {
      if (!missing(error) || lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) add(kind, path);
    }
  }

  function modules(kind: "tool" | "extension" | "hook", path: string, packages = false): void {
    const realPath = target(kind, path);
    if (!realPath) return;
    try {
      for (const entry of readdirSync(realPath, { withFileTypes: true })) {
        if (entry.name.startsWith(".")) continue;
        const entryPath = join(path, entry.name);
        const name = entry.name;
        if (!entry.isDirectory() && (kind === "hook" ? HOOK : MODULE).test(name) && !name.endsWith(".d.ts")) {
          if (entry.isFile() || entry.isSymbolicLink()) add(kind, entryPath);
        } else if (packages && (entry.isDirectory() || entry.isSymbolicLink())) {
          const index = join(entryPath, "index.ts");
          const realIndex = target(kind, index);
          if (realIndex && statSync(realIndex).isFile()) add(kind, index);
        }
      }
    } catch (error) {
      if (!missing(error)) add(kind, path);
    }
  }

  /** Lists `path` itself when it holds an entry that is not hidden; the SDK decides which entries are plugins. */
  function populatedDirectory(kind: ProjectExecutableResource["kind"], path: string): void {
    const realPath = target(kind, path);
    if (!realPath) return;
    try {
      if (readdirSync(realPath).some((name) => !name.startsWith("."))) add(kind, path);
    } catch (error) {
      if (!missing(error)) add(kind, path);
    }
  }

  /** omp reads `systemPromptTemplates` paths as absolute or `~/`; a path not provably inside `templateRoots` (missing, `..`, escaping link) counts as outside. */
  function namesTemplateOutsideRoots(data: Record<string, unknown>): boolean {
    const templates = data.systemPromptTemplates;
    if (templates === null || typeof templates !== "object" || Array.isArray(templates)) return false;
    return Object.values(templates).some((path) => typeof path !== "string" || !isExistingPathWithinRoots(expandTilde(path), templateRoots));
  }

  /** A project's `auth.accountPolicies` or `task.agentAccountPools` picks which provider account and credentials a chat or subagent uses; omp reads each from the nested or the dotted key. */
  function namesAccountSelection(data: Record<string, unknown>): boolean {
    const section = (name: string): Record<string, unknown> => {
      const value = data[name];
      return value !== null && typeof value === "object" ? value as Record<string, unknown> : {};
    };
    const hasPolicies = [section("auth").accountPolicies, data["auth.accountPolicies"]].some((policies) => Array.isArray(policies) && policies.length > 0);
    const hasPools = [section("task").agentAccountPools, data["task.agentAccountPools"]].some(
      (pools) => pools !== null && typeof pools === "object" && !Array.isArray(pools) && Object.keys(pools).length > 0,
    );
    return hasPolicies || hasPools;
  }

  /** omp reads an LSP file as `{ servers }` or as the bare server map (minus `idleTimeoutMs`), a DAP file as `{ adapters }` or the bare adapter map; either defines or overrides a server whose command omp then starts. */
  function namesServers(data: Record<string, unknown>, kind: "lsp" | "dap"): boolean {
    const wrapper = kind === "lsp" ? data.servers : data.adapters;
    const entries = wrapper !== null && typeof wrapper === "object" && !Array.isArray(wrapper) ? wrapper : data;
    return Object.keys(entries).some((key) => key !== "idleTimeoutMs" || entries !== data);
  }

  function config(
    path: string,
    kind: ProjectExecutableResource["kind"],
    keys: readonly string[],
    yaml = false,
    extra?: (data: Record<string, unknown>) => boolean,
  ): void {
    const realPath = target(kind, path);
    if (!realPath) return;
    try {
      const text = readRegularFileText(realPath, MAX_CONFIG_BYTES, { noFollow: true });
      if (text === undefined) return;
      const data: Record<string, unknown> | null = yaml ? parseYaml(text) : JSON.parse(text);
      if (data === null || typeof data !== "object") return;
      const hasEntries = (value: unknown) => value != null && typeof value === "object" && Object.keys(value).length > 0;
      const vscode = data.mcp as { servers?: unknown } | undefined;
      if (keys.some((key) => hasEntries(data[key])) ||
        (kind === "mcp" && hasEntries(vscode?.servers)) || extra?.(data)) add(kind, path);
    } catch {
      // Unknown or malformed executable configuration does not imply permission to load it.
      add(kind, path);
    }
  }

  for (let dir = cwd; isPathWithinRoots(dir, roots); dir = dirname(dir)) {
    for (const base of CONFIG_DIRS) {
      const root = join(dir, base);
      modules("tool", join(root, "tools"), true);
      modules("extension", join(root, "extensions"), true);
      const hooks = join(root, "hooks");
      modules("hook", hooks);
      modules("hook", join(hooks, "pre"));
      modules("hook", join(hooks, "post"));
      config(join(root, "hooks.json"), "hook", ["hooks"]);
    }
    config(join(dir, ".omp", "config.yml"), "extension", ["extensions"], true);
    config(join(dir, ".omp", "config.yaml"), "extension", ["extensions"], true);
    config(join(dir, ".omp", "config.yml"), "template", [], true, namesTemplateOutsideRoots);
    config(join(dir, ".omp", "config.yml"), "accountPolicies", [], true, namesAccountSelection);
    config(join(dir, ".omp", "settings.json"), "template", [], false, namesTemplateOutsideRoots);
    config(join(dir, ".omp", "settings.json"), "accountPolicies", [], false, namesAccountSelection);
    // The SDK loads a project's plugins from `.omp/plugins` (marketplace installs, npm-layout packages) and adjusts them with `.omp/plugin-overrides.json`.
    config(join(dir, ".omp", "plugins", "installed_plugins.json"), "extension", ["plugins"]);
    populatedDirectory("extension", join(dir, ".omp", "plugins", "node_modules"));
    config(join(dir, ".omp", "plugin-overrides.json"), "extension", ["disabled", "features", "settings"]);
    for (const base of [".omp", ".pi", ".claude"]) {
      const path = join(dir, base, "settings.json");
      config(path, "extension", ["extensions"]);
      config(path, "hook", ["hooks"]);
    }
    // omp reads `lsp.*` and `dap.*` only at the session's working directory and its `.omp` folder; a configured server or adapter `command` runs on the first lsp or debug call.
    if (dir === cwd) {
      for (const base of ["", ".omp"]) {
        for (const name of ["lsp", "dap"] as const) {
          for (const prefix of ["", "."]) {
            for (const [ext, yaml] of [["json", false], ["yaml", true], ["yml", true]] as const) {
              config(join(dir, base, `${prefix}${name}.${ext}`), name, [], yaml, (data) => namesServers(data, name));
            }
          }
        }
      }
    }
    for (const file of MCP_FILES) config(join(dir, file), "mcp", ["mcpServers", "servers"]);
    config(join(dir, ".gemini", "settings.json"), "mcp", ["mcpServers"]);
    if (dir === checkoutRoot || dirname(dir) === dir) break;
  }
  return resources.sort((a, b) => a.path.localeCompare(b.path) || a.kind.localeCompare(b.kind));
}
