/** Builds the provider listing inputs by merging model catalog, OAuth logins, and stored credentials into one flat list. */

import { getOAuthProviders } from "@oh-my-pi/pi-ai/oauth";
import { authPolicyFor } from "@oh-my-pi/pi-catalog/compat/auth";
import { PROVIDER_DESCRIPTORS } from "@oh-my-pi/pi-catalog/provider-models/descriptors";
import type { ProviderCredentialType, ProviderListingInput } from "@/lib/provider-listing";
import { getOmpRuntime } from "@/lib/omp-runtime";

/**
 * Adapter between omp's runtime services and the pure listing helpers in
 * `lib/provider-listing.ts`.
 *
 * omp splits what pi kept in one `ModelRuntime`: the model catalog lives in
 * `ModelRegistry` / `@oh-my-pi/pi-catalog`, OAuth capability lives in the
 * `pi-ai` OAuth registry, and credentials live in `AuthStorage` (SQLite). This
 * folds those three back into the flat shape the listing helpers expect.
 */
export async function collectProviderListingInputs(): Promise<ProviderListingInput[]> {
  const { modelRegistry, authStorage } = await getOmpRuntime();
  const models = modelRegistry.getAll();

  const modelCounts = new Map<string, number>();
  for (const model of models) {
    modelCounts.set(model.provider, (modelCounts.get(model.provider) ?? 0) + 1);
  }

  const oauthByProvider = oauthProvidersByCatalogId();

  const descriptorsById = new Map(PROVIDER_DESCRIPTORS.map((descriptor) => [descriptor.providerId, descriptor]));
  const ids = new Set<string>([
    ...modelCounts.keys(),
    ...oauthByProvider.keys(),
    ...descriptorsById.keys(),
  ]);

  const credentialTypes = new Map<string, ProviderCredentialType>();
  for (const id of ids) {
    const stored = authStorage.credentials.list(id);
    const type: ProviderCredentialType | undefined = stored.some((entry) => entry.credential.type === "oauth")
      ? "oauth"
      : stored.length > 0
        ? "api_key"
        : undefined;
    if (type) credentialTypes.set(id, type);
  }

  return [...ids].sort().map((id) => {
    const login = oauthByProvider.get(id);
    const origin = authStorage.keys.source(id);
    return {
      id,
      name: login?.name ?? id,
      // Every catalog provider accepts a bearer key; OAuth-only logins do not.
      hasApiKeyLogin: descriptorsById.has(id) || modelCounts.has(id) || Boolean(login?.storesApiKey),
      hasOAuth: login !== undefined && !login.storesApiKey,
      hasKeyLogin: login?.storesApiKey === true,
      ...(login?.name ? { oauthName: login.name } : {}),
      status: {
        configured: authStorage.keys.source(id) !== undefined,
        ...(origin?.kind ? { source: origin.kind } : {}),
      },
      ...(credentialTypes.has(id) ? { credentialType: credentialTypes.get(id) } : {}),
      modelCount: modelCounts.get(id) ?? 0,
    };
  });
}

/**
 * Available login flows keyed by the provider id the model catalog uses.
 *
 * A login may store its credential under a different provider id
 * (e.g. `openai-codex-device` ⇒ `openai-codex`); keying by the catalog's id
 * keeps a logged-in provider from being listed twice. `storesApiKey` marks
 * logins whose credential is a plain API key: a paste-a-key prompt, or an
 * OAuth exchange that keeps only its access token.
 */
export function oauthProvidersByCatalogId(): Map<string, { id: string; name: string; storesApiKey: boolean }> {
  const byProvider = new Map<string, { id: string; name: string; storesApiKey: boolean }>();
  for (const provider of getOAuthProviders()) {
    if (!provider.available) continue;
    const policy = authPolicyFor(provider.id);
    const storesApiKey = policy?.login?.kind === "api-key" || policy?.result === "api-key";
    byProvider.set(provider.storeCredentialsAs ?? provider.id, { id: provider.id, name: provider.name, storesApiKey });
  }
  return byProvider;
}

/** OAuth login ids keyed by the provider whose credentials they store. */
export function resolveOAuthLoginId(provider: string): string | undefined {
  for (const candidate of getOAuthProviders()) {
    if (!candidate.available) continue;
    if ((candidate.storeCredentialsAs ?? candidate.id) === provider) return candidate.id;
  }
  return undefined;
}
