/** Renders a styled transcript box in React, tagging it with a context or response kind for CSS hooks. */

import type { ComponentProps } from "react";

/** A visible transcript box, not its surrounding metadata or row spacing. */
export function TranscriptBlock({ kind = "context", ...props }: ComponentProps<"div"> & { kind?: "context" | "response" | null }) {
  return <div {...props} data-transcript-block={kind ?? undefined} />;
}
