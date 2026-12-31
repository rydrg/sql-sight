import { useState } from "react";
import type { WorkspaceView } from "../../core/ipc/contracts";
import type { MetadataApi } from "../useMetadata";
import { Chevron, CollapseIcon } from "./Icons";
import { moveInList } from "../listFocus";
import { TablesPanel } from "./TablesPanel";

interface Props {
  readonly workspace: WorkspaceView;
  readonly openDocuments: readonly { readonly id: string; readonly title: string; readonly dirty: boolean }[];
  readonly activeId: string;
  readonly onSelect: (id: string) => void;
  readonly onOpenPath: (path: string) => void;
  readonly onPin: () => void;
  readonly onUnpin: (path: string) => void;
  /** Empty the recent files list (the files themselves are not touched). */
  readonly onClearRecent: () => void;
  readonly metadata: MetadataApi;
  readonly environmentName: string | null;
  readonly onInsert: (text: string) => void;
  readonly onSelectAll: (table: string) => void;
  /** Go to the Tables and Views page, to load names. */
  readonly onOpenTables: () => void;
  readonly onCollapse: () => void;
  /** Width in pixels, set by dragging the bar beside the panel. */
  readonly width: number;
}

/** The pop-out panel of the Code view: open documents, tables and views, and pinned folders. */
export function SidePanel({ workspace, openDocuments, activeId, onSelect, onOpenPath, onPin, onUnpin, onClearRecent, metadata, environmentName, onInsert, onSelectAll, onOpenTables, onCollapse, width }: Props) {
  const [documentsOpen, setDocumentsOpen] = useState(true);
  const [tablesOpen, setTablesOpen] = useState(true);
  const [foldersOpen, setFoldersOpen] = useState(false);
  return (
    <div className="panel" data-region="panel" style={{ width }}>
      <div className="panel-top">
        <span className="panel-heading-title">Workspace</span>
        <button type="button" className="icon-button" aria-label="Hide the panel" title="Hide the panel" onClick={onCollapse}>
          <CollapseIcon open />
        </button>
      </div>
      <h2 className="section-title">
        <button type="button" className="section-head" aria-expanded={documentsOpen} onClick={() => { setDocumentsOpen(!documentsOpen); }}>
          <Chevron open={documentsOpen} /> Open Documents
        </button>
      </h2>
      {documentsOpen ? (
        <ul className="file-list" onKeyDown={moveInList}>
          {openDocuments.map((doc) => (
            <li key={doc.id}>
              <button type="button" data-item aria-current={doc.id === activeId} className={`file-link${doc.id === activeId ? " active" : ""}`} onClick={() => { onSelect(doc.id); }}>
                {doc.title}
                {doc.dirty ? <span className="dirty-dot inline" role="img" aria-label="Unsaved changes" /> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <h2 className="section-title">
        <button type="button" className="section-head" aria-expanded={tablesOpen} onClick={() => { setTablesOpen(!tablesOpen); }}>
          <Chevron open={tablesOpen} /> Tables
        </button>
      </h2>
      {tablesOpen ? <TablesPanel metadata={metadata} environmentName={environmentName} onInsert={onInsert} onSelectAll={onSelectAll} onOpenTables={onOpenTables} /> : null}
      <h2 className="section-title">
        <button type="button" className="section-head" aria-expanded={foldersOpen} onClick={() => { setFoldersOpen(!foldersOpen); }}>
          <Chevron open={foldersOpen} /> Folders and Recent Files
        </button>
      </h2>
      {foldersOpen ? (
        <div className="section-body">
          <div className="panel-heading">
            <span className="muted">Pinned folders</span>
            <button type="button" className="btn btn-small" onClick={onPin}>
              + Add
            </button>
          </div>
          {workspace.pinned.length === 0 ? <p className="muted">Pin a folder to list its .sql files here.</p> : null}
          {workspace.pinned.map((folder) => (
            <div key={folder.path} className="folder">
              <div className="folder-head">
                <span className="folder-path" title={folder.path}>
                  {folder.path}
                </span>
                <button type="button" className="tab-close always" aria-label={`Unpin ${folder.path}`} onClick={() => { onUnpin(folder.path); }}>
                  ×
                </button>
              </div>
              {!folder.available ? <p className="field-error">This folder cannot be read.</p> : null}
              <ul className="file-list" onKeyDown={moveInList}>
                {folder.files.map((file) => (
                  <li key={file.path}>
                    <button type="button" data-item className="file-link" onClick={() => { onOpenPath(file.path); }}>
                      {file.name}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <div className="recent-head">
            <span className="muted">Recent files</span>
            {workspace.recent.length > 0 ? (
              <button type="button" className="link" title="Remove the names from this list. The files are not deleted." onClick={onClearRecent}>
                Clear list
              </button>
            ) : null}
          </div>
          {workspace.recent.length === 0 ? <p className="muted">Files you open or save appear here.</p> : null}
          <ul className="file-list" onKeyDown={moveInList}>
            {workspace.recent.map((file) => (
              <li key={file.path}>
                <button type="button" data-item className="file-link" title={file.path} onClick={() => { onOpenPath(file.path); }}>
                  {file.name}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
