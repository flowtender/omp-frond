"use client";

/** Settings › Prompts: edits the files omp reads its system prompt from and the user-level model templates, one tab per file, with a rendered preview of the base prompt and of templates. */

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { sendAgentCommand, type RuntimeSessionBinding } from "@/lib/agent-client";
import type {
  PromptBlockId,
  PromptBlockView,
  PromptBlocksResponse,
  PromptFileConflictResponse,
  PromptFileSaveResponse,
  PromptPreviewResult,
  PromptTemplatesView,
} from "@/lib/api-types";
import { PromptEditorDialog } from "./PromptEditorDialog";
import {
  fileNameOf,
  initialTabPath,
  matchingTemplatePattern,
  needsBlankPromptConfirmation,
  newFilePath,
  previewKindOf,
  suggestedTemplateFileName,
  tabForFile,
  tabTone,
  templateFileProblem,
  templateTabs,
  typedDirectoryProblem,
  type PromptNewFile,
  type PromptTab,
} from "./prompt-editor-helpers";
import { ApplyToChatOffer } from "./ApplyToChatOffer";
import { ConfigButton } from "./SettingsUi";

type PromptView = PromptBlockId | "templates";

const VIEW_IDS: readonly PromptView[] = ["base", "append", "title", "templates"];
const PREVIEW_DEBOUNCE_MS = 400;
const TEMPLATES_URL = "/api/prompt-files/templates";
const JSON_HEADERS = { "Content-Type": "application/json" };

interface Draft {
  content: string;
  /** The hash the tab had when editing began, which the save sends so a change made meanwhile is caught. */
  baseHash: string | null;
}

type Dialog =
  | { kind: "blank"; tab: PromptTab }
  | { kind: "conflict"; tab: PromptTab; current: PromptFileConflictResponse };

type PreviewState = { status: "idle" } | { status: "loading" } | { status: "done"; result: PromptPreviewResult } | { status: "failed"; message: string };

