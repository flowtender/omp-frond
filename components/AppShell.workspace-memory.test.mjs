import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import React from "react";
import { Window } from "happy-dom";
import { createJiti } from "jiti";

// Moving between projects, sessions and fresh composers keeps each project's
// unsent draft and its last-open session. These tests run the real AppShell as
// a hook (no renderer) and drive it the way its children do: through the
// callbacks it hands the session sidebar and the chat window, reading back what
// it renders into those children.
const shimPath = fileURLToPath(new URL("../hooks/__fixtures__/react-hook-shim.mjs", import.meta.url));
const jiti = createJiti(import.meta.url, { jsx: { runtime: "automatic" }, tsconfigPaths: true, alias: { react: shimPath } });
const { renderHook } = await import(shimPath);
const require = createRequire(import.meta.url);
const { AppRouterContext, LayoutRouterContext } = require("next/dist/shared/lib/app-router-context.shared-runtime");
const { SearchParamsContext } = require("next/dist/shared/lib/hooks-client-context.shared-runtime");
const internals = React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;

const { AppShell } = await jiti.import("./AppShell.tsx");
const { I18nProvider } = await jiti.import("@/hooks/useI18n");
const draftStore = await jiti.import("@/lib/draft-store");
const memory = await jiti.import("@/lib/workspace-memory");

// The shim renders hooks without a component tree, so no provider ever wraps
// them: read each context's value directly, and give the i18n context the
// value its real provider would compute.
internals.H.useContext = (context) => context._currentValue;
internals.H.use = (usable) => ("_currentValue" in usable ? usable._currentValue : usable);
function provideI18n() {
  const provider = renderHook(I18nProvider, { children: null }).result;
  const context = provider.type._context ?? provider.type;
  context._currentValue = provider.props.value;
}
LayoutRouterContext._currentValue = { parentCacheNode: { bfcacheId: "test" } };

const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
const settle = async () => { for (let index = 0; index < 10; index++) await new Promise((resolve) => setImmediate(resolve)); };

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

/** Every element in a rendered tree, in document order. Props that hold elements are followed too. */
function* elements(node) {
  if (Array.isArray(node)) {
    for (const child of node) yield* elements(child);
  } else if (node && typeof node === "object" && "props" in node && "type" in node) {
    yield node;
    for (const value of Object.values(node.props ?? {})) {
      if (value && typeof value === "object") yield* elements(value);
    }
  }
}

/**
 * Mounts the shell at `url` ("/?session=x"), in a desktop or phone viewport,
 * with a server that answers `routes(url)` first and the empty list otherwise.
 */
async function mountShell({ url = "/", mobile = false, routes = () => undefined } = {}) {
  const window = new Window({ url: `http://localhost${url}`, width: mobile ? 400 : 1400, height: 900 });
  const frames = [];
  const replaced = [];
  const requests = [];
  const globals = {
    window,
    document: window.document,
    navigator: window.navigator,
    localStorage: window.localStorage,
    sessionStorage: window.sessionStorage,
    matchMedia: window.matchMedia.bind(window),
    getComputedStyle: window.getComputedStyle.bind(window),
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
    IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} },
    MutationObserver: window.MutationObserver,
    requestAnimationFrame: (callback) => frames.push(callback),
    cancelAnimationFrame() {},
    IS_REACT_ACT_ENVIRONMENT: true,
    fetch: async (target, init) => {
      const path = String(target);
      requests.push({ path, method: init?.method ?? "GET", body: init?.body });
      return (await routes(path, init)) ?? json({ sessions: [] });
    },
  };
  const previous = Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  AppRouterContext._currentValue = {
    replace: (target) => {
      replaced.push(target);
      window.happyDOM.setURL(new URL(target, window.location.href).href);
    },
    push() {}, back() {}, forward() {}, refresh() {}, prefetch() {},
  };
  SearchParamsContext._currentValue = new URLSearchParams(new URL(`http://localhost${url}`).search);
  provideI18n();

  const hook = renderHook(AppShell, {});
  await settle();
  hook.flush();

  const shell = {
    window,
    frames,
    replaced,
    requests,
    hook,
    tree: () => { hook.flush(); return hook.result; },
    find(name) { return [...elements(shell.tree())].find((element) => element.type?.name === name); },
    /** The session sidebar's props, as of the latest render. */
    sidebar: () => shell.find("SessionSidebar").props,
    /** The chat window element (its `key` is the remount counter), or undefined while none is shown. */
    chat: () => shell.find("ChatWindow"),
    /** The bar above a fresh composer. */
    bar: () => shell.chat()?.props.newSessionContextBar,
    /** Runs `action` the way a child's event handler does, then renders what it changed. */
    async act(action) {
      const result = await action();
      await settle();
      hook.flush();
      return result;
    },
    async cwdChange(cwd, root = cwd, key = root) { await shell.act(() => shell.sidebar().onCwdChange(cwd, root, key)); },
    async select(session, ...rest) { await shell.act(() => shell.sidebar().onSelectSession(session, ...rest)); },
    async newSession(...args) { await shell.act(() => shell.sidebar().onNewSession(...args)); },
    /** The key the fresh composer keeps its unsent text under, or null when a session is open. */
    composerKey: () => shell.chat()?.props.newSessionDraftKey ?? null,
    close() {
      hook.unmount();
      window.happyDOM.abort();
      for (const [key, descriptor] of previous) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else delete globalThis[key];
      }
    },
  };
  return shell;
}

