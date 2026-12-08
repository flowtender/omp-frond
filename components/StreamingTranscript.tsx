/** Appends the reply still streaming to the chat transcript as its last message, so it renders through the same rows and keys as when it commits. */

import { useLayoutEffect, useMemo, type ComponentProps } from "react";
import { TranscriptWaitForScrollContext } from "@/hooks/useChatAnimations";
import { useI18n } from "@/hooks/useI18n";
import { usePacedStreamingMessage, useStreamingSelector } from "@/hooks/useStreamingSelector";
import { buildChatTranscript } from "@/lib/chat-transcript";
import type { DisplayOptions } from "@/lib/message-display";
import { messageRenderKeys } from "@/lib/message-keys";
import { noteStreamedBlocks } from "@/lib/stream-block-times";
import type { StreamingState, StreamingStore } from "@/lib/streaming-message";
import type { AssistantMessage } from "@/lib/types";
import { ChatTranscript } from "./ChatTranscript";

const NO_ALIASES: ReadonlyMap<string, string> = new Map();
const selectPromptPrefill = (state: StreamingState) => state.promptPrefill;
const selectSettledPrefills = (state: StreamingState) => state.settledPrefills;

type TranscriptProps = Omit<ComponentProps<typeof ChatTranscript>, "streamingIndex" | "promptPrefill" | "settledPrefills">;

/**
 * A chunk re-renders the transcript through here and nowhere above it. The streaming message takes the place the
 * committed one will take, so its key is the same before and after `message_end` and React keeps its DOM:
 * sparks, fades and entrances run through the commit.
 */
export function StreamingTranscript({ store, onCommit, autoFollowPaused, waitingForModel, model, displayOptions, keyEpoch, ...props }: TranscriptProps & {
  store: StreamingStore;
  /** Runs after each visible update is in the DOM, with the live reply (null when none or already committed). */
  onCommit: (liveReply: AssistantMessage | null) => void;
  autoFollowPaused: boolean;
  waitingForModel: boolean;
  model: { provider: string; modelId: string } | null;
  displayOptions: DisplayOptions;
  /** The epoch of the live message keys; see `messageRenderKeys`. */
  keyEpoch: number;
}) {
  const { messages, transcript, entryIds, messageKeys, noticeVisibility, tokenDisplay } = props;
  const { t } = useI18n();
  const message = usePacedStreamingMessage(store);
  const promptPrefill = useStreamingSelector(store, selectPromptPrefill);
  const settledPrefills = useStreamingSelector(store, selectSettledPrefills);
  const last = messages.at(-1);
  const waitingMessage = useMemo<AssistantMessage>(() => ({
    role: "assistant",
    content: [],
    provider: model?.provider ?? "",
    model: model?.modelId ?? t("chat.waitingModel"),
  }), [model, t]);

  const alreadyCommitted = message !== null && last?.role === "assistant" && last.timestamp === message.timestamp;
  const streaming = alreadyCommitted ? null : message;
  useLayoutEffect(() => onCommit(streaming), [streaming, onCommit, waitingForModel]);
  const visible = waitingForModel || (streaming !== null && (streaming.content.length > 0 || tokenDisplay === "flow"));
  const liveMessage = visible ? streaming ?? waitingMessage : null;
  noteStreamedBlocks(liveMessage?.timestamp, liveMessage?.content.length ?? 0);

  const live = useMemo(() => {
    if (!liveMessage) return { messages, transcript, messageKeys };
    const withLive = [...messages, liveMessage];
    return {
      messages: withLive,
      transcript: buildChatTranscript(withLive, displayOptions, noticeVisibility, messages.length),
      messageKeys: [...messageKeys, messageRenderKeys(entryIds, withLive.length, NO_ALIASES, keyEpoch).at(-1)!],
    };
  }, [liveMessage, messages, transcript, messageKeys, entryIds, keyEpoch, displayOptions, noticeVisibility]);

  return (
    <TranscriptWaitForScrollContext value={!autoFollowPaused}>
      <ChatTranscript {...props} {...live} streamingIndex={liveMessage ? messages.length : undefined}
        promptPrefill={promptPrefill} settledPrefills={settledPrefills} />
    </TranscriptWaitForScrollContext>
  );
}
