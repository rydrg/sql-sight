import { formatCount } from "../logic/format";
import { useEffect } from "react";
import { APPLICATION_NAMES } from "../../core/metadata/names";
import type { MetadataApi } from "../useMetadata";
import { useProgressToast } from "./Toasts";

/** Keeps a toast on screen while table names (and then columns) load, so it is clear something is happening in the background. */
export function MetadataProgressToast({ metadata }: { readonly metadata: MetadataApi }) {
  const progressToast = useProgressToast();
  const { progress, stop } = metadata;
  useEffect(() => {
    if (progress === null) {
      progressToast.hide();
      return;
    }
    const name = APPLICATION_NAMES[progress.applicationId];
    const shown = progress.phase === "names" ? Math.min(progress.done + 1, progress.total) : progress.done;
    const counted = progress.total > 0 ? ` ${formatCount(shown)} of ${formatCount(progress.total)}` : "";
    progressToast.show({
      title: `Update of names: ${name}`,
      body: progress.phase === "names" ? `Table and view names, prefix${counted === "" ? "…" : counted}` : `Columns of tables and views,${counted === "" ? "…" : counted + " done"}`,
      value: progress.done,
      max: progress.total,
      onStop: stop,
    });
  }, [progress, progressToast, stop]);
  // Take the toast down if the page goes away mid-load.
  useEffect(() => () => { progressToast.hide(); }, [progressToast]);
  return null;
}