const clearDrafts = (...keys) => keys.forEach((key) => draftStore.clearDraft(key));

test("a linked session that is gone gets no other session in its place (#1168)", async (t) => {
  const lastOpen = { id: "p1-last", cwd: "/p1", projectKey: "/p1" };
  const otherLastOpen = { id: "p2-last", cwd: "/p2", projectKey: "/p2" };

  for (const [label, url] of [["from the URL", "/?session=gone"], ["from this tab's memory", "/"]]) {
    await t.test(label, async () => {
      const shell = await mountShell({ url });
      try {
        memory.setLastOpenSession("/p1", lastOpen.id);
        memory.setLastOpenSession("/p2", otherLastOpen.id);
        await shell.act(() => shell.sidebar().onSessionsChange([lastOpen, otherLastOpen]));

        // The sidebar's first load: its null cwd, the initial session missing
        // from its list, then the most recent project, then its hydrated key.
        await shell.cwdChange(null);
        await shell.act(() => shell.sidebar().onInitialRestoreDone());
        await shell.cwdChange("/p1");
        await shell.cwdChange("/p1", "/p1", "/p1-key");
        if (url.includes("session=")) {
          assert.equal(shell.chat().props.session, null, "a fresh composer, not the project's last session");
          assert.equal(shell.chat().props.newSessionCwd, "/p1");
          assert.ok(!shell.replaced.some((target) => target.includes("session=")), `no other session's URL: ${shell.replaced.join(", ")}`);
        } else {
          assert.equal(shell.chat().props.session?.id, lastOpen.id, "a fresh tab's fallback");
          assert.ok(shell.replaced.includes(`?session=${lastOpen.id}`));
        }

        // Ordinary project switches keep their restore.
        await shell.cwdChange("/p2");
        assert.equal(shell.chat().props.session?.id, otherLastOpen.id);
      } finally {
        shell.close();
      }
    });
  }
});

/** The right panel as the shell renders it: the open file tabs and whether the panel is showing. */
function filePanel(shell) {
  const all = [...elements(shell.tree())];
  const tabBar = all.find((element) => element.type?.name === "TabBar");
  const panel = all.find((element) => element.props?.id === "file-panel");
  return { tabs: tabBar.props.tabs.map((tab) => tab.id), open: panel.props.className.includes("right-panel-open") };
}

test("New restores the draft after session navigation and workspace auto-restore", async (t) => {
  for (const rememberedCwd of ["/draft-project", "/draft-project-worktree"]) {
    await t.test(`remembered session cwd: ${rememberedCwd}`, async () => {
      const cwd = "/draft-project";
      const session = { id: "remembered", cwd: rememberedCwd, projectKey: cwd };
      const sessionList = deferred();
      const shell = await mountShell({
        url: `/?cwd=${encodeURIComponent(cwd)}`,
        routes: (path) => {
          if (path === "/api/cwd/validate") return json({ cwd });
          if (path.startsWith("/api/sessions")) return sessionList.promise;
          return undefined;
        },
      });
      try {
        memory.setLastOpenSession(cwd, session.id);
        // The sidebar adopts the requested cwd.
        await shell.cwdChange(cwd);
        assert.equal(shell.chat().props.newSessionCwd, cwd);

        const draft = { value: "unsent project draft", images: [{ data: "aGVsbG8=", mimeType: "image/png" }] };
        draftStore.setDraft(shell.composerKey(), draft);
        await shell.select({ ...session, cwd });
        assert.equal(shell.composerKey(), null, "a session is open, so no fresh composer holds the draft");

        await shell.newSession("direct-return", cwd);
        assert.deepEqual(draftStore.getDraft(shell.composerKey()), draft);

        await shell.select({ ...session, cwd });
        await shell.cwdChange("/other-project");
        await shell.cwdChange(cwd);
        assert.deepEqual(draftStore.getDraft(shell.composerKey()), draft);

        // The remembered session's list arrives and the project restores it.
        sessionList.resolve(json({ sessions: [session] }));
        await settle();
        assert.equal(shell.chat().props.session?.id, session.id);

        await shell.newSession("after-auto-restore", cwd);
        assert.deepEqual(draftStore.getDraft(shell.composerKey()), draft);
        clearDrafts(shell.composerKey());
      } finally {
        shell.close();
      }
    });
  }
});

