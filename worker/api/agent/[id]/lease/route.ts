/** POST endpoint that renews an agent's selected-session SSE liveness leases and returns the renewed count. */

import { renewSessionLivenessLeases } from "@/lib/session-liveness";

// POST /api/agent/[id]/lease - Renew selected-session SSE leases.
export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  return Response.json({
    success: true,
    renewed: renewSessionLivenessLeases(id),
  }, { headers: { "Cache-Control": "no-store" } });
}
