#!/usr/bin/env bun
// Checks the markdown documentation for drift. Independent of lint: run `bun run docs:check`.
//
// Rules (each problem names its rule):
//   broken-link      a relative markdown link names a file, directory or heading that does not exist
//   orphan-doc       a file under docs/ (outside docs/adr/) that no other markdown file links to
//   unindexed-adr    a file in docs/adr/ that docs/adr/README.md does not link to
//   missing-path     a current doc names a repo path that does not exist
//   missing-symbol   a current doc names a globalThis.__symbol that no source file mentions
//   missing-script   a current doc names `bun run <script>` and package.json has no such script
//   volatile-ref     a current doc cites a line number or an issue number
//   missing-header   a source file under app/, worker/, bin/, lib/, components/ or hooks/ opens with code instead of a header comment
//   stale-file-map   docs/reference/file-map.md or a page under docs/reference/file-map/ differs from what `bun run docs:map` generates
//   stale-sdk-parity docs/sdk-parity.md differs from what `bun run docs:parity` generates
//
// "Current docs" are AGENTS.md, architecture.md, CONTEXT.md and docs/reference/.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { posix } from "node:path";
import { buildFileMap, stalePages } from "./generate-file-map.mjs";
import { SDK_PARITY_DOC, buildSdkParity, isSdkParityStale } from "./generate-sdk-parity.mjs";

const IGNORED_PREFIXES = [".claude/", ".gitnexus/", ".omp/", "public/", "node_modules/", "src-tauri/"];
const CURRENT_DOC = /^(?:AGENTS\.md|architecture\.md|CONTEXT\.md|docs\/reference\/.+\.md)$/;
const SOURCE_DIRS = ["app", "lib", "worker", "bin", "components", "hooks"];
const REPO_PATH = /(?<![\w./~@-])((?:app|lib|components|hooks|bin|scripts|worker|docs|public|src-tauri)\/[\w@.[\]/-]*[\w\]/])/g;
const INLINE_LINK = /!?\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;
const REFERENCE_LINK = /^\s{0,3}\[[^\]]+\]:\s*<?(\S+?)>?(?:\s+["'(].*)?$/;
const VOLATILE_REF = /\(#\d+\)|\bissues? #\d+|\w\.(?:ts|tsx|mjs|js|cjs):\d+/;

/** `[docs/adr/]` captures a closing bracket that belongs to the markdown link text, not to a `[id]` route segment. */
function withoutUnpairedBracket(path) {
  const closing = path.split("]").length - 1;
  const opening = path.split("[").length - 1;
  return closing > opening ? path.replace(/\]+$/, "") : path;
}

/** GitHub's heading anchor: lowercase, punctuation dropped, spaces to hyphens. */
export function slugify(heading) {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N} _-]/gu, "")
    .replace(/ /g, "-");
}

/** Lines of a markdown file with their fence state; fence markers themselves count as fenced. */
function scanLines(text) {
  let fence = null;
  return text.split("\n").map((line, index) => {
    const marker = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    let fenced = fence !== null;
    if (marker && fence === null) {
      fence = marker[0];
      fenced = true;
    } else if (marker && marker[0] === fence) {
      fence = null;
      fenced = true;
    }
    return { number: index + 1, text: line, fenced };
  });
}

export function headingAnchors(text) {
  const seen = new Map();
  const anchors = new Set();
  for (const { text: line, fenced } of scanLines(text)) {
    if (fenced) continue;
    const heading = /^#{1,6}\s+(.*?)\s*#*\s*$/.exec(line)?.[1];
    if (heading === undefined) continue;
    const slug = slugify(heading);
    const count = seen.get(slug) ?? 0;
    seen.set(slug, count + 1);
    anchors.add(count === 0 ? slug : `${slug}-${count}`);
  }
  return anchors;
}