test("New in another project adopts it up front and parks the composer's draft", async () => {
  const shell = await mountShell({
    url: "/?cwd=%2Fp1",
    routes: (path) => (path === "/api/cwd/validate" ? json({ cwd: "/p1" }) : undefined),
  });
  try {
    await shell.cwdChange("/p1");
    await shell.act(() => shell.sidebar().onOpenFile("/p1/notes.md", "notes.md"));
    assert.deepEqual(filePanel(shell), { tabs: ["file:/p1/notes.md"], open: true });
    const draft = { value: "half-written in p1", images: [] };
    draftStore.setDraft(shell.composerKey(), draft);

    // Ctrl+Alt+N (no key) in the same cwd keeps the project and its file tabs.
    await shell.newSession("kb-1", "/p1");
    assert.deepEqual(filePanel(shell), { tabs: ["file:/p1/notes.md"], open: true });
    draftStore.setDraft(shell.composerKey(), draft);

    // A group's "+" in another project: adopted before the sidebar reports the cwd.
    const remounts = shell.chat().key;
    await shell.newSession("p2-new", "/p2", "/p2-key");
    assert.deepEqual(filePanel(shell), { tabs: [], open: false }, "the p1 file tabs are parked");
    assert.equal(shell.chat().props.newSessionCwd, "/p2");
    assert.notEqual(shell.chat().key, remounts);
    assert.deepEqual(draftStore.getDraft("parked-new:/p1"), draft, "the p1 composer's draft is parked, not dropped");

    // The sidebar's report of that cwd is neither a switch nor a second remount.
    const adopted = shell.chat().key;
    await shell.cwdChange("/p2", "/p2", "/p2-key");
    assert.equal(shell.chat().key, adopted);
    assert.equal(shell.chat().props.newSessionCwd, "/p2");

    // Coming back to p1 brings its file tabs and its draft back.
    await shell.cwdChange("/p1", "/p1", "/p1");
    assert.deepEqual(filePanel(shell), { tabs: ["file:/p1/notes.md"], open: true });
    assert.deepEqual(draftStore.getDraft(shell.composerKey()), draft);
    clearDrafts(shell.composerKey(), "parked-new:/p1");
  } finally {
    shell.close();
  }
});

const validates = (cwd) => (path) => (path === "/api/cwd/validate" ? json({ cwd }) : undefined);

/** A sidebar that starts a new session where asked, as the real one does through `onNewSession`. */
function installSidebarControl(shell, { starts = [], opened = [] } = {}) {
  let started = 0;
  shell.sidebar().controlRef.current = {
    startNewSessionIn: (target) => {
      starts.push(target);
      shell.sidebar().onNewSession(`bar-${++started}`, target.cwd, target.projectKey, target.carryComposer ? { carryComposer: true } : undefined);
    },
    createWorktree: async (_project, branch) => ({ path: `/work/app-worktrees/${branch.replace("/", "-")}` }),
    openFolderForNewSession: (onPick) => opened.push(onPick),
  };
  return { starts, opened };
}

