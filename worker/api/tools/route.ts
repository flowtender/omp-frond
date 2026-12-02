/** Builtin and user-level custom tools, listed without a session. */

import { listSessionlessTools } from "@/lib/tools-service";
import { isApiRequestAllowed } from "@/lib/request-security";

// GET /api/tools
export async function GET(req: Request) {
  if (!isApiRequestAllowed(req)) {
    return Response.json({ error: "Untrusted API request" }, { status: 403 });
  }
  try {
    return Response.json({ tools: await listSessionlessTools() });
  } catch {
    return Response.json({ error: "Unable to load tools" }, { status: 500 });
  }
}
