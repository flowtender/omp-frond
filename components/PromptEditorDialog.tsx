"use client";

/** Asks the Prompts editor's two questions, force-saving over a changed file and saving a blank base prompt, as a dialog above Settings. */

import { useEffect, useId, useRef, type ReactNode } from "react";
import { openStackedDialog } from "@/lib/stacked-dialog";

export interface PromptEditorDialogAction {
  label: string;
  primary?: boolean;
  onClick: () => void;
}

/** Escape and a click on the backdrop call `onCancel`; `actions` are the buttons, the last one the primary choice. */
export function PromptEditorDialog({ title, children, actions, onCancel }: {
  title: string;
  children: ReactNode;
  actions: PromptEditorDialogAction[];
  onCancel: () => void;
}) {
  const titleId = useId();
  const textId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCancelRef = useRef(onCancel);
  useEffect(() => {
    onCancelRef.current = onCancel;
  }, [onCancel]);
  useEffect(() => openStackedDialog(document, dialogRef.current, () => onCancelRef.current()), []);

  return (
    <div
      role="presentation"
      className="confirm-dialog-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div ref={dialogRef} role="alertdialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={textId} tabIndex={-1} className="confirm-dialog">
        <div className="confirm-dialog-body">
          <div className="confirm-dialog-content">
            <div id={titleId} className="confirm-dialog-title">{title}</div>
            <div id={textId} className="confirm-dialog-text">{children}</div>
          </div>
        </div>
        <div className="confirm-dialog-footer">
          {actions.map((action) => (
            <button key={action.label} type="button" className={`confirm-dialog-button${action.primary ? " is-primary" : ""}`} onClick={action.onClick}>
              {action.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
