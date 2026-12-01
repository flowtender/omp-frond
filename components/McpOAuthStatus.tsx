"use client";

/** Shows the step an MCP server's OAuth sign-in waits on, with a Cancel button. */

import { useState } from "react";
import type { McpOAuth } from "@/hooks/useMcpOAuth";
import { OAuthPastePanel } from "./OAuthPastePanel";

const TEXT_STYLE = { margin: 0, fontSize: 12, lineHeight: 1.5 } as const;

export function McpOAuthStatus({ oauth }: { oauth: McpOAuth }) {
  const [address, setAddress] = useState("");
  const { state } = oauth;
  if (state.phase === "idle") return null;
  const cancel = oauth.working
    ? <button type="button" onClick={oauth.cancel} style={{ alignSelf: "flex-start", fontSize: 11 }}>Cancel</button>
    : null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {state.phase === "starting" && <p style={{ ...TEXT_STYLE, color: "var(--text-muted)" }}>Contacting the server…</p>}
      {state.phase === "progress" && <p style={{ ...TEXT_STYLE, color: "var(--text-muted)" }}>{state.message}</p>}
      {state.phase === "success" && <p style={{ ...TEXT_STYLE, color: "#4ade80" }}>Signed in.</p>}
      {state.phase === "error" && <p style={{ ...TEXT_STYLE, color: "#f87171" }}>{state.message}</p>}
      {state.phase === "auth" && (
        <>
          <OAuthPastePanel
            message="Approve access in the browser. If the page it ends on fails to load, copy that address from the address bar and paste it below."
            hint={(
              <>
                If no browser window opened,{" "}
                <a href={state.url} target="_blank" rel="noopener noreferrer">open the sign-in page</a>.
                {state.instructions ? ` ${state.instructions}` : ""}
              </>
            )}
            value={address}
            placeholder="http://localhost:…/callback?code=…"
            submitLabel="Submit"
            inputLabel="Redirected address"
            onValueChange={setAddress}
            onSubmit={() => { void oauth.submit(address); setAddress(""); }}
          />
          {state.pasted && <p style={{ ...TEXT_STYLE, color: "var(--text-muted)" }}>Sent. If nothing happens, the address did not belong to this sign-in; copy it again.</p>}
        </>
      )}
      {cancel}
    </div>
  );
}
