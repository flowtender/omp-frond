/** Maps template variables of omp's system prompt to the settings that supply them. A block links to the settings behind the variables it reads. */

/** Template variable to the omp setting (dotted path) that controls its value. */
export const PROMPT_VARIABLE_SETTINGS: Readonly<Record<string, string>> = {
  personality: "personality",
  encourageEdits: "encourageEdits",
  includeWorkspaceTree: "includeWorkspaceTree",
  model: "includeModelInPrompt",
  renderMermaid: "tui.renderMermaid",
  renderSvg: "tui.renderSvg",
  renderEmbeds: "tui.renderEmbeds",
  autoGraph: "tui.autoGraph",
  reactions: "tui.reactions",
  intentTracing: "tools.intentTracing",
  intentField: "tools.intentTracing",
  intentGuidance: "tools.intentTracing",
  secretsEnabled: "secrets.enabled",
  eagerTasks: "task.eager",
  eagerTasksAlways: "task.eager",
  delegationTier: "task.eager",
  taskBatch: "task.batch",
  ovnfs: "ovnfs.path",
  mountedCommands: "tools.commands",
  toolCommandDocs: "tools.commandDocs",
  toolListMode: "inlineToolDescriptors",
  skills: "skillful",
};

/**
 * Variables the session supplies that no setting controls: its tools, rules, internal URLs and workspace. A
 * template may read them; a block that reads only these has nothing to link to.
 */
export const RUNTIME_PROMPT_VARIABLES: readonly string[] = [
  "tools",
  "toolInfo",
  "toolInventory",
  "toolRefs",
  "rules",
  "alwaysApplyRules",
  "internalUrls",
  "internalUrlReference",
  "scoutAvailable",
  "taskIrcEnabled",
  "autoQaEnabled",
  "resultShaping",
  "browserEnabled",
  "computerEnabled",
  "subagent",
  "cwd",
  "environment",
  "contextFiles",
  "workspaceTree",
  "appendPrompt",
  "customPrompt",
];

/** The settings behind `variables`, each once, in the order the variables first appear. */
export function settingPathsOf(variables: readonly string[]): string[] {
  const paths = new Set<string>();
  for (const variable of variables) {
    const path = PROMPT_VARIABLE_SETTINGS[variable];
    if (path !== undefined) paths.add(path);
  }
  return [...paths];
}
