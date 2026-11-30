/** Web Worker that formats a whole JavaScript eval cell with Prettier, so a large cell never blocks the main thread. */

import { formatEvalJavaScript } from "./eval-code-format";

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<{ id: number; source: string }>) => unknown) | null;
  postMessage(message: { id: number; formatted: string }): void;
};

scope.onmessage = async ({ data }) => {
  scope.postMessage({ id: data.id, formatted: await formatEvalJavaScript(data.source) });
};
