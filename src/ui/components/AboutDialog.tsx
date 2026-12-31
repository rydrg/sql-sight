import { formatDateTime } from "../logic/format";
import { useRef, useState } from "react";
import { useClient } from "../clientContext";
import { AppDialog } from "./AppDialog";
import { AppMark } from "./Icons";
import { useToast } from "./Toasts";

interface Props {
  readonly onClose: () => void;
  readonly checkOnOpen?: boolean;
}

type UpdateState =
  | { readonly phase: "idle" }
  | { readonly phase: "checking" }
  | { readonly phase: "newer"; readonly latest: string; readonly prerelease: boolean }
  | { readonly phase: "current" }
  | { readonly phase: "failed"; readonly message: string };

/** The version and build time of the app, taken from package.json and the clock when the UI was built. */
declare const __APP_VERSION__: string;
declare const __BUILD_TIME__: string;

/** Pulls "Name/1.2.3" out of the browser's user agent, for the Electron and Chromium versions. */
function versionOf(name: string): string {
  const match = new RegExp(`${name}/([0-9.]+)`).exec(navigator.userAgent);
  return match?.[1] ?? "unknown";
}

function buildTime(): string {
  const time = new Date(__BUILD_TIME__);
  return Number.isNaN(time.getTime()) ? "unknown" : formatDateTime(time);
}

/** The About box: what the app is, which version and build, and what it runs on. */
export function AboutDialog({ onClose }: Props) {
  const client = useClient();
  const toast = useToast();
  const close = useRef<HTMLButtonElement>(null);
  const [update, setUpdate] = useState<UpdateState>({ phase: "idle" });
  // Asks GitHub only when the person clicks the button. Nothing is installed.
  const check = (): void => {
    setUpdate({ phase: "checking" });
    void client.checkForUpdates({}).then((answer) => {
      if (!answer.ok) setUpdate({ phase: "failed", message: answer.error.message });
      else if (answer.value.status === "available") setUpdate({ phase: "newer", latest: answer.value.latest, prerelease: answer.value.prerelease });
      else setUpdate({ phase: "current" });
    });
  };
  return (
    <AppDialog title={<><AppMark size={56} /> SQL Sight</>} className="about" initialFocus={close} onClose={onClose}>
      <p>A free desktop app that runs read-only SQL on Oracle Fusion HCM.</p>
      <dl className="about-list">
        <dt>Version</dt>
        <dd>{__APP_VERSION__}</dd>
        <dt>Build date and time</dt>
        <dd>{buildTime()}</dd>
        <dt>Electron</dt>
        <dd>{versionOf("Electron")}</dd>
        <dt>Chromium</dt>
        <dd>{versionOf("Chrome")}</dd>
      </dl>
      <div className="about-update-result" role="status" aria-live="polite">
        {update.phase === "checking" ? <span>Checking GitHub for a newer version…</span> : null}
        {update.phase === "current" ? <span>You have the latest version.</span> : null}
        {update.phase === "failed" ? <span>{update.message}</span> : null}
        {update.phase === "newer" ? (
          <span>
            Updates are available: version {update.latest}
            {update.prerelease ? " (pre-release)" : ""}.{" "}
            <button
              type="button"
              className="link"
              onClick={() => {
                void client.openUpdatePage({}).then((answer) => {
                  if (!answer.ok) toast("error", answer.error.message);
                });
              }}
            >
              Open the download page
            </button>
          </span>
        ) : null}
      </div>
      <div className="dialog-actions">
        <span className="dialog-spacer" />
        <button type="button" className="btn" disabled={update.phase === "checking"} onClick={check}>
          Check for updates
        </button>
        <button ref={close} type="button" className="btn btn-primary" onClick={onClose}>
          Close
        </button>
      </div>
    </AppDialog>
  );
}
