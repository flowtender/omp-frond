"use client";

/** A React hook that polls the server each minute for the subscription usage of the active model's provider account and of every other provider account. */

import { useEffect, useState } from "react";
import { NO_PROVIDER_USAGE, type ProviderUsageOverview } from "@/lib/provider-usage-types";

// The server answers from omp's five-minute report cache, so a minute keeps
// the countdowns fresh without reaching the provider more often than omp does.
const POLL_INTERVAL_MS = 60_000;

/** Subscription usage for the account behind `model` and for every other provider; without a model, only the others. */
export function useProviderUsage(
  model: { provider: string; modelId: string } | null,
  sessionId: string | undefined,
): ProviderUsageOverview {
  const [usage, setUsage] = useState<ProviderUsageOverview>(NO_PROVIDER_USAGE);
  const provider = model?.provider;
  const modelId = model?.modelId;

  useEffect(() => {
    setUsage(NO_PROVIDER_USAGE);
    const query = new URLSearchParams();
    if (provider) query.set("provider", provider);
    if (modelId) query.set("model", modelId);
    if (sessionId) query.set("session", sessionId);
    let controller: AbortController | null = null;
    const load = async () => {
      if (document.visibilityState === "hidden") return;
      controller?.abort();
      controller = new AbortController();
      try {
        const res = await fetch(`/api/provider-usage?${query}`, { signal: controller.signal });
        if (!res.ok) return;
        setUsage(await res.json() as ProviderUsageOverview);
      } catch {
        // Usage is advisory: keep the last report until the next poll.
      }
    };
    void load();
    const timer = setInterval(load, POLL_INTERVAL_MS);
    document.addEventListener("visibilitychange", load);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
      controller?.abort();
    };
  }, [provider, modelId, sessionId]);

  return usage;
}
