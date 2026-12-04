/** Serves the web client's display preferences, such as whether thinking blocks and cache-miss markers appear, after checking the request and working-directory path. */

import { getAllowedFileRoots, isExistingFilePathAllowed } from "@/lib/file-access";
import { getSettingsForCwd } from "@/lib/omp-runtime";
import { isApiRequestAllowed } from "@/lib/request-security";
import type { DisplaySettings } from "@/lib/settings-api";
import { getSetting } from "@/lib/omp-settings";


/**
 * The subset of omp settings that changes how the web client renders a
 * transcript. The Settings panel writes these through /api/settings; the
 * client reads them back here instead of pulling the whole settings payload.
 */
export async function GET(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return Response.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    const cwd = new URL(req.url).searchParams.get("cwd") ?? undefined;
    if (cwd) {
      const allowedRoots = await getAllowedFileRoots();
      if (!isExistingFilePathAllowed(cwd, allowedRoots)) {
        return Response.json({ error: "Access denied" }, { status: 403 });
      }
    }
    const settings = await getSettingsForCwd(cwd);
    const payload: DisplaySettings = {
      hideThinkingBlock: getSetting(settings, "hideThinkingBlock") === true,
      cacheMissMarker: getSetting(settings, "display.cacheMissMarker") === true,
      reactions: getSetting(settings, "tui.reactions") === true,
    };
    return Response.json(payload);
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}
