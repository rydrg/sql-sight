import { usesPassword } from "../../core/environments/environment";
import { EmptyIcon } from "./Icons";
import { useEffect, useState } from "react";
import type { EnvironmentsState } from "../useEnvironments";
import type { SignInApi } from "../useSignIn";
import { EnvironmentBadge } from "./Badge";
import { useClient } from "../clientContext";
import { ConfirmDialog } from "./ConfirmDialog";
import { ContextMenu } from "./ContextMenu";
import { EnvironmentEditor } from "./EnvironmentEditor";
import { useToast } from "./Toasts";
import { deletedAllMessage } from "../logic/environmentForm";

interface Props {
  readonly environments: EnvironmentsState;
  readonly signIn: SignInApi;
  readonly onChanged: () => void;
}

/** Environments in two panels: the list, and the form for the selected one. */
/** The tenant's host name, for the list ("your-tenant.example.com"); the text as typed when it is not a web address. */
export function tenantHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export function EnvironmentsSettingsSection({ environments, signIn, onChanged }: Props) {
  // An environment's id, "new" for a blank form, or null when nothing is chosen.
  const [selected, setSelected] = useState<string | null>(null);
  // Bumped by Cancel, so the form starts again from what was saved.
  const [resets, setResets] = useState(0);
  const client = useClient();
  const toast = useToast();
  const [menu, setMenu] = useState<{ readonly id: string; readonly x: number; readonly y: number } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const list = environments.environments;
  const [search, setSearch] = useState("");
  const needle = search.trim().toLowerCase();
  const visible = needle === "" ? list : list.filter((e) => e.name.toLowerCase().includes(needle) || tenantHost(e.tenantUrl).toLowerCase().includes(needle));

  /** A name for the copy that no other environment uses: "Dev (copy)", "Dev (copy 2)" and so on. */
  const copyName = (name: string): string => {
    const taken = new Set(list.map((e) => e.name.toLowerCase()));
    let candidate = `${name} (copy)`;
    for (let n = 2; taken.has(candidate.toLowerCase()); n += 1) candidate = `${name} (copy ${String(n)})`;
    return candidate;
  };
  const duplicate = async (id: string): Promise<void> => {
    const source = list.find((e) => e.id === id);
    if (source === undefined) return;
    const answer = await client.saveEnvironment({
      environment: { name: copyName(source.name), type: source.type, tenantUrl: source.tenantUrl, reportPath: source.reportPath, username: source.username, authMode: source.authMode },
    });
    if (!answer.ok) {
      toast("error", answer.error.message);
      return;
    }
    onChanged();
    setSelected(answer.value.environment.id);
    setResets((n) => n + 1);
    toast("ok", `Created "${answer.value.environment.name}".${usesPassword(source.authMode) ? " The password is not copied. Enter it before you test the connection." : ""}`);
  };
  const remove = async (id: string): Promise<void> => {
    setConfirmDeleteId(null);
    const name = list.find((e) => e.id === id)?.name ?? "The environment";
    const answer = await client.deleteEnvironment({ environmentId: id });
    if (!answer.ok) {
      toast("error", answer.error.message);
      return;
    }
    onChanged();
    toast("ok", `${name} was deleted.`);
  };
  const removeAll = async (): Promise<void> => {
    setConfirmDeleteAll(false);
    const answer = await client.deleteAllEnvironments({});
    // Also after a failure: the environments can be gone when only the passwords failed.
    setSelected(null);
    onChanged();
    void signIn.refresh();
    if (!answer.ok) toast("error", answer.error.message);
    else toast(answer.value.passwordsLeft > 0 ? "error" : "ok", deletedAllMessage(answer.value));
  };
  const current = selected === null || selected === "new" ? null : (list.find((e) => e.id === selected) ?? null);

  // Choose the first environment when the page opens, and when the chosen one no longer exists.
  useEffect(() => {
    if (environments.status !== "ready") return;
    if (selected === null || (selected !== "new" && !list.some((e) => e.id === selected))) setSelected(list[0]?.id ?? null);
  }, [environments.status, list, selected]);

  return (
    <section className="settings-page env-page" aria-labelledby="env-heading">
      <div className="env-list-panel">
        <div className="env-list-head">
          <h1 id="env-heading">Environments</h1>
          <button
            type="button"
            className={`btn${list.length > 0 ? " btn-primary" : ""}`}
            onClick={() => {
              setSelected("new");
              setResets((n) => n + 1);
            }}
          >
            + Add
          </button>
        </div>
        {environments.status === "error" ? (
          <p className="notice notice-error" role="alert">
            {environments.message}
          </p>
        ) : null}
        {environments.status === "ready" && list.length === 0 ? <p className="muted">No environments yet.</p> : null}
        {list.length > 5 ? (
          <input
            type="search"
            className="input env-search"
            placeholder="Search environments"
            aria-label="Search environments"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
            }}
          />
        ) : null}
        {needle !== "" && visible.length === 0 ? <p className="muted">No environment matches.</p> : null}
        <ul className="env-list">
          {visible.map((env) => (
            <li key={env.id}>
              <button
                type="button"
                className={`env-item${selected === env.id ? " active" : ""}`}
                aria-current={selected === env.id}
                onContextMenu={(event) => {
                  event.preventDefault();
                  setMenu({ id: env.id, x: event.clientX, y: event.clientY });
                }}
                onClick={() => {
                  setSelected(env.id);
                  setResets((n) => n + 1);
                }}
              >
                <span className="env-item-top">
                  <span className="strong">{env.name}</span>
                  <EnvironmentBadge type={env.type} />
                </span>
                <span className="env-item-tenant muted small">{tenantHost(env.tenantUrl)}</span>
              </button>
            </li>
          ))}
        </ul>
        {/* Also with no environment here: passwords of other copies can be left. */}
        <button type="button" className="btn btn-danger-quiet env-delete-all" onClick={() => { setConfirmDeleteAll(true); }}>
          Delete all environments…
        </button>
      </div>
      <div className="env-editor-panel">
        {selected === "new" || current !== null ? (
          <EnvironmentEditor
            // A fresh form for each environment opened, and again after Cancel.
            key={`${selected ?? "none"}-${String(resets)}`}
            signIn={signIn}
            environment={current}
            onChanged={onChanged}
            onSaved={(saved) => {
              setSelected(saved.id);
            }}
            onDeleted={() => {
              setSelected(null);
            }}
            onDuplicate={(id) => void duplicate(id)}
            onCancel={() => {
              if (selected === "new") setSelected(null);
              else setResets((n) => n + 1);
            }}
          />
        ) : (
          <div className="empty-state">
            <EmptyIcon kind="server" />
            <p>{list.length === 0 ? "No environments yet. Add one to start running queries." : "Choose an environment to edit it, or add a new one."}</p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setSelected("new");
                setResets((n) => n + 1);
              }}
            >
              + Add environment
            </button>
          </div>
        )}
      </div>
      {menu !== null ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={[
            { label: "Duplicate", onSelect: () => void duplicate(menu.id) },
            { label: "Delete…", danger: true, onSelect: () => { setConfirmDeleteId(menu.id); } },
          ]}
          onClose={() => {
            setMenu(null);
          }}
        />
      ) : null}
      {confirmDeleteAll ? (
        <ConfirmDialog
          title="Delete all environments and passwords?"
          message={[
            "SQL Sight deletes all the environments in this copy of the app.",
            "SQL Sight also deletes all its passwords from Windows Credential Manager. This includes the passwords that other copies of SQL Sight saved. Those copies keep their environments, but you must enter the passwords again.",
            "Your query files stay on the disk. You cannot undo this.",
          ]}
          confirmLabel="Delete all"
          cancelLabel="Cancel"
          onCancel={() => { setConfirmDeleteAll(false); }}
          onConfirm={() => void removeAll()}
        />
      ) : null}
      {confirmDeleteId !== null ? (
        <ConfirmDialog
          title={`Delete ${list.find((e) => e.id === confirmDeleteId)?.name ?? "this environment"}?`}
          message="This deletes the environment and its password. You cannot undo this."
          confirmLabel="Delete"
          cancelLabel="Keep it"
          onCancel={() => { setConfirmDeleteId(null); }}
          onConfirm={() => void remove(confirmDeleteId)}
        />
      ) : null}
    </section>
  );
}
