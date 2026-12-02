"use client";

/** Outlines a prompt template as blocks the user can open, turn off, reorder and link to settings. Every change becomes new text for the file's draft. */

import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/hooks/useI18n";
import { moveBlock, parsePromptBlocks, toggleBlock, type PromptBlock } from "@/lib/prompt-blocks";
import { settingPathsOf } from "@/lib/prompt-variables";
import { ConfigSwitch } from "./SettingsUi";

interface Props {
  value: string;
  readOnly: boolean;
  onChange: (value: string) => void;
  /** Labels of the settings the settings page lists; a setting missing here gets no link. */
  settingLabels: ReadonlyMap<string, string>;
  onOpenSetting: (path: string) => void;
}

/** The block being typed into: its first offset never moves, its last follows the text. */
interface OpenBlock {
  block: PromptBlock;
  end: number;
}

const MIN_ROWS = 4;
const MAX_ROWS = 28;

/**
 * The blocks before and after the open one, parsed apart from it, so typing a heading or half a tag inside it
 * neither splits the row under the caret nor hides the others.
 */
function rowsAround(value: string, open: OpenBlock): PromptBlock[] {
  const { start } = open.block;
  const before = parsePromptBlocks(value.slice(0, start));
  const inside = parsePromptBlocks(value.slice(start, open.end), start);
  const after = parsePromptBlocks(value.slice(open.end), open.end);
  const variables = inside.ok ? [...new Set(inside.blocks.flatMap((block) => block.variables))] : open.block.variables;
  return [...(before.ok ? before.blocks : []), { ...open.block, end: open.end, variables }, ...(after.ok ? after.blocks : [])];
}

export function PromptBlocksEditor({ value, readOnly, onChange, settingLabels, onOpenSetting }: Props) {
  const { t } = useI18n();
  const [open, setOpen] = useState<OpenBlock | null>(null);
  const expected = useRef(value);
  // Text that changes from outside (Discard changes, the disk version) invalidates the open block's offsets.
  useEffect(() => {
    if (value !== expected.current) {
      expected.current = value;
      setOpen(null);
    }
  }, [value]);

  const whole = useMemo(() => parsePromptBlocks(value), [value]);
  const rows = useMemo(() => (open !== null ? rowsAround(value, open) : whole.ok ? whole.blocks : []), [value, open, whole]);

  const commit = (next: string) => {
    expected.current = next;
    onChange(next);
  };
  const apply = (next: string | null) => {
    if (next === null) return;
    setOpen(null);
    commit(next);
  };
  const edit = (text: string) => {
    if (open === null) return;
    setOpen({ ...open, end: open.block.start + text.length });
    commit(value.slice(0, open.block.start) + text + value.slice(open.end));
  };

  if (!whole.ok && open === null) return <p role="status" className="prompt-editor-hint">{t(`prompts.outline.${whole.reason}`, { line: whole.line })}</p>;
  if (rows.length === 0) return <p role="status" className="prompt-editor-hint">{t("prompts.outline.empty")}</p>;

  return (
    <div className="prompt-blocks">
      {!whole.ok && <p role="alert" className="prompt-editor-hint">{t(`prompts.outline.${whole.reason}`, { line: whole.line })}</p>}
      <ul className="prompt-blocks-list">
        {rows.map((row) => {
          const isOpen = open !== null && open.block.start === row.start;
          const title = row.title || t("prompts.outline.preamble");
          const settings = settingPathsOf(row.variables).filter((path) => settingLabels.has(path));
          const stuck = !whole.ok;
          return (
            <li
              key={row.start}
              className="prompt-block"
              data-level={row.level}
              data-off={row.subtreeDisabled || undefined}
              data-open={isOpen || undefined}
            >
              <div className="prompt-block-head">
                <button
                  type="button"
                  className="prompt-block-main"
                  aria-expanded={isOpen}
                  onClick={() => setOpen(isOpen ? null : { block: row, end: row.end })}
                >
                  <span className="prompt-block-caret" aria-hidden="true">▸</span>
                  <span className="prompt-block-title">{title}</span>
                  {row.summary !== "" && !isOpen && <span className="prompt-block-summary">{row.summary}</span>}
                </button>
                {settings.length > 0 && (
                  <span className="prompt-block-settings">
                    {settings.map((path) => {
                      const label = settingLabels.get(path) ?? path;
                      return (
                        <button key={path} type="button" className="prompt-block-setting" title={t("prompts.outline.openSetting", { name: label })} onClick={() => onOpenSetting(path)}>
                          {label}
                        </button>
                      );
                    })}
                  </span>
                )}
                {!readOnly && (
                  <span className="prompt-block-controls">
                    <button type="button" className="prompt-block-move" disabled={stuck || !row.canMoveUp} aria-label={t("prompts.outline.moveUp", { title })} title={t("prompts.outline.moveUp", { title })} onClick={() => apply(moveBlock(value, row.start, -1))}>↑</button>
                    <button type="button" className="prompt-block-move" disabled={stuck || !row.canMoveDown} aria-label={t("prompts.outline.moveDown", { title })} title={t("prompts.outline.moveDown", { title })} onClick={() => apply(moveBlock(value, row.start, 1))}>↓</button>
                    <ConfigSwitch size="small" checked={!row.subtreeDisabled} disabled={stuck || !row.toggleable} label={t("prompts.outline.include", { title })} onChange={() => apply(toggleBlock(value, row.start))} />
                  </span>
                )}
              </div>
              {isOpen && open !== null && (
                <div className="prompt-block-body">
                  {row.guard !== null && <p className="prompt-editor-hint">{t("prompts.outline.guard", { condition: row.guard })}</p>}
                  {!row.toggleable && !readOnly && <p className="prompt-editor-hint">{t("prompts.outline.cannotDisable")}</p>}
                  <textarea
                    className="prompt-editor-textarea prompt-block-text"
                    value={value.slice(open.block.start, open.end)}
                    readOnly={readOnly}
                    spellCheck={false}
                    autoFocus={!readOnly}
                    aria-label={title}
                    rows={Math.min(MAX_ROWS, Math.max(MIN_ROWS, value.slice(open.block.start, open.end).split("\n").length + 1))}
                    onChange={(event) => edit(event.target.value)}
                  />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
