/** Serves read-only source text for one file of a standalone plugin extension, restricted to that extension's listed files. */

import { EXTENSION_SOURCE_MAX_BYTES, readExtensionSource } from "@/lib/extension-source";
import { getAllowedFileRoots, isExistingFilePathAllowed } from "@/lib/file-access";
import { readPlugins } from "../route";

// GET /api/plugins/source?cwd=&scope=&extension=&file=  -> { text }
// Read-only: `file` names one entry of the extension's own file list (its
// `relativePath`), never a path, so nothing outside that list can be read.
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const cwd = searchParams.get("cwd");
  const extensionName = searchParams.get("extension");
  const file = searchParams.get("file");
  if (!cwd || !extensionName || !file) {
    return Response.json({ error: "cwd, extension and file required" }, { status: 400 });
  }
  const scope = searchParams.get("scope") === "project" ? "project" : "global";

  try {
    if (!isExistingFilePathAllowed(cwd, await getAllowedFileRoots())) {
      return Response.json({ error: "Access denied" }, { status: 403 });
    }
    const { standaloneExtensions } = await readPlugins(cwd);
    const extension = standaloneExtensions.find((item) => item.name === extensionName && item.scope === scope);
    const entry = extension?.files.find((item) => item.relativePath === file);
    if (!entry) return Response.json({ error: "Extension file not found" }, { status: 404 });

    const text = readExtensionSource(entry.path);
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
