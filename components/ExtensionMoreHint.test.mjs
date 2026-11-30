import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { jsx: { runtime: "automatic" }, tsconfigPaths: true });
const React = await jiti.import("react");
const { renderToStaticMarkup } = await jiti.import("react-dom/server");
const { ExtensionMoreHint } = await jiti.import("./ExtensionMoreHint.tsx");
const { I18nProvider } = await jiti.import("@/hooks/useI18n");

const render = (count) => renderToStaticMarkup(
  React.createElement(I18nProvider, null, React.createElement(ExtensionMoreHint, { count })),
);

test("shows how many more are waiting", () => {
  const html = render(2);
  assert.match(html, /\+2 more/);
  assert.match(html, /role="status"/);
});

test("renders nothing when none are waiting", () => {
  assert.equal(render(0), "");
  assert.equal(render(-1), "");
  assert.equal(render(Number.NaN), "");
});
