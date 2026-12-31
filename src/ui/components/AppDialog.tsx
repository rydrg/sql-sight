import { Dialog, DialogSurface } from "@fluentui/react-components";
import { useEffect, useId } from "react";
import type { KeyboardEvent, ReactNode, RefObject } from "react";
import { useReturnFocus } from "../useReturnFocus";

interface Props {
  readonly title: ReactNode;
  /** Extra class for the width: "dialog-small" or "about". */
  readonly className?: string;
  /** A question that needs an answer: a screen reader reads its text at once. */
  readonly alert?: boolean;
  /** The ID of the text that explains the dialog. */
  readonly describedBy?: string;
  /** What gets the focus first. Without it, the first control does. */
  readonly initialFocus?: RefObject<HTMLElement | null>;
  /** Escape was pressed. A click beside the dialog does nothing, so typed text is not lost by accident. */
  readonly onClose: () => void;
  readonly onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
  readonly children: ReactNode;
}

/**
 * The one dialog of the app. Fluent keeps the Tab key inside it and hides the page behind it from
 * screen readers. The app's own shortcuts look at `isDialogOpen` and do nothing meanwhile.
 */
export function AppDialog({ title, className = "", alert = false, describedBy, initialFocus, onClose, onKeyDown, children }: Props) {
  const id = useId();
  useReturnFocus();
  // After Fluent, which puts the focus on the first control.
  useEffect(() => {
    initialFocus?.current?.focus();
  }, [initialFocus]);
  return (
    <Dialog
      open
      modalType={alert ? "alert" : "modal"}
      onOpenChange={(_event, data) => {
        if (data.type === "escapeKeyDown") onClose();
      }}
    >
      <DialogSurface className={`dialog ${className}`} aria-labelledby={id} aria-describedby={describedBy} onKeyDown={onKeyDown}>
        <h2 id={id}>{title}</h2>
        {children}
      </DialogSurface>
    </Dialog>
  );
}
