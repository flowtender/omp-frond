/** Serves one stored tool icon by the SHA-256 of its bytes, so the browser can keep it indefinitely. */

import { isApiRequestAllowed } from "@/lib/request-security";
import { readStoredToolIcon } from "@/lib/tool-icons-service";

// GET /api/tool-icons/<sha256>.svg
export async function GET(req: Request, { params }: { params: Promise<{ file: string }> }) {
  if (!isApiRequestAllowed(req)) {
    return Response.json({ error: "Untrusted API request" }, { status: 403 });
  }
  const svg = readStoredToolIcon((await params).file);
  if (svg === undefined) return Response.json({ error: "not-found" }, { status: 404 });
  return new Response(svg, {
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      // The hash names these bytes for good, and only hits are cached.
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
