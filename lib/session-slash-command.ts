/** Tells which of omp's `/session` forms the browser answers itself: the stats panel, the delete confirmation, or none (omp's text handler runs). */

/** The subcommand is the first word, lowercased, as omp's `parseSubcommand()` reads it. */
export function sessionSlashAction(args: string): "panel" | "delete" | "omp" {
  const trimmed = args.trim().toLowerCase();
  if (trimmed === "" || trimmed === "info") return "panel";
  return trimmed === "delete" ? "delete" : "omp";
}
