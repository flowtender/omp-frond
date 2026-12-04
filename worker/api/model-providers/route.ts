/** Reads and writes which providers are switched off (`disabledProviders`) and the provider order (`modelProviderOrder`). */

import { modelPresetErrorResponse, rejectUntrustedJsonWrite } from "@/lib/model-preset-http";
import { ModelPresetError } from "@/lib/model-presets";
import { invalidateModelsCache } from "@/lib/models-cache";
import { getOmpRuntime, refreshOmpRuntime } from "@/lib/omp-runtime";
import { readProviderPreferences, setProviderDisabled, setProviderOrder } from "@/lib/provider-preferences";

// GET /api/model-providers — { disabled, order, disabledLocked } from the global config.
export async function GET() {
  try {
    const { settings } = await getOmpRuntime();
    return Response.json(readProviderPreferences(settings));
  } catch (error) {
    return modelPresetErrorResponse(error);
  }
}

/**
 * PUT /api/model-providers  body: { provider, disabled } or { order }
 *
 * `disabled` adds or removes one provider id in `disabledProviders`; `order` replaces
 * `modelProviderOrder`. omp's registry reads `disabledProviders` when it lists models, so
 * a switch also reloads the shared registry; the order only ranks providers at read time.
 */
export async function PUT(req: Request) {
  const rejected = rejectUntrustedJsonWrite(req);
  if (rejected) return rejected;
  try {
    const body = await req.json() as { provider?: unknown; disabled?: unknown; order?: unknown };
    const { settings } = await getOmpRuntime();
    if (Array.isArray(body.order)) {
      if (!body.order.every((id) => typeof id === "string" && id.trim())) throw new ModelPresetError("order must list provider ids", 400);
      await setProviderOrder(settings, body.order.map((id: string) => id.trim()));
    } else {
      const provider = typeof body.provider === "string" ? body.provider.trim() : "";
      if (!provider) throw new ModelPresetError("provider required", 400);
      if (typeof body.disabled !== "boolean") throw new ModelPresetError("disabled must be true or false", 400);
      try {
        await setProviderDisabled(settings, provider, body.disabled);
      } catch (error) {
        throw new ModelPresetError(error instanceof Error ? error.message : String(error), 409);
      }
      await refreshOmpRuntime();
    }
    invalidateModelsCache();
    return Response.json(readProviderPreferences(settings));
  } catch (error) {
    return modelPresetErrorResponse(error);
  }
}
