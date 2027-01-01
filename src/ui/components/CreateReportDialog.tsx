import { useId, useRef, useState } from "react";
import type { PublishReportRequest } from "../../core/ipc/contracts";
import type { EnvironmentType } from "../../core/environments/environment";
import { FOLDER_NAME } from "../../core/bip/catalog";
import { CUSTOM_FOLDER } from "../../core/bip/publish";
import { EnvironmentBadge } from "./Badge";
import { AppDialog } from "./AppDialog";

export type ReportPlace = PublishReportRequest["place"];

interface Props {
  readonly environmentName: string;
  readonly environmentType: EnvironmentType;
  readonly tenantUrl: string;
  /** Empty with browser sign-in: BI Publisher then says whose folder it is. */
  readonly username: string;
  readonly onCreate: (place: ReportPlace) => void;
  readonly onCancel: () => void;
}

/** Ask where to create the report, and say exactly what SQL Sight will write in BI Publisher. */
export function CreateReportDialog({ environmentName, environmentType, tenantUrl, username, onCreate, onCancel }: Props) {
  const id = useId();
  const first = useRef<HTMLInputElement>(null);
  const [place, setPlace] = useState<ReportPlace>("my_folders");
  // One environment uses one report, so this is a choice of one.
  const choice = (value: ReportPlace, label: string, path: string) => (
    <div>
      <label className="radio">
        <input type="radio" name={`${id}-place`} ref={value === "my_folders" ? first : undefined} checked={place === value} aria-describedby={`${id}-${value}`} onChange={() => { setPlace(value); }} /> {label}
      </label>
      <p className="field-hint" id={`${id}-${value}`}>
        {path}
      </p>
    </div>
  );
  return (
    <AppDialog title="Create the report in BI Publisher?" className="dialog-small" describedBy={`${id}-text`} initialFocus={first} onClose={onCancel}>
      <div id={`${id}-text`}>
        <p>SQL Sight adds a helper report and data model to the instance. If the files are already present, they will be overwritten.</p>
        <dl className="report-target">
          <dt>Instance Name:</dt>
          <dd>
            {environmentName} <EnvironmentBadge type={environmentType} />
          </dd>
          <dt>Tenant:</dt>
          <dd>{tenantUrl}</dd>
        </dl>
      </div>
      <fieldset className="report-place">
        <legend>Location:</legend>
        {choice("my_folders", "My Folders: Only for You", `/~${username === "" ? "your.user.name" : username}/${FOLDER_NAME}`)}
        {choice("custom", "Custom: Visible to Other Users", CUSTOM_FOLDER)}
      </fieldset>
      <div role="status">
        {place === "custom" ? (
          <p className="notice-banner notice-warn">
            Anyone who can run this report can read everything that its data source can read, also outside SQL Sight. After it is created, limit who can open the folder. Help, then BI Publisher Setup, step 5, tells how.
          </p>
        ) : null}
      </div>
      <div className="dialog-actions">
        <span className="dialog-spacer" />
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="btn btn-primary" onClick={() => { onCreate(place); }}>
          Create
        </button>
      </div>
    </AppDialog>
  );
}
