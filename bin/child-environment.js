"use strict";

/**
 * Removes the host's own configuration variables from environments that processes started for a project inherit.
 *
 * Plain CommonJS because the launcher uses it to build the SDK worker's environment before Bun is resolved;
 * `lib/` and `worker/` import the same module.
 */

const HOST_VARIABLES = ["PORT", "NODE_ENV", "OMP_FROND_PASSWORD"];
const HOST_VARIABLE_PREFIXES = ["NEXT_"];

/**
 * Copy of `base` without the host's own configuration variables.
 * @param {NodeJS.ProcessEnv} base
 * @param {NodeJS.Platform} [platform] Windows compares names case-insensitively.
 * @returns {NodeJS.ProcessEnv}
 */
function sanitizeProjectCommandEnvironment(base, platform = process.platform) {
  const env = { ...base };
  for (const name of Object.keys(env)) {
    const key = platform === "win32" ? name.toUpperCase() : name;
    if (HOST_VARIABLES.includes(key) || HOST_VARIABLE_PREFIXES.some((prefix) => key.startsWith(prefix))) delete env[name];
  }
  return env;
}

/**
 * Git diagnostics are parsed in English, including worktree removal errors.
 * @param {NodeJS.ProcessEnv} [base]
 * @returns {NodeJS.ProcessEnv}
 */
function projectGitEnvironment(base = process.env) {
  const env = sanitizeProjectCommandEnvironment(base);
  env.LC_ALL = "C";
  return env;
}

module.exports = { sanitizeProjectCommandEnvironment, projectGitEnvironment };