test("the composer's bar moves the fresh composer's draft and model picks instead of parking them", async () => {
  const choices = { model: { provider: "custom", modelId: "fast" }, thinkingLevel: "high" };
  const shell = await mountShell({ url: "/?cwd=%2Fp1", routes: validates("/p1") });
  try {
    await shell.cwdChange("/p1");
    await shell.act(() => shell.chat().props.onNewSessionChoicesChange(choices));
    const draft = { value: "half-written in p1", images: [{ data: "aGVsbG8=", mimeType: "image/png" }] };
    const parkedInP2 = { value: "parked in p2", images: [] };
    const firstKey = shell.composerKey();
    draftStore.setDraft(firstKey, draft);
    draftStore.setDraft("parked-new:/p2", parkedInP2);

    // Another project from the bar: the draft and the picks go along, nothing is parked.
    const remounts = shell.chat().key;
    await shell.newSession("p2-new", "/p2", "/p2-key", { carryComposer: true });
    assert.deepEqual(draftStore.getDraft("new:p2-new:/p2"), draft, "text and images move to the new composer");
    assert.equal(draftStore.getDraft(firstKey), null);
    assert.equal(draftStore.getDraft("parked-new:/p1"), null, "nothing is left parked in the old cwd");
    assert.deepEqual(draftStore.getDraft("parked-new:/p2"), parkedInP2, "the target's parked draft stays parked, never merged");
    assert.equal(shell.chat().props.initialNewSessionChoices, choices);
    assert.equal(shell.composerKey(), "new:p2-new:/p2");
    assert.equal(shell.chat().props.newSessionCwd, "/p2");
    assert.notEqual(shell.chat().key, remounts);
    // The sidebar's report of that cwd is neither a switch nor a second remount.
    const moved = shell.chat().key;
    await shell.cwdChange("/p2", "/p2", "/p2-key");
    assert.equal(shell.chat().key, moved);

    // Nothing typed: the target's parked draft comes back, as it does without the bar.
    draftStore.clearDraft("new:p2-new:/p2");
    await shell.act(() => shell.chat().props.onNewSessionChoicesChange(choices));
    await shell.newSession("p2-again", "/p2-worktree", "/p2-key", { carryComposer: true });
    assert.equal(draftStore.getDraft("new:p2-again:/p2-worktree"), null);
    draftStore.setDraft("parked-new:/p3", parkedInP2);
    await shell.newSession("p3-new", "/p3", "/p3-key", { carryComposer: true });
    assert.deepEqual(draftStore.getDraft("new:p3-new:/p3"), parkedInP2);

    // A mounted composer moves its own live text (what promoteNewSession uses too).
    const moves = [];
    shell.chat().props.chatInputRef.current = { rekeyDraft: (from, to) => moves.push([from, to]) };
    await shell.newSession("p4-new", "/p4", "/p4-key", { carryComposer: true });
    assert.deepEqual(moves, [["new:p3-new:/p3", "new:p4-new:/p4"]]);

    // Without the option (a group's "+") the draft is parked as before, and no picks go along.
    shell.chat().props.chatInputRef.current = null;
    await shell.act(() => shell.chat().props.onNewSessionChoicesChange(choices));
    draftStore.setDraft("new:p4-new:/p4", draft);
    await shell.newSession("p5-new", "/p5", "/p5-key");
    assert.deepEqual(draftStore.getDraft("parked-new:/p4"), draft);
    assert.equal(draftStore.getDraft("new:p5-new:/p5"), null);
    assert.equal(shell.chat().props.initialNewSessionChoices, null);
  } finally {
    clearDrafts("parked-new:/p2", "parked-new:/p4", "new:p3-new:/p3");
    shell.close();
  }
});

