/** Decides whether a finished run or a blocking extension request raises a browser notification, and what it says. */

import { claimExtensionAttentionNotification, shouldShowBrowserNotification } from "./browser-notifications";
import type { Translate } from "./chat-phase-label";
import type { BlockingExtensionUiRequest, ExtensionUiRequest, SessionInfo } from "./types";

type NotifiedSession = Pick<SessionInfo, "id" | "name" | "relation">;
type AttentionState = Parameters<typeof shouldShowBrowserNotification>[0];

export interface SessionNotification {
  title: string;
  body: string;
  tag: string;
}

/**
 * The notification for a run that finished, or null when none is due: a stopped run
 * finished nothing, a subagent's run belongs to its parent's notification, and a
 * visible, focused page needs no pop-up.
 */
export function completionNotification(
  end: { aborted: boolean },
  session: NotifiedSession | null,
  translate: Translate,
  attentionState?: AttentionState,
): SessionNotification | null {
  if (end.aborted || session?.relation?.kind === "subagent") return null;
  if (!shouldShowBrowserNotification(attentionState)) return null;
  return {
    title: session?.name ?? translate("i18n.sessionComplete"),
    body: translate("i18n.taskFinished"),
    tag: session ? `pi-session-complete:${session.id}` : "pi-session-complete",
  };
}

/**
 * The notification for an extension request that waits on a person, or null when none
 * is due. A request is claimed only when a notification is shown, so one hidden behind
 * the focused page can still notify after the page loses focus; a claimed request never
 * notifies twice.
 */
export function attentionNotification(
  request: ExtensionUiRequest,
  session: NotifiedSession | null,
  notifiedRequestIds: Set<string>,
  translate: Translate,
  attentionState?: AttentionState,
): SessionNotification | null {
  if (session?.relation?.kind === "subagent") return null;
  if (!shouldShowBrowserNotification(attentionState)) return null;
  if (!claimExtensionAttentionNotification(request, notifiedRequestIds)) return null;
  return {
    title: translate("i18n.attentionNeeded"),
    body: attentionBody(request, translate),
    tag: `pi-extension-ui:${request.id}`,
  };
}

function attentionBody(request: BlockingExtensionUiRequest, translate: Translate): string {
  if (request.method === "custom") return translate("i18n.extensionInputNeeded");
  if (request.method === "form") return translate("chat.agentQuestion");
  return request.title;
}
