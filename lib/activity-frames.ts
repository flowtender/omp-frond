/** Reads the current frame of each activity topic from the module that owns its state. */

import type { ActivityFrame, ActivityTopic } from "./activity-bus";
import { getSessionActivityFrame } from "./rpc-manager";
import { getWrittenDraftRevisions } from "./session-draft-store";
import { getSessionListVersion } from "./session-reader";
import { getSessionUiStateRevision } from "./session-ui-state";

export function getActivityFrame(topic: ActivityTopic): ActivityFrame {
  switch (topic) {
    case "session-list":
      return { topic, sessionListVersion: getSessionListVersion() };
    case "ui-state":
      return { topic, sessionUiStateRevision: getSessionUiStateRevision() };
    case "composer-draft":
      return { topic, draftRevisions: getWrittenDraftRevisions() };
    default:
      return getSessionActivityFrame(topic);
  }
}
