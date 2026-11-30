/** Serves read-only source text for one file of a standalone plugin extension, restricted to that extension's listed files. */

import { EXTENSION_SOURCE_MAX_BYTES } from "@/lib/extension-source";
import { getAllowedFileRoots, isExistingFilePathAllowed } from "@/lib/file-access";
import { readStandaloneExtensionSource } from "../route";

// GET /api/plugins/source?cwd=&scope=&path=&file=  -> { text }
// Read-only: `path` is the `path` of an inventory entry and is matched against the
// discovered extensions, never opened. `file` names one entry of that extension's own
// file list (its `relativePath`), so nothing outside that list can be read.
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const cwd = searchParams.get("cwd");
  const extensionPath = searchParams.get("path");
  const file = searchParams.get("file");
  if (!cwd || !extensionPath || !file) {
    return Response.json({ error: "cwd, path and file required" }, { status: 400 });
  }
  const scope = searchParams.get("scope") === "project" ? "project" : "global";

  try {
    if (!isExistingFilePathAllowed(cwd, await getAllowedFileRoots())) {
      return Response.json({ error: "Access denied" }, { status: 403 });
    }
    const source = await readStandaloneExtensionSource(cwd, scope, extensionPath, file);
    if (!source) return Response.json({ error: "Extension file not found" }, { status: 404 });
    const { text } = source;
    if (text === undefined) {
      return Response.json(
        { error: `File is unreadable or larger than ${EXTENSION_SOURCE_MAX_BYTES / 1024} KB` },
        { status: 413 },
      );
    }
    return Response.json({ text });
  } catch (error) {
    return Response.json({ error: String(error) }, { status: 500 });
  }
}
