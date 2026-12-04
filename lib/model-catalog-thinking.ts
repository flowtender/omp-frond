/** Resolves the thinking surface omp's catalog gives a model id on an API, for the model editor's read-only hint and the starting point of a custom block. */

import { resolveModelPolicy } from "@oh-my-pi/pi-catalog/compat/resolve";
import type { ThinkingBlock } from "./model-thinking-config";

/** The mode, levels and default level omp resolves for `id` under `provider` and `api` when the model reasons, or null when it resolves none. */
export function resolveCatalogThinking(provider: string, id: string, api: string): ThinkingBlock | null {
  // The resolver reads identity and API only; a model the catalog cannot classify gets the generic ladder.
  const { thinking } = resolveModelPolicy({ provider, id, api, reasoning: true } as Parameters<typeof resolveModelPolicy>[0]);
  if (!thinking || thinking.unverified) return null;
  return {
    mode: thinking.mode,
    efforts: [...thinking.efforts] as ThinkingBlock["efforts"],
    ...(thinking.defaultLevel ? { defaultLevel: thinking.defaultLevel as ThinkingBlock["defaultLevel"] } : {}),
  };
}