interface Props {
  cwd: string;
  sessionId: string | null;
  chatName?: string;
  runtimeId?: string;
  openingId?: string;
  onRuntimeIdentity?: RuntimeSessionBinding["onIdentity"];
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<{ status: number; ok: boolean; body: T & { error?: string } }> {
  const response = await fetch(url, init);
  const body = (await response.json().catch(() => ({}))) as T & { error?: string };
  return { status: response.status, ok: response.ok, body };
}

export function PromptsSettings({ cwd, sessionId, chatName, runtimeId, openingId, onRuntimeIdentity }: Props) {
  const { t } = useI18n();
  const modelListId = useId();
  const [blocks, setBlocks] = useState<PromptBlockView[] | null>(null);
  const [templates, setTemplates] = useState<PromptTemplatesView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [viewId, setViewId] = useState<PromptView>("base");
  const [selected, setSelected] = useState<Partial<Record<PromptView, string>>>({});
  const [extraTabs, setExtraTabs] = useState<Array<{ blockId: PromptBlockId; tab: PromptTab }>>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [applyPending, setApplyPending] = useState(false);
  const [adding, setAdding] = useState(false);
  const [typedDirectory, setTypedDirectory] = useState("");
  const [newBaseFile, setNewBaseFile] = useState<PromptNewFile>("SYSTEM.md");
  const [newPattern, setNewPattern] = useState("");
  /** `null` until the user edits the file name, so the proposal keeps following the pattern. */
  const [newFileName, setNewFileName] = useState<string | null>(null);
  const [modelSuggestions, setModelSuggestions] = useState<string[]>([]);
  const [activeModel, setActiveModel] = useState<string | undefined>(undefined);
  const [addProblem, setAddProblem] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewState>({ status: "idle" });
  const binding = useRef<RuntimeSessionBinding>({ current: null });
  binding.current.current = runtimeId ?? binding.current.current;
  binding.current.openingId = openingId;
  binding.current.onIdentity = onRuntimeIdentity;

  const load = useCallback(async () => {
    try {
      const { ok, body } = await requestJson<PromptBlocksResponse>(`/api/prompt-files?cwd=${encodeURIComponent(cwd)}`);
      if (!ok) throw new Error(body.error ?? "Could not load the prompt files");
      setBlocks(body.blocks);
      setTemplates(body.templates);
      setLoadError(null);
    } catch (error) {
      setLoadError(errorText(error));
    }
  }, [cwd]);
  useEffect(() => { void load(); }, [load]);

  // The open chat's model marks the template tab omp applies to it; opening a dormant chat's state is what the preview does too.
  useEffect(() => {
    if (viewId !== "templates" || !sessionId) return;
    let current = true;
    sendAgentCommand<{ model?: { provider: string; id: string } }>(sessionId, { type: "get_state" }, binding.current)
      .then((state) => { if (current) setActiveModel(state?.model ? `${state.model.provider}/${state.model.id}` : undefined); })
      .catch(() => { if (current) setActiveModel(undefined); });
    return () => { current = false; };
  }, [viewId, sessionId]);

  // Model ids only suggest a fragment; the user can type any.
  useEffect(() => {
    if (!adding || viewId !== "templates" || modelSuggestions.length > 0) return;
    let current = true;
    requestJson<{ modelList?: Array<{ id: string }> }>(`/api/models?cwd=${encodeURIComponent(cwd)}`)
      .then(({ body }) => { if (current) setModelSuggestions([...new Set((body.modelList ?? []).map((model) => model.id))]); })
      .catch(() => undefined);
    return () => { current = false; };
  }, [adding, viewId, cwd, modelSuggestions.length]);

  const block = viewId === "templates" ? undefined : blocks?.find((item) => item.id === viewId);
  const activePattern = matchingTemplatePattern(templates?.entries.map((entry) => entry.pattern) ?? [], activeModel);
  const tabs = useMemo((): PromptTab[] => {
    if (viewId === "templates") return templateTabs(templates?.entries ?? [], activePattern);
    if (!block) return [];
    const extras = extraTabs
      .filter((extra) => extra.blockId === block.id && !block.candidates.some((candidate) => candidate.path === extra.tab.path))
      .map((extra) => extra.tab);
    return [...block.candidates, ...extras];
  }, [viewId, block, extraTabs, templates, activePattern]);
  const defaultPath = viewId === "templates" ? tabs.find((item) => item.state === "winner")?.path : block && initialTabPath(block);
  const tab = tabs.find((item) => item.path === (selected[viewId] ?? defaultPath)) ?? tabs[0];
  const draft = tab ? drafts[tab.path] : undefined;
  const content = draft?.content ?? tab?.content ?? "";
  const dirty = draft !== undefined;
  const readOnly = tab?.editable === false;
  const previewKind = viewId === "templates" ? "template" : tab ? previewKindOf(tab.path) : "text";
  const previews = viewId === "base" || viewId === "templates";
  const baseWinnerPath = blocks?.find((item) => item.id === "base")?.winnerPath ?? null;
  const problem = viewId === "templates" && tab ? templateFileProblem(tab) : null;

  const edit = (value: string) => {
    if (!tab) return;
    setDrafts((current) => {
      const next = { ...current };
      if (value === tab.content) delete next[tab.path];
      else next[tab.path] = { content: value, baseHash: current[tab.path]?.baseHash ?? tab.hash };
      return next;
    });
  };

  const discard = (path: string) => setDrafts((current) => {
    const next = { ...current };
    delete next[path];
    return next;
  });

  // omp renders the base prompt and model templates; the append and title files are used as written.
  useEffect(() => {
    if (!previews || !tab || content.trim() === "") {
      setPreview({ status: "idle" });
      return;
    }
    let current = true;
    setPreview({ status: "loading" });
    const timer = setTimeout(async () => {
      try {
        const result = sessionId
          ? await sendAgentCommand<PromptPreviewResult>(sessionId, { type: "preview_system_prompt", kind: previewKind, draft: content }, binding.current)
          : (await requestJson<PromptPreviewResult>("/api/prompt-files/preview", {
            method: "POST",
            headers: JSON_HEADERS,
            body: JSON.stringify({ cwd, kind: previewKind, draft: content }),
          })).body;
        if (current) setPreview({ status: "done", result });
      } catch (error) {
        if (current) setPreview({ status: "failed", message: errorText(error) });
      }
    }, PREVIEW_DEBOUNCE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [previews, tab, content, previewKind, sessionId, cwd]);

  const performSave = async (target: PromptTab, force: boolean) => {
    const pending = drafts[target.path];
    if (!pending) return;
    setSaving(true);
    setSaveError(null);
    try {
      const { status, ok, body } = await requestJson<PromptFileSaveResponse & PromptFileConflictResponse>("/api/prompt-files", {
        method: "PUT",
        headers: JSON_HEADERS,
        body: JSON.stringify({ cwd, path: target.path, content: pending.content, baseHash: pending.baseHash, force }),
      });
      if (status === 409) {
        setDialog({ kind: "conflict", tab: target, current: body });
        return;
      }
      if (!ok) throw new Error(body.error ?? `HTTP ${status}`);
      setExtraTabs((current) => current.map((extra) => extra.tab.path === target.path
        ? { ...extra, tab: { ...extra.tab, exists: true, content: pending.content, hash: body.hash } }
        : extra));
      discard(target.path);
      setApplyPending(true);
      await load();
    } catch (error) {
      setSaveError(errorText(error));
    } finally {
      setSaving(false);
    }
  };

  const save = () => {
    if (!tab || !draft) return;
    if (needsBlankPromptConfirmation(tab.path, draft.content)) setDialog({ kind: "blank", tab });
    else void performSave(tab, false);
  };

  const adoptDiskVersion = async (target: PromptTab, current: PromptFileConflictResponse) => {
    setExtraTabs((list) => list.map((extra) => extra.tab.path === target.path
      ? { ...extra, tab: { ...extra.tab, exists: current.content !== null, content: current.content ?? "", hash: current.hash } }
      : extra));
    discard(target.path);
    await load();
  };

  const openFile = (filePath: string) => {
    if (!block) return;
    const added = tabForFile(block, filePath);
    if (!block.candidates.some((candidate) => candidate.path === added.path)) {
      setExtraTabs((current) => current.some((extra) => extra.tab.path === added.path) ? current : [...current, { blockId: block.id, tab: added }]);
    }
    setSelected((current) => ({ ...current, [block.id]: added.path }));
    setAdding(false);
    setAddProblem(null);
    setTypedDirectory("");
  };

  const addTypedDirectory = () => {
    if (!block) return;
    const directory = typedDirectory.trim();
    const typedProblem = typedDirectoryProblem(block, directory);
    if (typedProblem) setAddProblem(t(`prompts.add.problem.${typedProblem}`));
    else openFile(newFilePath(block, directory, newBaseFile));
  };

  const addTemplate = async () => {
    const pattern = newPattern.trim();
    setAddProblem(null);
    try {
      const { ok, body } = await requestJson<PromptTemplatesView>(TEMPLATES_URL, {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ pattern, fileName: newFileName ?? suggestedTemplateFileName(pattern) }),
      });
      if (!ok) throw new Error(body.error ?? "Could not add the template");
      setTemplates(body);
      setApplyPending(true);
      const added = body.entries.find((entry) => entry.pattern === pattern);
      if (added) setSelected((current) => ({ ...current, templates: added.path }));
      setAdding(false);
      setNewPattern("");
      setNewFileName(null);
    } catch (error) {
      setAddProblem(errorText(error));
    }
  };

  const removeTemplate = async (target: PromptTab) => {
    setSaveError(null);
    try {
      const { ok, body } = await requestJson<PromptTemplatesView>(TEMPLATES_URL, {
        method: "DELETE",
        headers: JSON_HEADERS,
        body: JSON.stringify({ pattern: target.pattern }),
      });
      if (!ok) throw new Error(body.error ?? "Could not remove the template");
      setTemplates(body);
      discard(target.path);
      setApplyPending(true);
    } catch (error) {
      setSaveError(errorText(error));
    }
  };

  if (loadError && !blocks) return <div className="prompt-editor-empty" role="alert">{loadError}</div>;
  if (!blocks || !templates) return <div className="prompt-editor-empty">{t("prompts.loading")}</div>;

  return (
    <div className="prompt-editor">
      <header className="prompt-editor-header">
        <h2 className="prompt-editor-title">{t("prompts.title")}</h2>
        <p className="prompt-editor-description">{t("prompts.description")}</p>
      </header>

      <ApplyToChatOffer
        pending={applyPending}
        onDone={() => setApplyPending(false)}
        command="refresh_system_prompt"
        chatName={chatName}
        sessionId={sessionId}
        runtimeId={runtimeId}
        openingId={openingId}
        onRuntimeIdentity={onRuntimeIdentity}
      />

      <div role="group" aria-label={t("prompts.blocks")} className="config-scope-switch is-small prompt-editor-blocks">
        {VIEW_IDS.map((id) => (
          <button key={id} type="button" aria-pressed={id === viewId} className="config-scope-switch-option" onClick={() => { setViewId(id); setAdding(false); setAddProblem(null); }}>
            {t(`prompts.block.${id}`)}
          </button>
        ))}
      </div>
      <p className="prompt-editor-block-description">{t(`prompts.blockDescription.${viewId}`)}</p>
      {viewId === "templates" && baseWinnerPath && <p role="status" className="prompt-editor-hint">{t("prompts.templates.baseOverrides")}</p>}

      <div role="tablist" aria-label={t("prompts.files")} className="prompt-editor-tabs">
        {tabs.map((item) => {
          const itemProblem = item.pattern === undefined ? null : templateFileProblem(item);
          return (
            <button
              key={item.path}
              type="button"
              role="tab"
              aria-selected={item.path === tab?.path}
              data-tone={tabTone(item.state)}
              title={item.path}
              className="prompt-editor-tab"
              onClick={() => { setSelected((current) => ({ ...current, [viewId]: item.path })); setAdding(false); }}
            >
              <span>{t(`prompts.level.${item.level}`)} · {item.pattern ?? fileNameOf(item.path)}</span>
              {item.providerId !== "native" && <span className="prompt-editor-tab-provider">{item.providerName}</span>}
              {itemProblem && <span className="prompt-editor-tab-warning" role="img" aria-label={t(`prompts.templates.${itemProblem}`)} title={t(`prompts.templates.${itemProblem}`)}>⚠</span>}
              {drafts[item.path] && <span className="prompt-editor-tab-dirty" aria-label={t("prompts.unsaved")}>●</span>}
            </button>
          );
        })}
        <button type="button" role="tab" aria-selected={adding} aria-label={t(viewId === "templates" ? "prompts.templates.add.open" : "prompts.add.open")} title={t(viewId === "templates" ? "prompts.templates.add.open" : "prompts.add.open")} className="prompt-editor-tab prompt-editor-tab-add" onClick={() => setAdding((open) => !open)}>+</button>
      </div>

      {adding && block && (
        <div className="prompt-editor-add">
          <div className="prompt-editor-add-label">{t("prompts.add.suggestions")}</div>
          {block.scopes.map((scope) => (
            <button key={scope.id} type="button" className="prompt-editor-add-scope" onClick={() => openFile(newFilePath(block, scope.dir, newBaseFile))}>
              <span>{t(`prompts.scope.${scope.id}`)}</span>
              <code>{scope.dir}</code>
            </button>
          ))}
          {block.id === "base" && (
            <label className="prompt-editor-add-kind">
              {t("prompts.add.kind")}
              <select value={newBaseFile} onChange={(event) => setNewBaseFile(event.target.value as PromptNewFile)}>
                <option value="SYSTEM.md">{t("prompts.add.literal")}</option>
                <option value="SYSTEM_TEMPLATE.md">{t("prompts.add.template")}</option>
              </select>
            </label>
          )}
          <label className="prompt-editor-add-typed">
            {t("prompts.add.typed")}
            <input
              value={typedDirectory}
              placeholder={t("prompts.add.typedPlaceholder")}
              spellCheck={false}
              onChange={(event) => { setTypedDirectory(event.target.value); setAddProblem(null); }}
              onKeyDown={(event) => { if (event.key === "Enter") addTypedDirectory(); }}
            />
          </label>
          <ConfigButton size="small" disabled={typedDirectory.trim() === ""} onClick={addTypedDirectory}>{t("prompts.add.confirm")}</ConfigButton>
          {addProblem && <div role="alert" className="config-add-source-error">{addProblem}</div>}
        </div>
      )}

      {adding && viewId === "templates" && (
        <div className="prompt-editor-add">
          <label className="prompt-editor-add-typed">
            {t("prompts.templates.add.pattern")}
            <input
              list={modelListId}
              value={newPattern}
              placeholder={t("prompts.templates.add.patternPlaceholder")}
              spellCheck={false}
              onChange={(event) => { setNewPattern(event.target.value); setAddProblem(null); }}
            />
            <datalist id={modelListId}>
              {modelSuggestions.map((id) => <option key={id} value={id} />)}
            </datalist>
          </label>
          <label className="prompt-editor-add-typed">
            {t("prompts.templates.add.fileName")}
            <input
              value={newFileName ?? suggestedTemplateFileName(newPattern)}
              spellCheck={false}
              onChange={(event) => { setNewFileName(event.target.value); setAddProblem(null); }}
              onKeyDown={(event) => { if (event.key === "Enter" && newPattern.trim() !== "") void addTemplate(); }}
            />
          </label>
          <p className="prompt-editor-hint">{t("prompts.templates.add.folder", { dir: templates.dir })}</p>
          <ConfigButton size="small" disabled={newPattern.trim() === ""} onClick={() => void addTemplate()}>{t("prompts.add.confirm")}</ConfigButton>
          {addProblem && <div role="alert" className="config-add-source-error">{addProblem}</div>}
        </div>
      )}

      {viewId === "templates" && !tab && <p className="prompt-editor-hint">{t("prompts.templates.none")}</p>}

      {tab && (
        <section className="prompt-editor-file">
          <div className="prompt-editor-file-head">
            <code className="prompt-editor-path">{tab.path}</code>
            <span className="prompt-editor-state" data-tone={tabTone(tab.state)}>
              {tab.pattern === undefined
                ? t(`prompts.state.${tab.state}`)
                : tab.state === "winner" ? t("prompts.templates.matches") : t("prompts.templates.applies", { pattern: tab.pattern })}
              {!tab.exists && ` · ${t("prompts.notCreated")}`}
            </span>
          </div>
          {problem && <p role="status" className="prompt-editor-hint">{t(`prompts.templates.${problem}`)}</p>}
          {readOnly && <p role="status" className="prompt-editor-hint">{t("prompts.templates.readOnly")}</p>}
          {previewKind === "template" && <p className="prompt-editor-hint">{t("prompts.templateSyntax")}</p>}
          <textarea
            className="prompt-editor-textarea"
            value={content}
            aria-label={fileNameOf(tab.path)}
            spellCheck={false}
            readOnly={readOnly}
            onChange={(event) => edit(event.target.value)}
          />
          <div className="prompt-editor-actions">
            <ConfigButton variant="primary" size="small" disabled={!dirty || saving || readOnly} onClick={save}>
              {saving ? t("prompts.saving") : t("prompts.save")}
            </ConfigButton>
            <ConfigButton size="small" disabled={!dirty || saving} onClick={() => discard(tab.path)}>{t("prompts.revert")}</ConfigButton>
            {tab.pattern !== undefined && (
              <ConfigButton size="small" disabled={saving} onClick={() => void removeTemplate(tab)}>{t("prompts.templates.remove")}</ConfigButton>
            )}
            {saveError && <span role="alert" className="config-add-source-error">{saveError}</span>}
          </div>
          {tab.pattern !== undefined && <p className="prompt-editor-hint">{t("prompts.templates.removeHint")}</p>}
          {previews && <PromptPreview state={preview} />}
        </section>
      )}

      {dialog?.kind === "blank" && (
        <PromptEditorDialog
          title={t("prompts.blank.title")}
          onCancel={() => setDialog(null)}
          actions={[
            { label: t("prompts.cancel"), onClick: () => setDialog(null) },
            { label: t("prompts.blank.confirm"), primary: true, onClick: () => { const target = dialog.tab; setDialog(null); void performSave(target, false); } },
          ]}
        >
          {t("prompts.blank.text")}
        </PromptEditorDialog>
      )}
      {dialog?.kind === "conflict" && (
        <PromptEditorDialog
          title={t("prompts.conflict.title")}
          onCancel={() => setDialog(null)}
          actions={[
            { label: t("prompts.cancel"), onClick: () => setDialog(null) },
            { label: t("prompts.conflict.useDisk"), onClick: () => { const { tab: target, current } = dialog; setDialog(null); void adoptDiskVersion(target, current); } },
            { label: t("prompts.conflict.force"), primary: true, onClick: () => { const target = dialog.tab; setDialog(null); void performSave(target, true); } },
          ]}
        >
          {dialog.current.content === null ? t("prompts.conflict.removed") : t("prompts.conflict.text")}
        </PromptEditorDialog>
      )}
    </div>
  );
}

function PromptPreview({ state }: { state: PreviewState }) {
  const { t } = useI18n();
  if (state.status === "idle") return <p className="prompt-editor-hint">{t("prompts.preview.idle")}</p>;
  if (state.status === "loading") return <p className="prompt-editor-hint">{t("prompts.preview.loading")}</p>;
  if (state.status === "failed") return <p role="alert" className="config-add-source-error">{state.message}</p>;
  const { result } = state;
  if (!result.ok) {
    const where = result.line === undefined ? "" : `${t("prompts.preview.position", { line: result.line, column: result.column ?? 1 })} `;
    return <p role="alert" className="config-add-source-error">{where}{result.error}</p>;
  }
  return (
    <div className="prompt-editor-preview">
      <div className="prompt-editor-preview-head">
        <strong>{t("prompts.preview.title")}</strong>
        <span>{t(`prompts.preview.basis.${result.basis}`)} {t("prompts.preview.approximation")}</span>
      </div>
      {result.blocks.map((text, index) => <pre key={index} className="prompt-editor-preview-block">{text}</pre>)}
    </div>
  );
}
