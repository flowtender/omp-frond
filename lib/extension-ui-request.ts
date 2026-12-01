/** Classifies which extension UI requests block the run until a person answers them. */

import type { BlockingExtensionUiRequest, ExtensionUiRequest } from "./types";

/**
 * A request whose answer gates the run: pi's select / confirm / input / editor / form,
 * or a custom overlay that has not been closed. Everything else (notify,
 * setStatus, setWidget, setTitle, …) only tells the UI something. The TUI blocks
 * on exactly these methods, so a host can tell a session parked on a person from
 * one that is only working.
 */
export function isBlockingExtensionUiRequest(
  request: ExtensionUiRequest,
): request is BlockingExtensionUiRequest {
  switch (request.method) {
    case "select":
    case "confirm":
    case "input":
    case "editor":
    case "form":
    case "ask":
    case "plan_review":
      return true;
    case "custom":
      return request.closed !== true;
    default:
      return false;
  }
}
