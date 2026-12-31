import { useId, useRef } from "react";
import { AppDialog } from "./AppDialog";

interface Props {
  readonly title: string;
  /** One paragraph, or more than one. */
  readonly message: string | readonly string[];
  readonly confirmLabel: string;
  readonly cancelLabel: string;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

/** A small yes/no question. Escape means no. */
export function ConfirmDialog({ title, message, confirmLabel, cancelLabel, onConfirm, onCancel }: Props) {
  const id = useId();
  const cancel = useRef<HTMLButtonElement>(null);
  return (
    <AppDialog title={title} alert className="dialog-small" describedBy={id} initialFocus={cancel} onClose={onCancel}>
      <div id={id}>
        {(typeof message === "string" ? [message] : message).map((text) => (
          <p key={text}>{text}</p>
        ))}
      </div>
      <div className="dialog-actions">
        <span className="dialog-spacer" />
        <button type="button" className="btn btn-primary" ref={cancel} onClick={onCancel}>
          {cancelLabel}
        </button>
        <button type="button" className="btn" onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    </AppDialog>
  );
}
