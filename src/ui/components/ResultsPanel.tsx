import { useDeferredValue, useMemo, useState } from "react";
import type { QueryResult } from "../../core/bip/rowset";
import { LIMITS } from "../../core/ipc/contracts";
import { useClient } from "../clientContext";
import { cellText, exportLabels, nextSort, rowCountText, toTsv, visibleOrder } from "../logic/grid";
import type { GridView } from "../logic/grid";
import { formatCount } from "../logic/format";
import { summarizeResult } from "../logic/runState";
import type { RunEnvironment } from "../logic/runState";
import { EnvironmentBadge } from "./Badge";
import { ResultsGrid } from "./ResultsGrid";
import type { CellPosition } from "./ResultsGrid";
import { RowViewDialog } from "./RowViewDialog";

interface Props {
  readonly result: QueryResult;
  readonly resultId: string;
  readonly durationMs: number;
  /** The tab's name, used for default file names. */
  readonly title: string;
  /** The environment the rows came from. It can differ from the one the tab shows now. */
  readonly environment: RunEnvironment;
  /** False when the shell no longer has these rows. */
  readonly exportable: boolean;
  readonly view: GridView;
  readonly onView: (view: GridView) => void;
}

type Status = { readonly kind: "ok" | "prod" | "error" | "info"; readonly text: string } | null;

/** The results of one run: filter, grid, copy, single-row view and exports. */
export function ResultsPanel({ result, resultId, durationMs, title, environment, exportable, view, onView }: Props) {
  const client = useClient();
  const [selected, setSelected] = useState<CellPosition | null>(null);
  const [rowViewOpen, setRowViewOpen] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const [exporting, setExporting] = useState(false);

  // Typing in the filter stays responsive on big results: the rows catch up a moment later.
  const deferredFilter = useDeferredValue(view.filter);
  const order = useMemo(() => visibleOrder(result, { filter: deferredFilter, sort: view.sort }), [result, deferredFilter, view.sort]);
  const labels = exportLabels({ filter: deferredFilter, sort: view.sort }, order.length, result.rows.length);

  const changeView = (next: GridView): void => {
    setSelected(null);
    onView(next);
  };

  const writeClipboard = async (text: string, done: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      setStatus({ kind: "info", text: done });
    } catch {
      setStatus({ kind: "error", text: "Copying was blocked. Try again, or export the rows instead." });
    }
  };

  const copyCell = (): void => {
    if (selected === null) return;
    const row = order[selected.row];
    if (row !== undefined) void writeClipboard(cellText(result, row, selected.column), "Copied the cell.");
  };

  async function doExport(format: "csv" | "xlsx", useView: boolean): Promise<void> {
    setExporting(true);
    setStatus({ kind: "info", text: "Choose where to save the file…" });
    const answer = await client.exportResults({
      resultId,
      format,
      title: title.slice(0, LIMITS.titleChars),
      ...(useView ? { rowOrder: order } : {}),
    });
    setExporting(false);
    if (!answer.ok) setStatus({ kind: "error", text: answer.error.message });
    else if (!answer.value.saved) setStatus(null);
    else if (answer.value.notice !== null) setStatus({ kind: "prod", text: `Saved ${answer.value.fileName ?? "the file"}. ${answer.value.notice}` });
    else setStatus({ kind: "ok", text: `Saved ${answer.value.fileName ?? "the file"}.` });
  }

  const filtered = deferredFilter.trim() !== "";
  return (
    <div className="results-panel">
      <div className="results-head">
        <h2 className="results-title">Results ({formatCount(result.rows.length)})</h2>
        <span className="results-source" title={`These rows came from ${environment.name}`}>
          from <EnvironmentBadge type={environment.type} />
        </span>
        <span className="muted">
          {summarizeResult(result, durationMs)}
          {filtered ? `, ${formatCount(order.length)} of ${formatCount(result.rows.length)} shown` : ""}
        </span>
        <span className="dialog-spacer" />
        <input
          className="input results-filter"
          type="search"
          placeholder="Filter rows"
          aria-label="Filter rows"
          value={view.filter}
          spellCheck={false}
          onChange={(e) => {
            changeView({ ...view, filter: e.target.value });
          }}
        />
        <button
          type="button"
          className="btn"
          disabled={order.length === 0}
          onClick={() => {
            setRowViewOpen(true);
          }}
        >
          Single-row view
        </button>
        <button
          type="button"
          className="btn"
          disabled={order.length === 0}
          title="Copy the rows shown, with the header, to paste into Excel"
          onClick={() => void writeClipboard(toTsv(result, order), `Copied ${rowCountText(order.length)}.`)}
        >
          Copy
        </button>
        <button type="button" className="btn btn-primary" disabled={exporting || !exportable} onClick={() => void doExport("csv", labels.usesView)}>
          {labels.view("CSV")}
        </button>
        <button type="button" className="btn" disabled={exporting || !exportable} onClick={() => void doExport("xlsx", labels.usesView)}>
          {labels.view("XLSX")}
        </button>
        {labels.all !== null ? (
          <button type="button" className="btn" disabled={exporting || !exportable} onClick={() => void doExport("csv", false)}>
            {labels.all} (CSV)
          </button>
        ) : null}
      </div>
      {result.truncated ? (
        <p className="notice-banner notice-warn">
          Only the first {rowCountText(result.rows.length)} are shown. To see more rows, increase the row limit.
        </p>
      ) : null}
      {exportable ? null : <p className="notice-banner notice-warn">SQL Sight removed its copy of this result to save memory. To export it, run the query again.</p>}
      {status !== null ? (
        <p className={`notice-banner notice-${status.kind}-banner`} role="status" aria-live="polite">
          {status.kind === "prod" ? <EnvironmentBadge type={environment.type} /> : null} {status.text}
        </p>
      ) : null}
      {result.columns.length === 0 ? (
        <p className="results-message muted">The query returned no rows.</p>
      ) : order.length === 0 ? (
        <p className="results-message muted">No rows match the filter.</p>
      ) : (
        <ResultsGrid
          result={result}
          order={order}
          sort={view.sort}
          selected={selected}
          onSort={(column) => {
            changeView({ ...view, sort: nextSort(view.sort, column) });
          }}
          onSelect={setSelected}
          onCopyCell={copyCell}
        />
      )}
      {rowViewOpen ? (
        <RowViewDialog
          result={result}
          order={order}
          position={Math.min(selected?.row ?? 0, order.length - 1)}
          onPosition={(position) => {
            setSelected((s) => ({ row: position, column: s?.column ?? 0 }));
          }}
          onClose={() => {
            setRowViewOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}
