"use client";

/** Loads the models a pinned role snapshot resolves to, so the composer shows the roles a chat runs on rather than the global ones. */

import { useEffect, useState } from "react";
import type { ModelRoleAssignment } from "@/lib/api-types";
import type { ChatRolesSnapshot } from "@/lib/model-role-edits";

/**
 * The role table for `snapshot` as `cwd` resolves it. Null with no snapshot (the
 * chat then follows the global roles), while the request loads, and when it fails.
 */
export function useChatRoleViews(
  cwd: string | null | undefined,
  snapshot: ChatRolesSnapshot | null,
  refreshKey?: number,
): ModelRoleAssignment[] | null {
  const [loaded, setLoaded] = useState<{ key: string; roles: ModelRoleAssignment[] } | null>(null);
  const requestKey = snapshot ? JSON.stringify({ cwd, snapshot, refreshKey }) : null;

  useEffect(() => {
    if (requestKey === null) return;
    const controller = new AbortController();
    const { cwd: requestCwd, snapshot: requestSnapshot } = JSON.parse(requestKey) as { cwd?: string | null; snapshot: ChatRolesSnapshot };
    fetch("/api/model-roles/resolve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...(requestCwd ? { cwd: requestCwd } : {}), modelRoles: requestSnapshot }),
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const body = await response.json() as { roles: ModelRoleAssignment[] };
        setLoaded({ key: requestKey, roles: body.roles });
      })
      .catch(() => {});
    return () => controller.abort();
  }, [requestKey]);

  return loaded && loaded.key === requestKey ? loaded.roles : null;
}
