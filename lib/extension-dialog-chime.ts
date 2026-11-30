/** Decides when an extension dialog appearing on screen plays the attention chime. */

/**
 * One chime when a dialog appears with none on screen. The session keeps a single dialog, so a
 * second one replaces the first in place and stays quiet; the chime returns only after the
 * screen has been clear. `shown` is what the caller keeps for the next call.
 */
export function extensionDialogChime(
  wasShown: boolean,
  dialogPresent: boolean,
  notificationsEnabled: boolean,
): { chime: boolean; shown: boolean } {
  return { chime: notificationsEnabled && dialogPresent && !wasShown, shown: dialogPresent };
}
