import type { EnvironmentSummary, SignInState } from "../../core/ipc/contracts";
import { environmentOptionLabel } from "../logic/environmentForm";
import { isProd, runButtonLabel } from "../logic/environmentLabels";
import { ROW_LIMIT_RANGE, TIMEOUT_SECONDS_RANGE } from "../../core/preferences/preferences";
import { NARROW, useMedia } from "../useMedia";
import { MoreMenu } from "./MoreMenu";
import { LimitPill } from "./LimitPill";

interface Props {
  readonly environments: readonly EnvironmentSummary[];
  /** The environment chosen for the active tab, or null. */
  readonly selected: EnvironmentSummary | null;
  readonly running: boolean;
  /** False when there is nothing to run (no environment, or an empty editor). */
  readonly canRun: boolean;
  readonly onSelect: (environmentId: string | null) => void;
  readonly onAddEnvironment: () => void;
  /** Browser sign-in state of the selected environment; null when signed out. */
  readonly signInState: SignInState | null;
  readonly onSignIn: () => void;
  readonly onRun: () => void;
  readonly canFormat: boolean;
  readonly onFormat: () => void;
  readonly onStop: () => void;
  /** The limits from Settings > Editor, shown for the run. */
  readonly rowLimit: number;
  readonly timeoutSeconds: number;
  /** Limits set for the next run only, or null for the defaults. */
  readonly rowLimitOverride: number | null;
  readonly timeoutOverride: number | null;
  readonly onRowLimitOverride: (value: number | null) => void;
  readonly onTimeoutOverride: (value: number | null) => void;
  readonly onAskAi: () => void;
  readonly onPasteInList: () => void;
  readonly onExpandStar: () => void;
  /** Name of the chosen provider, for the button's tooltip. */
  readonly providerName: string;
  /** The limit that the Query menu asked to change. */
  readonly limitAsked: { readonly limit: "rowLimit" | "timeoutSeconds"; readonly at: number };
}

export function Toolbar({ environments, selected, running, canRun, onSelect, onAddEnvironment, signInState, onSignIn, onRun, canFormat, onFormat, onStop, rowLimit, timeoutSeconds, rowLimitOverride, timeoutOverride, onRowLimitOverride, onTimeoutOverride, onAskAi, providerName, onPasteInList, onExpandStar, limitAsked }: Props) {
  const type = selected?.type ?? null;
  const prod = isProd(type);
  const narrow = useMedia(NARROW);
  return (
    <div className={`toolbar${prod ? " prod" : ""}`} role="toolbar" aria-label="Query" data-region="commands">
      {environments.length === 0 ? (
        <button type="button" className="btn" onClick={onAddEnvironment}>
          Add an environment…
        </button>
      ) : (
        <label className="field">
          <span className="muted field-name">Environment</span>
          <select
            className="select"
            value={selected?.id ?? ""}
            disabled={running}
            onChange={(e) => {
              onSelect(e.target.value === "" ? null : e.target.value);
            }}
          >
            <option value="">Choose…</option>
            {environments.map((env) => (
              <option key={env.id} value={env.id}>
                {environmentOptionLabel(env)}
              </option>
            ))}
          </select>
        </label>
      )}
      {selected?.authMode === "sso" ? (
        <button
          type="button"
          className={`btn${signInState === "signed_in" ? "" : " btn-accent"}`}
          disabled={running}
          title={signInState === "signed_in" ? "Signed in. Click to sign in again." : signInState === "unchecked" ? "SQL Sight does not know yet if the sign-in works. Run a query to make sure." : "Open the sign-in window"}
          onClick={onSignIn}
        >
          {signInState === "signed_in" ? "Signed in" : signInState === "unchecked" ? "Sign-in not checked" : signInState === "expired" ? "Sign in again" : "Sign in"}
        </button>
      ) : null}
      <button
        type="button"
        className={`btn ${running ? "btn-stop" : prod ? "btn-prod" : "btn-primary"}`}
        disabled={!running && !canRun}
        onClick={running ? onStop : onRun}
      >
        {runButtonLabel(type, running)}
      </button>
      {narrow ? (
        <MoreMenu
          label="More query commands"
          className="btn"
          items={[
            { label: "Format", shortcut: "Shift+Alt+F", disabled: !canFormat, onSelect: onFormat },
            { label: "Paste as IN List", onSelect: onPasteInList },
            { label: "Expand *", disabled: !canFormat, onSelect: onExpandStar },
          ]}
        />
      ) : (
        <>
          <button type="button" className="btn" disabled={!canFormat} title="Format the query, or only the selected text (Shift+Alt+F)" onClick={onFormat}>
            Format
          </button>
          <button type="button" className="btn" title="Insert the copied values as an IN list" onClick={onPasteInList}>
            Paste as IN List
          </button>
          <button type="button" className="btn" disabled={!canFormat} title="Replace the * with the column names" onClick={onExpandStar}>
            Expand *
          </button>
        </>
      )}
      <LimitPill label="Row Limit" openAt={limitAsked.limit === "rowLimit" ? limitAsked.at : 0} unit="rows" defaultValue={rowLimit} override={rowLimitOverride} min={ROW_LIMIT_RANGE.min} max={ROW_LIMIT_RANGE.max} onChange={onRowLimitOverride} />
      <LimitPill label="Timeout" openAt={limitAsked.limit === "timeoutSeconds" ? limitAsked.at : 0} unit="seconds" defaultValue={timeoutSeconds} override={timeoutOverride} min={TIMEOUT_SECONDS_RANGE.min} max={TIMEOUT_SECONDS_RANGE.max} onChange={onTimeoutOverride} />
      <button type="button" className="btn btn-accent ask-ai" title={`Send the query, error and column names to ${providerName}`} onClick={onAskAi}>
        Ask AI
      </button>
    </div>
  );
}
