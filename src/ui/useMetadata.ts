import { formatCount } from "./logic/format";
import { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULT_METADATA_SETTINGS } from "../core/metadata/names";
import type { ApplicationId, MetadataSettings } from "../core/metadata/names";
import { onMetadataProgress } from "./client";
import { useClient } from "./clientContext";
import type { ApplicationInfo } from "./logic/metadata";
import type { ToastKind } from "./logic/toasts";

export interface MetadataState {
  /** All loaded table and view names of the chosen environment, sorted. */
  readonly tables: readonly string[];
  /** The names that are views. Empty for names saved before views were recorded. */
  readonly views: readonly string[];
  /** One entry per application: when it was loaded and how many names it has. */
  readonly applications: readonly ApplicationInfo[];
  readonly settings: MetadataSettings;
  /** The application being loaded right now, or null. */
  readonly loading: ApplicationId | null;
  /** A plain-language problem reading the saved names, or null. Problems with a load are returned by `refresh`. */
  readonly problem: string | null;
  /** How far the running load has got, or null when none runs. */
  readonly progress: { readonly applicationId: ApplicationId; readonly phase: "names" | "columns"; readonly done: number; readonly total: number } | null;
  /** How many tables and views have their columns saved for this environment. */
  readonly columnTables: number;
}

/** What a load did, to be shown to the person (for example as a toast). */
export interface LoadOutcome {
  readonly kind: ToastKind;
  readonly text: string;
}

export interface MetadataApi extends MetadataState {
  readonly refresh: (applicationId: ApplicationId) => Promise<LoadOutcome | null>;
  readonly stop: () => void;
  /** Columns of a table, remembered for this session and on disk. Resolves to an empty list when unknown. */
  readonly columnsOf: (table: string) => Promise<readonly string[]>;
  /** Forget every saved name for this environment. Resolves to a problem message, or null when cleared. */
  readonly clear: () => Promise<string | null>;
  /** Save the prefixes. Resolves to a problem message, or null when saved. */
  readonly saveSettings: (settings: MetadataSettings) => Promise<string | null>;
}

const NONE: readonly ApplicationInfo[] = [];

/** Table names, columns and prefix settings for one environment. */
export function useMetadata(environmentId: string | null): MetadataApi {
  const client = useClient();
  const [state, setState] = useState<MetadataState>({ tables: [], views: [], applications: NONE, settings: DEFAULT_METADATA_SETTINGS, loading: null, problem: null, progress: null, columnTables: 0 });
  const environmentRef = useRef(environmentId);
  environmentRef.current = environmentId;
  const running = useRef<string | null>(null);
  const loadingApplication = useRef<ApplicationId | null>(null);

  // Progress counts from the shell, for the load that is running.
  useEffect(
    () =>
      onMetadataProgress((p) => {
        const applicationId = loadingApplication.current;
        if (p.requestId !== running.current || applicationId === null) return;
        setState((s) => ({ ...s, progress: { applicationId, phase: p.phase, done: p.done, total: p.total } }));
      }),
    [],
  );
  const columnCache = useRef(new Map<string, Promise<readonly string[]>>());

  // The saved settings, once.
  useEffect(() => {
    void client.getMetadataSettings({}).then((answer) => {
      if (answer.ok) setState((s) => ({ ...s, settings: answer.value }));
    });
  }, [client]);

  // The saved names, whenever the environment changes.
  useEffect(() => {
    setState((s) => ({ ...s, tables: [], views: [], applications: NONE, problem: null, columnTables: 0 }));
    if (environmentId === null) return;
    let current = true;
    void client.getMetadata({ environmentId }).then((answer) => {
      if (!current) return;
      if (answer.ok) setState((s) => ({ ...s, tables: answer.value.tables, views: answer.value.views, applications: answer.value.applications, columnTables: answer.value.columnTables }));
      else setState((s) => ({ ...s, problem: answer.error.message }));
    });
    return () => {
      current = false;
    };
  }, [client, environmentId]);

  const refresh = useCallback(
    async (applicationId: ApplicationId): Promise<LoadOutcome | null> => {
      const id = environmentRef.current;
      if (id === null || running.current !== null) return null;
      const requestId = crypto.randomUUID();
      running.current = requestId;
      loadingApplication.current = applicationId;
      setState((s) => ({ ...s, loading: applicationId, problem: null, progress: { applicationId, phase: "names", done: 0, total: 0 } }));
      const answer = await client.refreshMetadata({ requestId, environmentId: id, applicationId });
      running.current = null;
      loadingApplication.current = null;
      if (!answer.ok) {
        setState((s) => ({ ...s, loading: null, progress: null }));
        return answer.error.kind === "cancelled" ? { kind: "info", text: "You stopped the update." } : { kind: "error", text: answer.error.message };
      }
      columnCache.current.clear();
      const saved = await client.getMetadata({ environmentId: id });
      const count = answer.value.tableCount;
      const withColumns = answer.value.columnTables > 0 ? ` Saved the columns of ${formatCount(answer.value.columnTables)} tables and views.` : "";
      const notice = `Loaded ${formatCount(count)} ${count === 1 ? "name" : "names"}.${count === 0 ? " Check the prefixes." : ""}${withColumns}${answer.value.incomplete ? " Some names are missing because of the row limit." : ""}`;
      // The person may have switched environment while this ran.
      if (environmentRef.current !== id || !saved.ok) {
        setState((s) => ({ ...s, loading: null, progress: null }));
        return { kind: "ok", text: notice };
      }
      setState((s) => ({ ...s, loading: null, progress: null, tables: saved.value.tables, views: saved.value.views, applications: saved.value.applications, columnTables: saved.value.columnTables }));
      return { kind: "ok", text: notice };
    },
    [client],
  );

  const stop = useCallback(() => {
    if (running.current !== null) void client.cancelQuery({ requestId: running.current });
  }, [client]);

  const columnsOf = useCallback(
    (table: string): Promise<readonly string[]> => {
      const id = environmentRef.current;
      if (id === null) return Promise.resolve([]);
      const key = `${id}|${table}`;
      const known = columnCache.current.get(key);
      if (known !== undefined) return known;
      const pending = client.getColumns({ requestId: crypto.randomUUID(), environmentId: id, table }).then((answer) => {
        if (answer.ok) return answer.value.names;
        // Try again next time instead of remembering a failure.
        columnCache.current.delete(key);
        return [];
      });
      columnCache.current.set(key, pending);
      return pending;
    },
    [client],
  );

  const clear = useCallback(async (): Promise<string | null> => {
    const id = environmentRef.current;
    if (id === null) return null;
    const answer = await client.clearMetadata({ environmentId: id });
    if (!answer.ok) return answer.error.message;
    columnCache.current.clear();
    setState((s) => ({ ...s, tables: [], views: [], applications: NONE, columnTables: 0 }));
    return null;
  }, [client]);

  const saveSettings = useCallback(
    async (settings: MetadataSettings): Promise<string | null> => {
      const answer = await client.saveMetadataSettings({ settings });
      if (!answer.ok) return answer.error.message;
      setState((s) => ({ ...s, settings: answer.value }));
      return null;
    },
    [client],
  );

  return { ...state, refresh, stop, columnsOf, clear, saveSettings };
}
