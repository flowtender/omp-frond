"use client";

/** A React hook that loads omp's model presets for a working directory, re-reading them when the model configuration changes. */

import { useEffect, useState } from "react";
import type { ModelPresetsResponse } from "@/lib/api-types";

export function useModelPresets(cwd: string | null, refreshKey: number | undefined): ModelPresetsResponse["presets"] {
  const [presets, setPresets] = useState<ModelPresetsResponse["presets"]>([]);

  useEffect(() => {
    const controller = new AbortController();
    const query = cwd ? `?cwd=${encodeURIComponent(cwd)}` : "";
    fetch(`/api/model-presets${query}`, { signal: controller.signal })
      .then(async (response) => {
        const data = await response.json() as ModelPresetsResponse;
        if (response.ok && !controller.signal.aborted) setPresets(data.presets);
      })
      .catch(() => {
        // The chip stays on its last list; the Settings panel reports load errors.
      });
    return () => controller.abort();
  }, [cwd, refreshKey]);

  return presets;
}
