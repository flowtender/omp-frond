/** Renders the chat message transcript in React, combining message rows, tool results, token flow, notices, and scroll-anchor behavior for the session view. */

import { Fragment, useEffect, useSyncExternalStore, type ReactNode, type Ref } from "react";
import { useI18n } from "@/hooks/useI18n";
import { useStickyPrompt } from "@/hooks/useStickyPrompt";
import { useCombineTokenInput, type TokenDisplayMode } from "@/hooks/useTokenDisplay";
import { WireIncomingContext } from "@/hooks/useWireIncoming";
import { getVisibleRenderWindow } from "@/lib/chat-lazy-load";
import type { buildChatTranscript, ChatTranscriptItem } from "@/lib/chat-transcript";
import { flowEdges } from "@/lib/flow-rails";
import { isMessageGroupAnchor } from "@/lib/message-display";
import type { PromptPrefill } from "@/lib/prompt-prefill";
import { toolCallFailureCount } from "@/lib/tool-call-expansion";
import { summarizeCacheMisses, visibleTranscriptNotices, type TranscriptNoticeVisibility } from "@/lib/transcript-notices";
import { asyncResultSourceIds } from "@/lib/task-tool-display";
import { getTurnDurationMs } from "@/lib/turn-duration";
import { extractTurnWrittenFiles, type WrittenFile } from "@/lib/turn-written-files";
import type { AgentMessage, AssistantContentBlock, AssistantMessage, ToolCallContent, ToolResultMessage, UserMessage } from "@/lib/types";
import { encodeRowSpans, type RowSpan } from "@/lib/find-rail";
import { estimateItemBlocks, foldEstimateBlocks, type EstimateBlock } from "@/lib/row-height-estimate";
import { useTranscriptRowHeights } from "@/hooks/useTranscriptRowHeights";
import { useExpansionScope } from "@/lib/expansion-preference";
import { rowExpansionState, rowHeightKey, useRowExpansionVersion } from "@/lib/row-expansion";
import { formatUsage, handoffTimeOf, MessageView, TranscriptToolResult } from "./MessageView";
import { ProcessDetailsGroup } from "./ProcessDetailsGroup";
import { TokenFlowHandoff } from "./TokenFlow";
import { ModelTokenFlow } from "./ModelTokenFlow";
import { TranscriptGrowth } from "./TranscriptGrowth";
import { TranscriptNoticeLines } from "./TranscriptNotices";
import { TranscriptViewportRow } from "./TranscriptViewportRow";
import { SnapshotLinesContext, useSnapshotLinesProvider } from "@/hooks/useSnapshotLines";

interface Props {
  transcript: ReturnType<typeof buildChatTranscript>;
  messages: AgentMessage[];
  entryIds: readonly string[];
  messageKeys: readonly string[];
  toolResultsMap: Map<string, ToolResultMessage>;
  modelNames: Record<string, string>;
  messageCwd?: string;
  sessionId?: string;
  tokenDisplay: TokenDisplayMode;
  showTokenFlow: boolean;
  noticeVisibility: TranscriptNoticeVisibility;
  hideCost: boolean;
  loading: boolean;
  restoringScroll: boolean;
  sessionBusy: boolean;
  isStreaming: boolean;
  /** Index in `messages` of the reply still streaming, whose rows draw live. */
  streamingIndex?: number;
  promptPrefill?: PromptPrefill;
  settledPrefills?: ReadonlyMap<number, PromptPrefill>;
  latestPromptRef?: Ref<HTMLDivElement>;
  searchEntryId?: string;
  searchBlock?: AssistantContentBlock;
  restoreEntryId?: string;
  editEntryId?: string | null;
  forkingEntryId?: string | null;
  onFork?: (entryId: string) => void;
  onEditContent?: (message: UserMessage, entryId: string) => void;
  onCancelEdit?: () => void;
  onOpenFile?: (filePath: string, page?: number) => void;
  onCompact?: () => void;
  isCompacting: boolean;
  compactError?: string | null;
  visibleCount: number;
  hasEarlierMessages: boolean;
  earlierTurnCount: number;
  earlierSentinelRef?: Ref<HTMLDivElement>;
  /** Keeps the latest prompt in the flow even where the reader floats it in the main chat. */
  noStickyPrompt?: boolean;
}

