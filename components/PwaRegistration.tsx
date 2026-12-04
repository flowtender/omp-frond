"use client";

/** Registers the service worker, which caches assets in production builds and nothing in development. */

import { useEffect } from "react";

const DEVELOPMENT = process.env.NODE_ENV !== "production";

function serviceWorkerUrl(): string {
  const params = new URLSearchParams({ v: process.env.NEXT_PUBLIC_APP_VERSION ?? "dev" });
  // public/sw.js caches nothing when registered with ?dev.
  if (DEVELOPMENT) params.set("dev", "1");
  return `/sw.js?${params}`;
}

export function PwaRegistration() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;

    // A production worker left on this origin may have served this page's
    // chunks from its cache. The dev worker deletes those caches when it takes
    // control, so reload then; the reloaded page is controlled by the dev worker.
    const reload = () => window.location.reload();
    const controller = navigator.serviceWorker.controller;
    if (DEVELOPMENT && controller && !new URL(controller.scriptURL).searchParams.has("dev")) {
      navigator.serviceWorker.addEventListener("controllerchange", reload, { once: true });
    }

    const register = () => {
      void navigator.serviceWorker.register(serviceWorkerUrl(), {
        scope: "/",
        updateViaCache: "none",
      }).catch((error: unknown) => {
        console.error("Failed to register the omp-frond service worker:", error);
      });
    };

    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", reload);
      window.removeEventListener("load", register);
    };
  }, []);

  return null;
}