function linksOf(text) {
  const links = [];
  for (const { number, text: line, fenced } of scanLines(text)) {
    if (fenced) continue;
    const withoutCode = line.replace(/`[^`]*`/g, "");
    for (const match of withoutCode.matchAll(INLINE_LINK)) links.push({ number, target: match[1] });
    const reference = REFERENCE_LINK.exec(withoutCode);
    if (reference) links.push({ number, target: reference[1] });
  }
  return links;
}

function splitTarget(target) {
  const hashAt = target.indexOf("#");
  const beforeHash = hashAt === -1 ? target : target.slice(0, hashAt);
  const fragment = hashAt === -1 ? "" : target.slice(hashAt + 1);
  const path = beforeHash.split("?")[0];
  try {
    return { path: decodeURI(path), fragment: decodeURIComponent(fragment) };
  } catch {
    return { path, fragment };
  }
}

/**
 * @param {object} input
 * @param {Record<string, string>} input.docs markdown text by repo-relative path
 * @param {(path: string) => boolean} input.exists whether a repo-relative path exists
 * @param {(path: string) => string | undefined} input.readDoc text of a markdown file outside `docs`
 * @param {(symbol: string) => boolean} input.sourceMentions whether any source file contains the symbol
 * @param {Set<string>} input.scripts package.json script names
 * @returns {{ file: string, line: number, rule: string, message: string }[]}
 */
export function findProblems({ docs, exists, readDoc, sourceMentions, scripts }) {
  const problems = [];
  const report = (file, line, rule, message) => problems.push({ file, line, rule, message });
  const inboundLinks = new Map();
  const anchorCache = new Map();
  const anchorsOf = (path) => {
    if (!anchorCache.has(path)) {
      const text = docs[path] ?? readDoc(path);
      anchorCache.set(path, text === undefined ? new Set() : headingAnchors(text));
    }
    return anchorCache.get(path);
  };

  for (const [file, text] of Object.entries(docs)) {
    for (const { number, target } of linksOf(text)) {
      if (/^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
      const { path, fragment } = splitTarget(target);
      const resolved = path === "" ? file : path.startsWith("/") ? path.slice(1) : posix.join(posix.dirname(file), path);
      if (!exists(resolved)) {
        report(file, number, "broken-link", `${target} does not exist`);
        continue;
      }
      if (resolved !== file) inboundLinks.set(resolved, (inboundLinks.get(resolved) ?? 0) + 1);
      if (fragment && resolved.endsWith(".md") && !anchorsOf(resolved).has(fragment)) {
        report(file, number, "broken-link", `${target} names a heading that does not exist`);
      }
    }
  }

  for (const file of Object.keys(docs)) {
    const isAdr = file.startsWith("docs/adr/");
    if (file.startsWith("docs/") && !isAdr && file !== "docs/README.md" && !inboundLinks.has(file)) {
      report(file, 1, "orphan-doc", "no markdown file links to it; link it from docs/README.md");
    }
  }

  const adrIndex = docs["docs/adr/README.md"] ?? "";
  const indexedAdrs = new Set(
    linksOf(adrIndex).map(({ target }) => posix.join("docs/adr", splitTarget(target).path)),
  );
  for (const file of Object.keys(docs)) {
    if (file.startsWith("docs/adr/") && file !== "docs/adr/README.md" && !indexedAdrs.has(file)) {
      report(file, 1, "unindexed-adr", "docs/adr/README.md does not list it");
    }
  }

  for (const [file, text] of Object.entries(docs)) {
    if (!CURRENT_DOC.test(file)) continue;
    for (const { number, text: line } of scanLines(text)) {
      for (const match of line.matchAll(REPO_PATH)) {
        const path = withoutUnpairedBracket(match[1]);
        if (!exists(path)) report(file, number, "missing-path", `${path} does not exist`);
      }
      for (const match of line.matchAll(/globalThis\.(__\w+)/g)) {
        if (!sourceMentions(match[1])) report(file, number, "missing-symbol", `${match[1]} appears in no source file`);
      }
      for (const match of line.matchAll(/\bbun run ([\w:-]+)/g)) {
        if (!scripts.has(match[1])) report(file, number, "missing-script", `package.json has no script "${match[1]}"`);
      }
      if (VOLATILE_REF.test(line)) {
        report(file, number, "volatile-ref", "cites a line or issue number; name the file or symbol instead");
      }
    }
  }

  return problems;
}

function repoRoot() {
  return execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
}

function listMarkdown(root) {
  const output = execFileSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "*.md"],
    { cwd: root, encoding: "utf8" },
  );
  return output
    .split("\0")
    .filter(Boolean)
    .filter((path) => !IGNORED_PREFIXES.some((prefix) => path.startsWith(prefix)))
    .filter((path) => existsSync(`${root}/${path}`));
}

function sourceMentionsIn(root, symbol) {
  try {
    execFileSync("git", ["grep", "-q", "-F", "-e", symbol, "--", ...SOURCE_DIRS], { cwd: root, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function main() {
  const root = repoRoot();
  const docs = Object.fromEntries(listMarkdown(root).map((path) => [path, readFileSync(`${root}/${path}`, "utf8")]));
  const scripts = new Set(Object.keys(JSON.parse(readFileSync(`${root}/package.json`, "utf8")).scripts ?? {}));
  const problems = findProblems({
    docs,
    scripts,
    exists: (path) => existsSync(`${root}/${path}`),
    readDoc: (path) => (existsSync(`${root}/${path}`) ? readFileSync(`${root}/${path}`, "utf8") : undefined),
    sourceMentions: (symbol) => sourceMentionsIn(root, symbol),
  });
  process.chdir(root);
  const { pages, missing } = buildFileMap();
  for (const path of missing) problems.push({ file: path, line: 1, rule: "missing-header", message: "opens with code; add a one-sentence header comment" });
  if (missing.length === 0) {
    for (const file of stalePages(pages)) problems.push({ file, line: 1, rule: "stale-file-map", message: "run bun run docs:map" });
  }
  if (isSdkParityStale(buildSdkParity())) problems.push({ file: SDK_PARITY_DOC, line: 1, rule: "stale-sdk-parity", message: "run bun run docs:parity" });
  for (const { file, line, rule, message } of problems) console.error(`${file}:${line}  ${rule}  ${message}`);
  console.log(problems.length === 0 ? `docs ok (${Object.keys(docs).length} files)` : `${problems.length} documentation problem(s)`);
  process.exitCode = problems.length === 0 ? 0 : 1;
}

if (import.meta.main) {
  main();
}
