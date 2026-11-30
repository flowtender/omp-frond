/** OAuth logout. */

import { invalidateModelsCache } from "@/lib/models-cache";
import { removeProviderCredentials } from "@/lib/provider-login-sessions";
import { getOmpRuntime, refreshOmpRuntime } from "@/lib/omp-runtime";
import { resolveOAuthLoginId } from "@/lib/provider-listing-runtime";


export async function POST(
  _req: Request,
  { params }: { params: Promise<{ provider: string }> }
) {
  const { provider } = await params;
  if (!resolveOAuthLoginId(provider)) {
    return Response.json({ error: `Unknown provider: ${provider}` }, { status: 400 });
  }

  const { authStorage } = await getOmpRuntime();
  // Cancels a running sign-in first, so it cannot store a credential after this removal.
  return removeProviderCredentials(provider, async () => {
    const stored = authStorage.credentials.list(provider);
    if (stored.length > 0 && !stored.some((entry) => entry.credential.type === "oauth")) {
      return Response.json({ error: `${provider} is authenticated with an API key, not OAuth` }, { status: 409 });
    }

    await authStorage.credentials.remove(provider);
    invalidateModelsCache();
    await refreshOmpRuntime();
    return Response.json({ ok: true });
  });
}
