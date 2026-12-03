/** Draws a request's model row of the token flow, with live token estimate, rate and wire spark while its reply streams. */

import { useStreamingStats } from "@/hooks/useStreamingStats";
import type { AssistantMessage } from "@/lib/types";
import { formatTime, getModelDisplayName } from "./MessageView";
import { TokenFlow } from "./TokenFlow";

export function ModelTokenFlow({ message, modelNames, streaming, arrow }: {
  message: AssistantMessage;
  modelNames: Record<string, string>;
  streaming: boolean;
  /** The wire ends in an arrow into the card that follows. */
  arrow?: boolean;
}) {
  const { estimatedTokens, tps } = useStreamingStats(message, streaming);
  const hasOutput = message.content.some((block) => block.type !== "text" || block.text.trim());
  return <TokenFlow usage={streaming ? undefined : message.usage} provider={message.provider} model={message.model}
    modelName={message.provider ? getModelDisplayName(message.provider, message.model, modelNames) : message.model}
    estimatedOutput={streaming && estimatedTokens > 0 ? Math.round(estimatedTokens) : undefined}
    tokensPerSecond={streaming ? tps : undefined} time={formatTime(message.timestamp)}
    live={streaming ? (hasOutput ? "output" : "waiting") : undefined} arrow={arrow} request={message.timestamp} />;
}
