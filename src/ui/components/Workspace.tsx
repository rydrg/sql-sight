import { moveInTabs } from "../listFocus";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { EnvironmentSummary } from "../../core/ipc/contracts";
import type { GridView } from "../logic/grid";
import { runAnnouncement } from "../logic/announce";
import { formatCount } from "../logic/format";
import { elapsedSeconds, shownResult } from "../logic/runState";
import type { RunState } from "../logic/runState";
import { EnvironmentBadge } from "./Badge";
import { RESULTS_HEIGHT_RANGE } from "../../core/preferences/preferences";
import { HistoryPanel } from "./HistoryPanel";
import { Resizer } from "./Resizer";
import { ResultsPanel } from "./ResultsPanel";

interface Props {
  readonly editor: ReactNode;
  /** Shown above the editor (for example, a file changed outside the app). */
  readonly banner?: ReactNode;
  readonly environment: EnvironmentSummary | null;
  readonly environments: readonly EnvironmentSummary[];
  /** Put a past query into a new tab. */
  readonly onUseHistory: (sql: string, environmentId: string) => void;
  readonly run: RunState;
  /** The query of this run has a FETCH clause of its own that the app cannot compare with the row limit. */
  readonly ownFetch: boolean;
  readonly docId: string;
  readonly title: string;
  readonly view: GridView;
  readonly onView: (view: GridView) => void;
  /** Height of the results area, from the saved preferences. */
  readonly resultsHeight: number;
  /** Called when a drag of the bar above the results ends. */
  readonly onResultsHeight: (height: number) => void;
  readonly rowLimit: number;
  readonly timeoutSeconds: number;
}

/** A clock that ticks once a second while `active`, for the "Running for 12 s" text. */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [active]);
  return now;
}

/** What a screen reader says about the run of the tab on the screen. Another tab starts with nothing: its run is not news. */
function useRunAnnouncement(docId: string, run: RunState): string {
  const [text, setText] = useState("");
  const last = useRef({ docId, run });
  useEffect(() => {
    const before = last.current;
    last.current = { docId, run };
    if (before.docId !== docId) {
      setText("");
      return;
    }
    const next = runAnnouncement(before.run, run);
    if (next !== null) setText(next);
  }, [docId, run]);
  return text;
}

/** The editor above and the outcome of the last run below. */
export function Workspace({ editor, banner, environment, environments, onUseHistory, run, ownFetch, docId, title, view, onView, resultsHeight, onResultsHeight, rowLimit, timeoutSeconds }: Props) {
  const now = useNow(run.status === "running");
  const announcement = useRunAnnouncement(docId, run);
  const [tab, setTab] = useState<"results" | "history">("results");
  // The height follows the pointer while dragging; it is saved when the drag ends.
  const [liveHeight, setLiveHeight] = useState<number | null>(null);
  const height = liveHeight ?? resultsHeight;
  // A run that finishes shows the results, and tells the history list to refresh.
  const shown = shownResult(run);
  // Which part of the tab the last run was for.
  const part = run.status === "idle" || run.status === "cancelled" ? null : run.query.label;
  const finished = run.status === "done" ? run.resultId : run.status;
  return (
    <div className="workspace">
      <p className="visually-hidden run-announcement" role="status">
        {announcement}
      </p>
      <section className="editor" aria-label="Editor" data-region="editor">
        {banner}
        <div className="editor-body">{editor}</div>
      </section>
      <Resizer
        orientation="horizontal"
        growsBackwards
        label="Resize the results area"
        value={height}
        min={RESULTS_HEIGHT_RANGE.min}
        max={RESULTS_HEIGHT_RANGE.max}
        onChange={setLiveHeight}
        onCommit={(next) => {
          setLiveHeight(null);
          onResultsHeight(next);
        }}
      />
      <div className="results-area" data-region="results" style={{ height }}>
      <div className="results-bar">
      <div className="results-tabs" role="tablist" aria-label="Results area" onKeyDown={moveInTabs}>
        <button type="button" role="tab" id="results-tab" aria-controls="results-panel" tabIndex={tab === "results" ? 0 : -1} aria-selected={tab === "results"} className={`results-tab${tab === "results" ? " active" : ""}`} onClick={() => { setTab("results"); }}>
          Results
        </button>
        <button type="button" role="tab" id="history-tab" aria-controls="results-panel" tabIndex={tab === "history" ? 0 : -1} aria-selected={tab === "history"} className={`results-tab${tab === "history" ? " active" : ""}`} onClick={() => { setTab("history"); }}>
          History
        </button>
      </div>
      {part !== null && tab === "results" ? <span className="results-part">{part}</span> : null}
      </div>
      {tab === "history" ? (
        <section className="results" id="results-panel" role="tabpanel" aria-labelledby="history-tab">
          <HistoryPanel environments={environments} tabId={docId} refreshToken={finished} onUse={(sql, environmentId) => { setTab("results"); onUseHistory(sql, environmentId); }} />
        </section>
      ) : (
      <section className="results" id="results-panel" role="tabpanel" aria-labelledby="results-tab">
        {run.status === "idle" ? (
          <p className="results-message muted">{environment === null ? "Choose an environment, then press F5 to run." : "Press F5 to run the selected text, or the statement at the cursor."}</p>
        ) : null}
        {run.status === "running" ? (
          <p className="results-message">
            Running on <EnvironmentBadge type={run.environment.type} /> for {elapsedSeconds(run, now)} s.
            {` Row limit ${formatCount(rowLimit)}, timeout ${String(timeoutSeconds)} s.`}
            {ownFetch ? " The query has its own FETCH. The database can send more rows than the row limit." : null}
          </p>
        ) : null}
        {run.status === "cancelled" ? <p className="results-message muted">SQL Sight stopped waiting. The database can continue for a short time.</p> : null}
        {run.status === "failed" ? (
          // F6 comes here, so the message can be read.
          <p className="results-message notice-error" tabIndex={-1} data-region-focus>
            {run.message}
          </p>
        ) : null}

        {shown !== null ? (
          <div className="results-shown">
          <ResultsPanel
            // A new result, or another tab, starts with a fresh selection.
            key={`${docId}:${shown.resultId}`}
            result={shown.result}
            resultId={shown.resultId}
            durationMs={shown.durationMs}
            title={title}
            environment={shown.environment}
            exportable={shown.exportable}
            view={view}
            onView={onView}
          />
          </div>
        ) : null}
      </section>
      )}
      </div>
    </div>
  );
}
