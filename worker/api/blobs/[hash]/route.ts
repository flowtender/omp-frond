/** Serves an image from omp's content-addressed blob directory, checked by byte sniffing and a size cap. */

import { readBlobImage } from "@/lib/blob-images";
import { isApiRequestAllowed } from "@/lib/request-security";

const ERROR_STATUS = { "not-found": 404, "too-large": 413, "not-image": 415 } as const;

export async function GET(req: Request, { params }: { params: Promise<{ hash: string }> }) {
  if (!isApiRequestAllowed(req)) {
    return Response.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    const { hash } = await params;
    const result = await readBlobImage(hash);
    if (result.status !== "ok") {
      return Response.json({ error: result.status }, { status: ERROR_STATUS[result.status] });
    }
    return new Response(new Uint8Array(result.bytes), {
      headers: {
        "Content-Type": result.mime,
        "Content-Length": String(result.bytes.byteLength),
        // The hash names these bytes for good, and only successes are cached.
        "Cache-Control": "private, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}
