/** Names the file that supplies a chat's base prompt and the context files and skills omp built into it. */

import type { PromptProvenance } from "./api-types";
import { readPromptBlocks } from "./prompt-sources";

/** The members of omp's `SystemPromptSources` the inspector shows. */
export interface PromptSourcesLike {
  readonly sources: ReadonlyArray<{ kind: "instruction-files" | "skills"; label: string; path?: string }>;
}

export async function readPromptProvenance(cwd: string, built: PromptSourcesLike | undefined): Promise<PromptProvenance> {
  const blocks = await readPromptBlocks(cwd);
  return {
    baseFile: blocks.find((block) => block.id === "base")?.winnerPath ?? null,
    sources: (built?.sources ?? []).map(({ kind, label, path }) => ({ kind, label, ...(path ? { path } : {}) })),
  };
}
