/**
 * Brings tabs back at start: from the saved session, and from autosave copies that no
 * open tab uses. It never drops text without a word: a copy that cannot be read stays
 * on the disk and is reported.
 */

import { LIMITS } from "../../core/ipc/contracts";
import type { AutosaveCopyInfo, IpcApi, SessionTab } from "../../core/ipc/contracts";
import { baseName, restoreDoc } from "./documents";
import type { DiskState, Doc } from "./documents";

type RestoreClient = Pick<IpcApi, "readFile" | "readAutosave" | "listAutosaves">;

export interface RestoredTabs {
  readonly docs: readonly Doc[];
  /** The tabs that have an autosave copy on the disk. It has to go when the tab no longer needs it. */
  readonly withCopy: ReadonlySet<string>;
  /** What to tell the person. */
  readonly problems: readonly string[];
}

const unreadCopy = (title: string): string => `SQL Sight could not read the unsaved text of "${title}". The copy stays on the disk.`;

interface Restored {
  /** Null when there is nothing to show. */
  readonly doc: Doc | null;
  readonly hasCopy?: boolean;
  readonly problem?: string;
}

async function restoreTab(client: RestoreClient, tab: SessionTab, newId: () => string): Promise<Restored> {
  if (tab.filePath === null) {
    const copy = await client.readAutosave({ docId: tab.id, kind: "untitled" });
    // No empty tab in its place: typing there would replace the copy.
    return copy.ok ? { doc: restoreDoc(tab, null, copy.value.text), hasCopy: copy.value.text !== null } : { doc: null, problem: unreadCopy(tab.title) };
  }
  // The file first: reading the copy then compares the file with the one the edits were made from.
  const file = await client.readFile({ path: tab.filePath });
  const disk: DiskState = file.ok ? { kind: "text", text: file.value.text } : { kind: file.error.kind === "not_found" ? "missing" : "unreadable" };
  const copy = await client.readAutosave({ docId: tab.id, kind: "edit" });
  if (copy.ok) return { doc: restoreDoc(tab, disk, copy.value.text, copy.value.fileChanged), hasCopy: copy.value.text !== null };
  // A new ID, so new edits in this tab do not replace the copy.
  return { doc: restoreDoc({ ...tab, id: newId() }, disk, null), problem: unreadCopy(baseName(tab.filePath)) };
}

function collect(restored: readonly Restored[]): RestoredTabs {
  return {
    docs: restored.flatMap((r) => (r.doc === null ? [] : [r.doc])),
    withCopy: new Set(restored.flatMap((r) => (r.doc !== null && r.hasCopy === true ? [r.doc.id] : []))),
    problems: restored.flatMap((r) => (r.problem === undefined ? [] : [r.problem])),
  };
}

/** The tabs of the last session, with their text. */
export async function restoreTabs(client: RestoreClient, tabs: readonly SessionTab[], newId: () => string): Promise<RestoredTabs> {
  return collect(await Promise.all(tabs.map((tab) => restoreTab(client, tab, newId))));
}

/** Autosave copies that belong to no open tab: the session was damaged, or a copy could not be read. One for each tab. */
export async function findLeftovers(client: RestoreClient, openIds: ReadonlySet<string>): Promise<readonly AutosaveCopyInfo[]> {
  const answer = await client.listAutosaves({});
  if (!answer.ok) return [];
  const seen = new Set(openIds);
  return answer.value.copies.filter((copy) => {
    if (seen.has(copy.docId)) return false;
    seen.add(copy.docId);
    return true;
  });
}

/** Open leftover copies as tabs. Edits go back to their file, unless that file is already open. */
export async function openLeftovers(client: RestoreClient, copies: readonly AutosaveCopyInfo[], open: readonly Doc[], newId: () => string): Promise<RestoredTabs> {
  const used = new Set(open.flatMap((d) => (d.filePath === null ? [] : [d.filePath.toLowerCase()])));
  const restored: Restored[] = [];
  for (const copy of copies.slice(0, Math.max(0, LIMITS.maxTabs - open.length))) {
    const title = copy.path === null ? "Untitled" : baseName(copy.path).slice(0, LIMITS.titleChars);
    if (copy.kind === "edit" && copy.path !== null && !used.has(copy.path.toLowerCase())) {
      used.add(copy.path.toLowerCase());
      const one = await restoreTab(client, { id: copy.docId, title, filePath: copy.path, environmentId: null }, newId);
      // Without its text there is nothing to bring back; the message says so.
      restored.push(one.problem === undefined ? one : { doc: null, problem: one.problem });
      continue;
    }
    const text = await client.readAutosave({ docId: copy.docId, kind: copy.kind });
    if (!text.ok) restored.push({ doc: null, problem: unreadCopy(title) });
    else if (text.value.text !== null) restored.push({ doc: restoreDoc({ id: copy.docId, title, filePath: null, environmentId: null }, null, text.value.text), hasCopy: true });
  }
  return collect(restored);
}
