import { createContext, useContext, useEffect, useRef, useState } from "react";

/** Puts the keyboard focus in the main place of the view: the editor, or the page. */
export const FocusHomeContext = createContext<() => void>(() => undefined);

/** True while a dialog blocks the page. */
export const isDialogOpen = (): boolean => document.querySelector('[aria-modal="true"]') !== null;

/**
 * For a dialog or a menu: when it closes, the focus goes back to the element that had it before.
 * When that element is gone (for example an item of a closed menu), it goes to the main place of the view.
 */
export function useReturnFocus(): void {
  const [before] = useState(() => document.activeElement);
  const goHome = useRef<() => void>(() => undefined);
  goHome.current = useContext(FocusHomeContext);
  useEffect(
    () => () => {
      window.setTimeout(() => {
        const now = document.activeElement;
        // Another dialog opened, or the action that closed this one already moved the focus.
        if (isDialogOpen() || (now !== null && now !== document.body)) return;
        if (before instanceof HTMLElement && before !== document.body && before.isConnected) before.focus();
        if (document.activeElement === document.body) goHome.current();
      }, 0);
    },
    [before],
  );
}