test("the bar of the new composer shows the bar's own move until the sidebar reports it", async () => {
  const shell = await mountShell({ url: "/?cwd=%2Fwork%2Fapp", routes: validates("/work/app") });
  try {
    await shell.cwdChange("/work/app", "/work/app", "app-key");
    const { starts, opened } = installSidebarControl(shell);
    const app = { key: "app-key", root: "/work/app" };
    const main = { path: "/work/app", branch: "main", isMain: true };
    const report = { cwd: "/work/app", project: app, worktrees: [main], currentWorktreePath: main.path, projects: [app] };
    await shell.act(() => shell.sidebar().onNewSessionContextChange(report));
    assert.equal(shell.bar().props.context, report);

    // "New worktree…": the move keeps the branch it was created with, and the
    // first bar after it already lists that worktree as current.
    const created = await shell.bar().props.onCreateWorktree(app, "fix/login");
    await shell.act(() => shell.bar().props.onPick({ cwd: created.path, projectKey: app.key, projectRoot: app.root }, "worktree"));
    assert.equal(starts.length, 1);
    assert.equal(starts[0].carryComposer, true);
    assert.equal(shell.chat().props.newSessionCwd, created.path);
    assert.equal(shell.bar().props.initialFocus, "worktree");
    assert.deepEqual(shell.bar().props.context.project, app);
    assert.deepEqual(shell.bar().props.context.worktrees.at(-1), { path: created.path, branch: "fix/login", isMain: false });
    assert.equal(shell.bar().props.context.currentWorktreePath, created.path);

    // Another cwd's report leaves the move; the report of its cwd ends it.
    await shell.act(() => shell.sidebar().onNewSessionContextChange({ ...report }));
    assert.equal(shell.bar().props.context.currentWorktreePath, created.path);
    const caughtUp = { ...report, cwd: created.path, worktrees: [main, { path: created.path, branch: "fix/login", isMain: false }], currentWorktreePath: created.path };
    await shell.act(() => shell.sidebar().onNewSessionContextChange(caughtUp));
    assert.equal(shell.bar().props.context, caughtUp);
    await shell.act(() => shell.sidebar().onNewSessionContextChange({ ...report }));
    assert.equal(shell.bar().props.context.worktrees, null, "the ended move no longer adds its worktree to a later report");

    // Another project: its identity until the sidebar has resolved it.
    await shell.act(() => shell.bar().props.onPick({ cwd: "/elsewhere/lib", projectKey: "lib-key", projectRoot: "/elsewhere/lib" }, "project"));
    assert.equal(starts.length, 2);
    assert.equal(shell.bar().props.context.cwd, "/elsewhere/lib");
    assert.deepEqual(shell.bar().props.context.project, { key: "lib-key", root: "/elsewhere/lib" });

    // Refused moves leave nothing behind: the folder in use, and a session opened
    // before the folder picker answers.
    await shell.act(() => shell.bar().props.onPick({ cwd: "/elsewhere/lib", projectKey: "lib-key", projectRoot: "/elsewhere/lib" }, "project"));
    await shell.act(() => shell.bar().props.onOpenFolder(null));
    assert.equal(opened.length, 1);
    await shell.select({ id: "open", cwd: "/work/app", projectKey: app.key });
    await shell.act(() => opened[0]({ cwd: "/work/app", projectKey: app.key, projectRoot: app.root }));
    assert.equal(starts.length, 2);
    assert.equal(shell.chat().props.session?.id, "open");
  } finally {
    shell.close();
  }
});

test("a new session puts the caret in the fresh composer on desktop only (#1313)", async () => {
  const desktop = await mountShell({ url: "/?cwd=%2Fp1", routes: validates("/p1") });
  try {
    await desktop.cwdChange("/p1");
    const focused = [];
    const composer = { focus: () => focused.push("composer"), rekeyDraft() {} };
    desktop.chat().props.chatInputRef.current = composer;
    /** Frames asked for by the call, run as the browser would at its next paint. */
    const framesFrom = async (action) => {
      const before = desktop.frames.length;
      await action();
      const asked = desktop.frames.splice(before);
      asked.forEach((frame) => frame());
      return asked.length;
    };

    // Ctrl+Alt+N: the fresh composer takes the caret once it renders.
    assert.equal(await framesFrom(() => desktop.newSession("kb-1", "/p1")), 1);
    assert.deepEqual(focused, ["composer"]);

    // A dialog still open over the page (Settings) keeps the focus.
    const dialog = desktop.window.document.createElement("div");
    dialog.setAttribute("aria-modal", "true");
    const inDialog = desktop.window.document.createElement("button");
    dialog.append(inDialog);
    desktop.window.document.body.append(dialog);
    inDialog.focus();
    await framesFrom(() => desktop.newSession("kb-dialog", "/p1"));
    assert.deepEqual(focused, ["composer"]);
    inDialog.blur();

    // The bar's move keeps its control, so no caret request is made for it.
    installSidebarControl(desktop);
    assert.equal(await framesFrom(() => desktop.bar().props.onPick({ cwd: "/p2", projectKey: "/p2-key", projectRoot: "/p2" }, "worktree")), 0);
    assert.deepEqual(focused, ["composer"]);
  } finally {
    clearDrafts("parked-new:/p1", "parked-new:/p2");
    desktop.close();
  }

  // A phone never raises the keyboard uninvited.
  const phone = await mountShell({ url: "/?cwd=%2Fp1", mobile: true, routes: validates("/p1") });
  try {
    await phone.cwdChange("/p1");
    const focused = [];
    phone.chat().props.chatInputRef.current = { focus: () => focused.push("composer"), rekeyDraft() {} };
    const before = phone.frames.length;
    await phone.newSession("kb-2", "/p1");
    phone.frames.splice(before).forEach((frame) => frame());
    assert.deepEqual(focused, []);
  } finally {
    phone.close();
  }
});