export function ChatTranscript({
  transcript, messages, entryIds, messageKeys, toolResultsMap, modelNames, messageCwd, sessionId,
  tokenDisplay, showTokenFlow, noticeVisibility, hideCost, loading, restoringScroll, sessionBusy, isStreaming,
  streamingIndex, promptPrefill, settledPrefills, latestPromptRef, searchEntryId, searchBlock, restoreEntryId, editEntryId, forkingEntryId,
  onFork, onEditContent, onCancelEdit, onOpenFile, onCompact, isCompacting, compactError,
  visibleCount, hasEarlierMessages, earlierTurnCount, earlierSentinelRef, noStickyPrompt,
}: Props) {
  const { t } = useI18n();
  const stickyPrompt = useStickyPrompt() && !noStickyPrompt;
  const combineInput = useCombineTokenInput();
  const snapshotLines = useSnapshotLinesProvider(messages, streamingIndex ?? messages.length);
  const { rows, results, lastUserIndex: lastUserIdx, foldedRequests } = transcript;
  const edges = flowEdges(rows, messages, streamingIndex);
  // Row heights are stored per expansion state, so a change of any card's or preference's state re-reads them.
  const expansionVersion = useRowExpansionVersion();
  const expansionScope = useExpansionScope();
  const { cache: rowHeights, warmup } = useTranscriptRowHeights();

  // A search or restore target stays inside the render window until its jump lands.
  const isTargetEntry = (id: string | undefined) => Boolean(id && (id === searchEntryId || id === restoreEntryId));
  const pinMessage = (idx: number) => {
    const id = entryIds[idx];
    return idx === lastUserIdx || Boolean(id && (isTargetEntry(id) || id === editEntryId));
  };

  const itemKey = (item: ChatTranscriptItem) => `${messageKeys[item.index]}-${item.kind}${item.kind === "assistant" ? `-${item.part.kind}-${item.part.start}` : ""}`;
  /** What the row for an item is stored under: its identity, then the expansion state it mounts in. */
  const heightKeyOf = (item: ChatTranscriptItem) => {
    const calls = item.kind === "assistant" && item.part.kind === "call"
      ? (messages[item.index] as AssistantMessage).content.slice(item.part.start, item.part.end).filter((block): block is ToolCallContent => block.type === "toolCall")
      : [];
    return rowHeightKey(itemKey(item), rowExpansionState(calls, expansionScope));
  };
  const matches = (item: ChatTranscriptItem, id: string | undefined, block?: AssistantContentBlock | null) => {
    if (!id || entryIds[item.index] !== id || item.kind === "model" || item.kind === "user-handoff") return false;
    if (!block || item.kind !== "assistant") return true;
    const message = messages[item.index] as AssistantMessage;
    const index = message.content.indexOf(block);
    return index >= item.part.start && index < item.part.end;
  };
  /** The entry blocks an item shows. The model and handoff items draw wires, and a result's text belongs to its call. */
  const spansOf = (item: ChatTranscriptItem): RowSpan[] => {
    const entryId = entryIds[item.index];
    if (!entryId || item.kind === "model" || item.kind === "user-handoff" || item.kind === "result") return [];
    return [item.kind === "assistant" ? { entryId, start: item.part.start, end: item.part.end } : { entryId, start: 0, end: Infinity }];
  };
  const renderItem = (item: ChatTranscriptItem, writtenFiles?: WrittenFile[], turnDurationMs?: number): ReactNode => {
    const idx = item.index;
    const msg = messages[idx];
    const key = itemKey(item);
    const part = item.kind === "assistant" ? item.part : undefined;
    const arriving = !loading && !restoringScroll && idx >= lastUserIdx && !entryIds[idx];
    if (item.kind === "model" && msg.role === "assistant") {
      if (!showTokenFlow) return tokenDisplay === "text" && foldedRequests.has(idx) && msg.usage
        ? <div key={key} className="transcript-message text-xs text-text-dim">{formatUsage(msg.usage, true, true, combineInput)}</div>
        : null;
      const streaming = idx === streamingIndex;
      const prefill = streaming ? promptPrefill : msg.timestamp === undefined ? undefined : settledPrefills?.get(msg.timestamp);
      return <ModelTokenFlow key={key} message={msg} modelNames={modelNames} streaming={streaming} prefill={prefill} arrow={edges.arrow.get(item)} />;
    }
    if (item.kind === "user-handoff" && msg.role === "assistant") {
      if (!showTokenFlow || ((sessionBusy || isStreaming) && idx === messages.length - 1)) return null;
      return <TokenFlowHandoff key={key} kind="user" label={t("session.user")} time={handoffTimeOf(msg)} arrow={edges.arrow.get(item)} />;
    }
    if (item.kind === "result" && msg.role === "toolResult") {
      // A result whose call is loaded is drawn as that call's card, so the card keeps one place and one React instance from call to finish.
      if (item.call) return null;
      return <TranscriptToolResult key={key} result={toolResultsMap.get(msg.toolCallId) ?? msg} live={arriving} />;
    }
    const notices = part && !part.metadata ? [] : visibleTranscriptNotices(msg, noticeVisibility);
    const view = (
      <MessageView
        key={`view-${key}`}
        message={msg}
        isStreaming={idx === streamingIndex}
        toolResults={toolResultsMap}
        modelNames={modelNames}
        cwd={messageCwd}
        onOpenFile={onOpenFile}
        entryId={entryIds[idx]}
        arrivalSpark={arriving && (msg.role === "user" || part?.kind === "chat")}
        toolArrival={part?.kind === "call" && arriving}
        searchBlock={entryIds[idx] === searchEntryId ? searchBlock : undefined}
        onFork={onFork}
        forking={forkingEntryId === entryIds[idx]}
        onEditContent={onEditContent}
        onCancelEdit={onCancelEdit}
        isEditing={editEntryId === entryIds[idx]}
        showTimestamp={part?.metadata}
        prevTimestamp={idx > 0 ? (messages[idx - 1] as AgentMessage & { timestamp?: number }).timestamp : undefined}
        sessionId={sessionId}
        writtenFiles={writtenFiles}
        turnDurationMs={turnDurationMs}
        onCompact={part?.kind === "status" && idx === messages.length - 1 && !isStreaming ? onCompact : undefined}
        isCompacting={isCompacting}
        compactError={compactError}
        hideCost={hideCost}
        tokenDisplay={tokenDisplay}
        transcriptPart={part}
        hideTokenCounts={foldedRequests.has(idx)}
      />
    );
    const noticeLines = notices.length > 0 ? <TranscriptNoticeLines notices={notices} /> : null;
    const port = item.kind === "input" && msg.role !== "custom" ? "input" : undefined;
    const canReveal = item.kind === "user" || item.kind === "compaction" || item.kind === "input"
      || part?.kind === "chat" || part?.kind === "status";
    return (
      <div key={key} data-entry-id={entryIds[idx]}
        data-transcript-port={port}
        data-chat-scroll-anchor={entryIds[idx] && (isMessageGroupAnchor(msg) || part?.kind === "chat") ? "" : undefined}>
        <WireIncomingContext value={edges.incoming.has(item)}>
          {canReveal ? (
            <TranscriptGrowth arrival={arriving} flightFrom={arriving ? asyncResultSourceIds(msg) : undefined} entranceKey={`${sessionId}:${key}`}
              data-chat-arrival={arriving ? part?.kind === "status" ? "attention" : item.kind : undefined}>
              {view}
              {noticeLines}
            </TranscriptGrowth>
          ) : <>{view}{noticeLines}</>}
        </WireIncomingContext>
      </div>
    );
  };

  const rendered: { key: string; heightKey: string; pinned?: boolean; target?: boolean; live: boolean; prompt?: boolean; absorbedKeys?: string[]; spans: string; blocks: () => EstimateBlock[]; render: () => ReactNode }[] = [];
  const liveFrom = streamingIndex ?? Infinity;
  let writtenStart = 0;
  let durationAnchor: number | undefined;
  let durationOnFold = false;
  for (const row of rows) {
    if (row.kind !== "fold") {
      if (!showTokenFlow && (row.kind === "model" || row.kind === "user-handoff")) continue;
      if (row.kind === "user") {
        writtenStart = row.index + 1;
        durationAnchor = entryIds[row.index] ? row.index : undefined;
        durationOnFold = false;
      }
      const completed = row.kind === "assistant" && row.part.kind === "chat" && row.part.metadata
        && (messages[row.index] as AssistantMessage).stopReason !== "toolUse";
      const first = writtenStart;
      const anchor = durationOnFold ? undefined : durationAnchor;
      rendered.push({
        blocks: () => estimateItemBlocks(messages[row.index], row, { tokenFlow: showTokenFlow, results: toolResultsMap }),
        key: itemKey(row),
        heightKey: heightKeyOf(row),
        spans: encodeRowSpans(spansOf(row)),
        pinned: pinMessage(row.index),
        prompt: row.kind === "user" && row.index === lastUserIdx,
        target: isTargetEntry(entryIds[row.index]),
        live: row.index >= liveFrom,
        render: () => {
          if (!completed) return renderItem(row);
          const blocks: AssistantContentBlock[] = [];
          for (let i = first; i <= row.index; i++) {
            const message = messages[i];
            if (message.role === "assistant") for (const block of message.content) {
              if (block.type === "toolCall") blocks.push(block);
            }
          }
          return renderItem(row, blocks.length ? extractTurnWrittenFiles(blocks, toolResultsMap, messageCwd) : undefined,
            anchor === undefined ? undefined : getTurnDurationMs(messages, anchor, row.index + 1));
        },
      });
      if (completed) {
        writtenStart = row.index + 1;
        durationAnchor = undefined;
      }
      continue;
    }
    const reveal = Boolean(searchEntryId || restoreEntryId) && row.items.some((item) => matches(item, searchEntryId, searchBlock)
      || matches(item, restoreEntryId));
    const anchor = durationAnchor;
    const before = row.before;
    const finished = before?.kind === "assistant" && before.part.metadata === true
      && (messages[before.index] as AssistantMessage).stopReason !== "toolUse";
    durationOnFold = finished;
    rendered.push({
      key: `fold-${row.after ? itemKey(row.after) : itemKey(row.items[0])}`,
      heightKey: rowHeightKey(`fold-${row.after ? itemKey(row.after) : itemKey(row.items[0])}`, rowExpansionState([], expansionScope)),
      spans: encodeRowSpans(row.items.flatMap(spansOf)),
      pinned: reveal,
      target: reveal,
      live: row.items.some((item) => item.index >= liveFrom),
      blocks: () => foldEstimateBlocks(showTokenFlow),
      absorbedKeys: row.items.map(heightKeyOf),
      render: () => {
        let messageCount = 0;
        let toolCallCount = 0;
        let failureCount = 0;
        let compaction = false;
        let status: string | undefined;
        const noticed: AgentMessage[] = [];
        const models: { provider: string; model: string }[] = [];
        for (const item of row.items) {
          const message = messages[item.index];
          if (item.kind === "model" && message.role === "assistant") models.push({ provider: message.provider, model: message.model });
          if (item.kind === "model" || item.kind === "user-handoff") continue;
          if (item.kind === "assistant" && item.part.kind === "status" && message.role === "assistant") {
            if (message.stopReason === "error") status = t("chat.foldModelError");
            if (message.stopReason === "length") status ??= t("chat.foldOutputLimit");
          }
          messageCount++;
          compaction ||= item.kind === "compaction";
          if (item.kind === "assistant" && message.role === "assistant") {
            if (item.part.metadata) noticed.push(message);
            for (let i = item.part.start; i < item.part.end; i++) {
              const block = message.content[i];
              if (block.type !== "toolCall") continue;
              toolCallCount++;
              if (!results.has(block.toolCallId)) failureCount += toolCallFailureCount(block, toolResultsMap.get(block.toolCallId));
            }
          }
          if (item.kind === "result" && message.role === "toolResult") {
            const call = item.call && (messages[item.call.index] as AssistantMessage).content[item.call.blockIndex];
            const result = toolResultsMap.get(message.toolCallId) ?? message;
            failureCount += call?.type === "toolCall" ? toolCallFailureCount(call, result) : Number(Boolean(result.isError));
          }
        }
        return <ProcessDetailsGroup messageCount={messageCount} requestCount={row.requestCount} toolCallCount={toolCallCount}
          failureCount={failureCount} compaction={compaction} status={status} tokenDisplay={tokenDisplay} usage={row.usage} missingUsage={row.missingUsage} models={models}
          durationMs={anchor !== undefined && finished && before ? getTurnDurationMs(messages, anchor, before.index + 1) : undefined}
          cacheMisses={noticeVisibility.cache_miss ? summarizeCacheMisses(noticed) : undefined}
          defaultExpanded={!before} reveal={reveal} edges={edges.folds.get(row)!} renderDetails={() => row.items.map((item) => renderItem(item))} t={t} />;
      },
    });
  }
  // The window covers the committed rows; the streaming reply's rows extend its end, so they never push the oldest row out.
  const liveCount = rendered.reduce((count, row) => count + Number(row.live), 0);
  const { startIndex } = getVisibleRenderWindow(rendered.length - liveCount, visibleCount, rendered.findIndex((row) => row.target));
  // Reloads when a layout change replaces the measured heights, since the estimates belong to the layout too.
  const heightsGeneration = useSyncExternalStore(rowHeights.subscribeRowHeights, rowHeights.getRowHeightsGeneration, () => 0);
  useEffect(() => {
    const visible = rendered.slice(startIndex);
    void rowHeights.estimateMissingRows(visible.map(({ heightKey, absorbedKeys, blocks }) => ({ key: heightKey, absorbedKeys, blocks })));
    warmup.setWarmCandidates(visible.map(({ heightKey }) => heightKey));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `rendered` is rebuilt every render; its length, window start and the expansion states say when rows came, went or changed
  }, [rendered.length, startIndex, heightsGeneration, expansionVersion, expansionScope, rowHeights, warmup]);
  const hasMore = startIndex > 0 || hasEarlierMessages;
  return (
    <SnapshotLinesContext.Provider value={snapshotLines}>
      {hasMore && (
        <div ref={earlierSentinelRef} className="py-3 text-center text-xs text-text-muted">
          {t("chat.loadEarlier", { count: earlierTurnCount })}
        </div>
      )}
      {rendered.slice(startIndex).map(({ key, heightKey, pinned, prompt, absorbedKeys, spans, render }, index) => (
        <Fragment key={key}>
          {/* Stays at the prompt's place in the flow while a floating prompt moves: the scroll code measures from here. */}
          {prompt && <div ref={latestPromptRef} aria-hidden="true" />}
          <TranscriptViewportRow sticky={prompt && stickyPrompt} cacheKey={heightKey} absorbedKeys={absorbedKeys} spans={spans} pinned={pinned || index + startIndex >= rendered.length - 2} render={render} />
        </Fragment>
      ))}
    </SnapshotLinesContext.Provider>
  );
}
