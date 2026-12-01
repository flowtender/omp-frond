// Finds which source files import which, so a file no reference doc names can join the area of its neighbours.
import { posix } from "node:path";

const IMPORT_SPECIFIER = [
  /\b(?:import|export)\s[^"'`;]*?\sfrom\s*["']([^"']+)["']/g,
  /\bimport\s*["']([^"']+)["']/g,
  /\bimport\(\s*["']([^"']+)["']\s*\)/g,
  /\brequire\(\s*["']([^"']+)["']\s*\)/g,
  /\bnew URL\(\s*["'](\.[^"']+)["']/g,
];
const SUFFIXES = ["", ".ts", ".tsx", ".js", "/index.ts", "/index.tsx", "/index.js"];

/** The repo path a specifier names, or undefined for a package or a file outside the set. */
function resolveSpecifier(specifier, from, files) {
  const base = specifier.startsWith("@/") ? specifier.slice(2) : specifier.startsWith(".") ? posix.join(posix.dirname(from), specifier) : undefined;
  if (base === undefined) return undefined;
  return SUFFIXES.map((suffix) => `${base}${suffix}`).find((candidate) => files.has(candidate));
}

/**
 * @param {string[]} paths repo-relative source paths
 * @param {(path: string) => string} readSource
 * @returns {Map<string, Set<string>>} each file's neighbours: the files it imports and the files that import it
 */
export function importGraph(paths, readSource) {
  const files = new Set(paths);
  const neighbours = new Map(paths.map((path) => [path, new Set()]));
  for (const path of paths) {
    const source = readSource(path);
    for (const pattern of IMPORT_SPECIFIER) {
      for (const match of source.matchAll(pattern)) {
        const target = resolveSpecifier(match[1], path, files);
        if (target === undefined || target === path) continue;
        neighbours.get(path).add(target);
        neighbours.get(target).add(path);
      }
    }
  }
  return neighbours;
}
