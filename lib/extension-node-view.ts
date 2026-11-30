/** Pi-tui node views of extension widgets and `ctx.ui.custom`: offline `renderBlock` at 92 columns, repaint on signal change, raw browser keys routed to the focused node (terminal backend order: ancestor `onKey`, then the widget); the clock never ticks, so spinners stay on one frame, and there is no mouse. */

import {
  batch,
  createRoot,
  effect,
  getOwner,
  isUiNode,
  runWithOwner,
  untrack,
  type JSXNode,
  type KeyEvent,
  type UiNode,
} from "@oh-my-pi/pi-tui";
import { bubbleKey, bubblePaste, pathTo } from "@oh-my-pi/pi-tui/dispatch";
import { decodeInput } from "@oh-my-pi/pi-tui/driver/input/decoder";
import { jsx } from "@oh-my-pi/pi-tui/jsx-runtime";
import { staticEnvironment } from "@oh-my-pi/pi-tui/term/paint";
import { renderBlock } from "@oh-my-pi/pi-tui/term/render";
import { widgetContext, widgetFor } from "@oh-my-pi/pi-tui/term/widgets";
import type { Theme } from "@oh-my-pi/pi-tui/theme/contract";

/** What a widget or `ctx.ui.custom` view draws with: rows at a width, optionally taking raw terminal input. */
export interface ExtensionViewComponent {
  render(width: number): unknown;
  handleInput?(data: string): void;
  dispose?(): void;
}

export type ExtensionRenderKind = "rows" | "nodes" | "invalid";

interface RowsLike {
  render(width: number): unknown;
  dispose?(): void;
  handleInput?(data: string): void;
}

function isRows(output: unknown): output is RowsLike {
  return (
    (typeof output === "object" || typeof output === "function")
    && output !== null
    && !isUiNode(output)
    && !Array.isArray(output)
    && "render" in output
    && typeof output.render === "function"
  );
}

/**
 * Sorts what an extension view factory returned: a `{ render(width) }` rows object, pi-tui nodes
 * (a node, string, number, accessor or array of them), or neither.
 */
export function classifyExtensionRender(output: unknown): ExtensionRenderKind {
  if (isRows(output)) return "rows";
  if (
    isUiNode(output)
    || typeof output === "string"
    || typeof output === "number"
    || typeof output === "function"
    || Array.isArray(output)
  ) return "nodes";
  return "invalid";
}

/** A reactive scope an extension view's signals, effects and nodes live in until the view closes. */
export interface ViewScope {
  run<T>(build: () => T): T;
  dispose(): void;
}

export function createViewScope(): ViewScope {
  return createRoot((dispose) => {
    const owner = getOwner();
    return { run: (build) => runWithOwner(owner, build), dispose };
  });
}

function rowsAsChild(rows: RowsLike): UiNode {
  return jsx("canvas", { paint: (width: number) => rows.render(width) }) as UiNode;
}

function toChild(output: unknown): JSXNode {
  if (output === undefined || output === null || typeof output === "boolean" || output === "") return undefined;
  if (typeof output === "string" || typeof output === "number" || typeof output === "function" || isUiNode(output)) {
    return output as JSXNode;
  }
  if (Array.isArray(output)) return output.map(toChild);
  if (isRows(output)) return rowsAsChild(output);
  throw new TypeError("Extension UI returned neither pi-tui nodes nor a { render(width) } rows object");
}

/** Exactly one root node: a single node as is, anything else in a `col`. */
function toRootNode(output: unknown): UiNode {
  if (isUiNode(output)) return output;
  return jsx("col", { children: toChild(output) }) as UiNode;
}

export interface NodeViewOptions {
  theme: Theme;
  columns: number;
  rows: number;
  /** The painted rows changed without the extension asking (a signal the nodes read changed). */
  requestRender: () => void;
  onError: (error: unknown) => void;
}

const sameRows = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((row, index) => row === b[index]);

/**
 * Paints pi-tui nodes to rows with pi-tui's offline renderer. Rows repaint on their own when a
 * signal the nodes read changes; raw terminal input from the browser reaches the focused node the
 * way the terminal backend routes keys (ancestor `onKey` handlers, then the focused widget).
 */
export function mountNodeView(output: unknown, scope: ViewScope, options: NodeViewOptions): ExtensionViewComponent {
  const { theme, columns, rows: screenRows, requestRender, onError } = options;
  const env = staticEnvironment(theme);
  const root = scope.run(() => toRootNode(output));
  const defaultFocus = () => (isUiNode(output) ? output : (root.children()[0] ?? root));
  let focused: UiNode = defaultFocus();
  env.setFocus(focused);

  let painted: string[] = [];
  let hasPainted = false;
  let handlingInput = false;
  let reportedError = false;

  const paint = (width: number): string[] => {
    try {
      return [...renderBlock(root, width, { env }).rows];
    } catch (error) {
      if (!reportedError) {
        reportedError = true;
        onError(error);
      }
      return [`Extension view render failed: ${error instanceof Error ? error.message : String(error)}`];
    }
  };

  scope.run(() => effect(() => {
    const next = paint(columns);
    const changed = hasPainted && !sameRows(painted, next);
    painted = next;
    hasPainted = true;
    // handleInput's caller emits the frame itself once the input is handled.
    if (changed && !handlingInput) requestRender();
  }));

  /** The focused node's path from the root; a view that replaced its focused node moves focus to the first node now on screen. */
  const focusedPath = (): UiNode[] => {
    let path = pathTo([root], focused);
    if (path.length === 0) {
      focused = defaultFocus();
      env.setFocus(focused);
      path = pathTo([root], focused);
    }
    return path;
  };
  const focus = (next: UiNode | null) => {
    focused = next ?? defaultFocus();
    env.setFocus(focused);
  };
  const contextFor = (path: readonly UiNode[]) => widgetContext(path, { focus, pageRows: Math.max(1, screenRows - 2) });

  const routeKey = (key: KeyEvent) => {
    if (key.kind === "release") return;
    const path = focusedPath();
    if (bubbleKey(path, key)) return;
    if (path.length > 0) widgetFor(focused)?.key?.(focused, key, contextFor(path));
  };

  return {
    render: (width) => (width === columns ? painted : untrack(() => paint(width))),
    handleInput: (data) => {
      handlingInput = true;
      try {
        batch(() => {
          for (const event of decodeInput(data)) {
            if (event.type === "key") routeKey(event.key);
            else if (event.type === "paste") {
              const path = focusedPath();
              if (!bubblePaste(path, event.paste) && path.length > 0) {
                widgetFor(focused)?.paste?.(focused, event.paste, contextFor(path));
              }
            }
          }
        });
      } finally {
        handlingInput = false;
      }
    },
    dispose: () => scope.dispose(),
  };
}

/**
 * The component a widget or custom view draws through: a rows object as it is (the scope dies with
 * it), nodes mounted on `scope`, or `undefined` when `output` is neither.
 */
export function adaptExtensionRender(
  output: unknown,
  scope: ViewScope,
  options: NodeViewOptions,
): ExtensionViewComponent | undefined {
  const kind = classifyExtensionRender(output);
  if (kind === "invalid") return undefined;
  if (kind === "nodes") return mountNodeView(output, scope, options);
  const rows = output as RowsLike;
  return {
    render: (width) => rows.render(width),
    ...(typeof rows.handleInput === "function" ? { handleInput: (data: string) => rows.handleInput?.(data) } : {}),
    dispose: () => {
      try {
        rows.dispose?.();
      } finally {
        scope.dispose();
      }
    },
  };
}
