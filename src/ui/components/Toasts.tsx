import { Link } from "@fluentui/react-link";
import { ProgressBar } from "@fluentui/react-progress";
import { Toast, ToastBody, ToastTitle, ToastTrigger, Toaster, useToastController } from "@fluentui/react-toast";
import { createContext, useCallback, useContext, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { durationMs, intentOf, MAX_TOASTS, progressAnnouncement, titleOf, toastKey } from "../logic/toasts";
import type { ToastKind } from "../logic/toasts";

type Show = (kind: ToastKind, text: string) => void;

/** What a progress toast shows. `max` of 0 means the total is not known yet (a bar that just moves). */
export interface ProgressToastState {
  readonly title: string;
  readonly body: string;
  readonly value: number;
  readonly max: number;
  readonly onStop?: () => void;
}
interface ProgressToast {
  /** Show the toast, or change it if it is already showing. It stays until `hide` is called. */
  readonly show: (state: ProgressToastState) => void;
  readonly hide: () => void;
}

const TOASTER_ID = "sqlsight-toaster";
const PROGRESS_TOAST_ID = "sqlsight-progress";
const ToastContext = createContext<Show>(() => undefined);
const ProgressContext = createContext<ProgressToast>({ show: () => undefined, hide: () => undefined });

/** A toast for something that takes a while, with a progress bar and an optional Stop. One at a time. */
export function useProgressToast(): ProgressToast {
  return useContext(ProgressContext);
}

/** The state of the progress toast. The toast reads it here: a toast that is replaced is read aloud each time. */
let progressState: ProgressToastState | null = null;
const progressWatchers = new Set<() => void>();
function setProgressState(next: ProgressToastState | null): void {
  progressState = next;
  for (const watcher of progressWatchers) watcher();
}
const watchProgress = (watcher: () => void): (() => void) => {
  progressWatchers.add(watcher);
  return () => progressWatchers.delete(watcher);
};

function ProgressContent() {
  const state = useSyncExternalStore(watchProgress, () => progressState);
  if (state === null) return null;
  return (
    <Toast>
      <ToastTitle action={state.onStop === undefined ? null : <Link as="button" onClick={state.onStop} aria-label="Stop" data-label="Stop" className="toast-link" />}>{state.title}</ToastTitle>
      <ToastBody>
        <span aria-hidden="true">{state.body}</span>
        <ProgressBar {...(state.max > 0 ? { value: Math.min(state.value, state.max), max: state.max } : {})} thickness="medium" />
        <span className="visually-hidden" role="status">
          {progressAnnouncement(state.value, state.max)}
        </span>
      </ToastBody>
    </Toast>
  );
}

/** Show a short message at the bottom right. Outside a provider it does nothing. */
export function useToast(): Show {
  return useContext(ToastContext);
}

/** Draws the toasts. It must sit inside the FluentProvider, so the messages use the current theme. */
export function AppToaster() {
  return <Toaster toasterId={TOASTER_ID} position="bottom-end" limit={MAX_TOASTS} offset={{ vertical: 36, horizontal: 8 }} pauseOnHover pauseOnWindowBlur />;
}

/*
 * Fluent reads the whole text of a new toast aloud. The names of its buttons are drawn from data-label by the style
 * file, so they are not a part of that text. A screen reader still finds them, by aria-label.
 */

/** The Copy link in a toast's title: puts the message on the clipboard so it can be pasted into a chat or a ticket. */
function CopyLink({ text }: { readonly text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Link
      as="button"
      className="toast-link"
      aria-label={copied ? "Copied" : "Copy"}
      data-label={copied ? "Copied" : "Copy"}
      onClick={() => {
        void navigator.clipboard.writeText(text).then(
          () => {
            setCopied(true);
          },
          () => undefined,
        );
      }}
    />
  );
}

/** Hands out the function that shows a toast. The toasts themselves are drawn by AppToaster. */
export function ToastProvider({ children }: { readonly children: ReactNode }) {
  const { dispatchToast, dismissToast } = useToastController(TOASTER_ID);
  const progressShowing = useRef(false);
  const nextId = useRef(1);
  // The toast showing each message, so the same message shown again replaces the older copy instead of stacking.
  const shown = useRef(new Map<string, string>());

  const show = useCallback<Show>(
    (kind, text) => {
      const key = toastKey(kind, text);
      const older = shown.current.get(key);
      if (older !== undefined) dismissToast(older);
      const toastId = `toast-${String(nextId.current)}`;
      nextId.current += 1;
      shown.current.set(key, toastId);
      dispatchToast(
        <Toast>
          <ToastTitle
            action={
              <span className="toast-actions">
                <CopyLink text={text} />
                <ToastTrigger>
                  <Link className="toast-link" aria-label="Close" data-label="Close" />
                </ToastTrigger>
              </span>
            }
          >
            {titleOf(kind)}
          </ToastTitle>
          <ToastBody>{text}</ToastBody>
        </Toast>,
        {
          toastId,
          intent: intentOf(kind),
          timeout: durationMs(kind, text),
          politeness: kind === "error" ? "assertive" : "polite",
          onStatusChange: (_event, data) => {
            if (data.status === "unmounted" && shown.current.get(key) === toastId) shown.current.delete(key);
          },
        },
      );
    },
    [dispatchToast, dismissToast],
  );

  const progress = useMemo<ProgressToast>(
    () => ({
      show: (state) => {
        setProgressState(state);
        if (progressShowing.current) return;
        progressShowing.current = true;
        dispatchToast(<ProgressContent />, {
          toastId: PROGRESS_TOAST_ID,
          intent: "info",
          timeout: -1,
          politeness: "polite",
          onStatusChange: (_event, data) => {
            if (data.status === "unmounted") progressShowing.current = false;
          },
        });
      },
      hide: () => {
        if (!progressShowing.current) return;
        progressShowing.current = false;
        dismissToast(PROGRESS_TOAST_ID);
      },
    }),
    [dispatchToast, dismissToast],
  );

  const value = useMemo(() => show, [show]);
  return (
    <ToastContext.Provider value={value}>
      <ProgressContext.Provider value={progress}>{children}</ProgressContext.Provider>
    </ToastContext.Provider>
  );
}
