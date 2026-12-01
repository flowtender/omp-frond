// Assigns each source file to an area of the file map: the reference doc that names it,
// else a cluster of files that share a directory and a filename prefix.
export const ROUTE_ROOTS = ["app/api/", "worker/api/"];
const MIN_CLUSTER_SIZE = 3;
// Leaving each doc-named file out and guessing its doc from these settings was right for 109 of the 126 files it guessed (any doc naming the file counts).
const MAX_EVIDENCE_DEGREE = 25;
const MIN_INFERRED_SHARE = 0.6;
const SOURCE_EXTENSION = /\.(ts|tsx|js)$/;

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const basename = (path) => path.slice(path.lastIndexOf("/") + 1);
const slugOf = (label) => label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Relative links write `../../lib/x.ts`; the repo path starts after the dots. */
const withoutRelativePrefix = (text) => text.replaceAll(/(?:\.\.\/)+/g, "");

/** How often `text` names `name` as a whole path or file name, never as the tail of a longer path. */
function countMentions(text, name) {
  if (!text.includes(name)) return 0;
  return text.match(new RegExp(`(?<![\\w./@~-])${escapeRegExp(name)}(?![\\w-])`, "g"))?.length ?? 0;
}

/** The prefix of a flat file's name that its neighbours share: `model-` of `model-catalog.ts`, `Model` of `ModelSelector.tsx`, `useSession` of `useSessionUiState.ts`. */
function prefixOf(path) {
  const base = basename(path).replace(SOURCE_EXTENSION, "");
  if (base.includes("-")) return `${base.split("-")[0]}-`;
  const hook = /^use(?=[A-Z])/.exec(base)?.[0] ?? "";
  const rest = base.slice(hook.length);
  return hook + (/^[A-Z]?[a-z0-9]+|^[A-Z]+(?![a-z])/.exec(rest)?.[0] ?? rest);
}

/** Where a file that no reference doc names is grouped, and where it goes if its group stays small. */
export function clusterOf(path) {
  const parts = path.split("/");
  if (ROUTE_ROOTS.some((root) => path.startsWith(root))) {
    return { label: parts.slice(0, Math.min(3, parts.length - 1)).join("/"), parent: parts.slice(0, 2).join("/") };
  }
  if (parts.length > 2) return { label: parts.slice(0, -1).join("/"), parent: parts[0] };
  return { label: `${parts[0]}: ${prefixOf(path)}*`, parent: parts[0] };
}

/** Groups the paths; a group under the minimum size joins its parent's "other" group. */
export function clusterFiles(paths) {
  const groups = new Map();
  for (const path of paths) {
    const { label, parent } = clusterOf(path);
    if (!groups.has(label)) groups.set(label, { parent, paths: [] });
    groups.get(label).paths.push(path);
  }
  const clusters = new Map();
  for (const [label, { parent, paths: members }] of groups) {
    const placed = members.length >= MIN_CLUSTER_SIZE || label === parent ? label : `${parent}: other`;
    if (!clusters.has(placed)) clusters.set(placed, []);
    clusters.get(placed).push(...members);
  }
  return clusters;
}

/**
 * A doc that names the path owns the file, the one that names it most often first;
 * a doc that names only its file name (when no other file shares it) owns it otherwise.
 */
function ownersOf(path, docs, isUniqueName) {
  const name = basename(path);
  return docs
    .map((doc) => {
      const byPath = countMentions(doc.searchText, path);
      const byName = byPath === 0 && isUniqueName ? countMentions(doc.searchText, name) : 0;
      return { doc, rank: byPath > 0 ? 1_000_000 + byPath : byName };
    })
    .filter(({ rank }) => rank > 0)
    .sort((a, b) => b.rank - a.rank || a.doc.name.localeCompare(b.doc.name))
    .map(({ doc }) => doc);
}

/**
 * The doc that owns most of a file's neighbours, when it owns well over half of them. A neighbour counts for less
 * the more files it touches, and one that touches more than `MAX_EVIDENCE_DEGREE` files (a hub such as the app
 * shell) says nothing about where its neighbours belong.
 */
function inferOwner(neighbours, ownerOfPath, degreeOf) {
  const weights = new Map();
  for (const neighbour of neighbours) {
    const doc = ownerOfPath.get(neighbour);
    const degree = degreeOf(neighbour);
    if (doc !== undefined && degree <= MAX_EVIDENCE_DEGREE) weights.set(doc, (weights.get(doc) ?? 0) + 1 / Math.sqrt(degree));
  }
  const total = [...weights.values()].reduce((sum, weight) => sum + weight, 0);
  const [best, weight] = [...weights].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] ?? [];
  return best !== undefined && weight / total > MIN_INFERRED_SHARE ? best : undefined;
}

/**
 * @param {string[]} files repo-relative source paths
 * @param {{ name: string, title: string, summary?: string, text: string }[]} docs reference docs
 * @param {Map<string, Set<string>>} neighbours the files each file imports or is imported by
 * @returns {{ slug: string, title: string, summary?: string, doc?: string, files: { path: string, also: string[], inferred?: true }[] }[]}
 *   areas with a reference doc first, then clusters, each sorted; a file no doc names but whose neighbours mostly belong to
 *   one doc's area is listed there as `inferred`, taken only from files that docs name so one guess never feeds another
 */
export function assignAreas(files, docs, neighbours = new Map()) {
  const searchable = docs.map((doc) => ({ ...doc, searchText: withoutRelativePrefix(doc.text) }));
  const nameCounts = new Map();
  for (const path of files) nameCounts.set(basename(path), (nameCounts.get(basename(path)) ?? 0) + 1);

  const byDoc = new Map();
  const namedBy = new Map();
  const unnamed = [];
  const place = (docName, entry) => {
    if (!byDoc.has(docName)) byDoc.set(docName, []);
    byDoc.get(docName).push(entry);
  };
  for (const path of [...files].sort()) {
    const [owner, ...others] = ownersOf(path, searchable, nameCounts.get(basename(path)) === 1);
    if (!owner) {
      unnamed.push(path);
      continue;
    }
    namedBy.set(path, owner.name);
    place(owner.name, { path, also: others.map((doc) => doc.name) });
  }

  const unowned = [];
  for (const path of unnamed) {
    const doc = inferOwner(neighbours.get(path) ?? [], namedBy, (neighbour) => neighbours.get(neighbour)?.size ?? 1);
    if (doc === undefined) unowned.push(path);
    else place(doc, { path, also: [], inferred: true });
  }

  const docAreas = docs
    .filter((doc) => byDoc.has(doc.name))
    .map((doc) => ({ slug: doc.name, title: doc.title, summary: doc.summary, doc: doc.name, files: byDoc.get(doc.name) }));
  const clusterAreas = [...clusterFiles(unowned)]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([label, paths]) => ({ slug: slugOf(label), title: label, files: paths.map((path) => ({ path, also: [] })) }));

  const seen = new Map();
  for (const area of [...docAreas, ...clusterAreas]) {
    if (seen.has(area.slug)) throw new Error(`file-map areas "${seen.get(area.slug)}" and "${area.title}" share the file name ${area.slug}.md`);
    seen.set(area.slug, area.title);
  }
  return [...docAreas, ...clusterAreas];
}
