import assert from "node:assert/strict";
import test from "node:test";

import { isBlockingExtensionUiRequest } from "./extension-ui-request.ts";

test("only the methods a person has to answer count as blocking", () => {
  const blocking = [
    { type: "extension_ui_request", id: "select", method: "select", title: "Choose", options: ["A"] },
    { type: "extension_ui_request", id: "confirm", method: "confirm", title: "Run?", message: "Details" },
    { type: "extension_ui_request", id: "input", method: "input", title: "Value" },
    { type: "extension_ui_request", id: "editor", method: "editor", title: "Edit" },
    { type: "extension_ui_request", id: "ask", method: "ask", questions: [] },
    { type: "extension_ui_request", id: "form", method: "form", form: {} },
    { type: "extension_ui_request", id: "plan", method: "plan_review", title: "Plan", planFilePath: "p.md", planContent: "" },
    { type: "extension_ui_request", id: "open-panel", method: "custom", lines: ["panel"] },
  ];
  for (const request of blocking) assert.equal(isBlockingExtensionUiRequest(request), true, request.method);

  // Everything the TUI does not wait on, plus a custom panel that has closed:
  // a host showing these as a parked run would strand the session's own spinner.
  const passive = [
    { type: "extension_ui_request", id: "notify", method: "notify", message: "Informational" },
    { type: "extension_ui_request", id: "status", method: "setStatus", statusKey: "k" },
    { type: "extension_ui_request", id: "widget", method: "setWidget", widgetKey: "k" },
    { type: "extension_ui_request", id: "title", method: "setTitle", title: "T" },
    { type: "extension_ui_request", id: "editor-text", method: "set_editor_text", text: "x" },
    { type: "extension_ui_request", id: "closed-panel", method: "custom", lines: [], closed: true },
  ];
  for (const request of passive) assert.equal(isBlockingExtensionUiRequest(request), false, request.method);
});
