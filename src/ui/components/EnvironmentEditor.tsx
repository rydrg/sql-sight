import { useEffect, useId, useRef, useState } from "react";
import type { EnvironmentSummary } from "../../core/ipc/contracts";
import { AUTH_MODE_NAMES, AUTH_MODES, usesPassword } from "../../core/environments/environment";
import { useClient } from "../clientContext";
import { CreateReportDialog } from "./CreateReportDialog";
import type { ReportPlace } from "./CreateReportDialog";
import type { SignInApi } from "../useSignIn";
import { useToast } from "./Toasts";
import { checkForm, createdMessage, EMPTY_FORM, formFromEnvironment, isChanged, losesPassword, testBlocker, testedMessage } from "../logic/environmentForm";
import type { EnvironmentForm, FormErrors, FormField } from "../logic/environmentForm";

interface Props {
  /** The environment being edited, or null to add a new one. */
  readonly environment: EnvironmentSummary | null;
  /** Called after anything was saved or deleted, so the list can refresh. */
  readonly onChanged: () => void;
  /** Called after Save worked, with the saved environment (so a new one can be selected in the list). */
  readonly onSaved: (environment: EnvironmentSummary) => void;
  readonly onDeleted: () => void;
  /** Cancel: undo what was typed (an existing environment) or stop adding (a new one). */
  /** Make a copy of the saved environment. */
  readonly onDuplicate: (id: string) => void;
  readonly onCancel: () => void;
  readonly signIn: SignInApi;
}

type Notice = { readonly kind: "ok" | "error" | "info"; readonly text: string } | null;

/** The fields in the order of the form. */
const FORM_FIELDS: readonly FormField[] = ["name", "type", "tenantUrl", "username", "reportPath"];
const SIGN_IN_TEXT = { signed_in: "signed in", unchecked: "not checked", expired: "expired", signed_out: "signed out" } as const;

/** The form for one environment, shown beside the list of environments. */
export function EnvironmentEditor({ environment, onChanged, onSaved, onDeleted, onDuplicate, onCancel, signIn }: Props) {
  const client = useClient();
  const toast = useToast();
  const ids = useId();
  const [saved, setSaved] = useState<EnvironmentSummary | null>(environment);
  const [form, setForm] = useState<EnvironmentForm>(environment === null ? EMPTY_FORM : formFromEnvironment(environment));
  const [errors, setErrors] = useState<FormErrors>({});
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState<"saving" | "testing" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [askCreate, setAskCreate] = useState(false);
  const testId = useRef<string | null>(null);
  const firstField = useRef<HTMLInputElement>(null);

  useEffect(() => {
    firstField.current?.focus();
  }, []);

  // Leaving the form while a test runs stops it.
  useEffect(() => {
    return () => {
      if (testId.current !== null) void client.cancelQuery({ requestId: testId.current });
    };
  }, [client]);

  const set = <K extends keyof EnvironmentForm>(key: K, value: EnvironmentForm[K]): void => {
    setForm((f) => ({ ...f, [key]: value }));
    if (key !== "password") setErrors((e) => ({ ...e, [key]: undefined }));
    setNotice(null);
  };

  /** Save the settings, then the password if one was typed. Returns the saved environment, or null after showing why not. */
  async function persist(noReportYet = false): Promise<EnvironmentSummary | null> {
    const checked = checkForm(form, saved?.id, noReportYet);
    if (!checked.ok) {
      setErrors(checked.errors);
      const first = FORM_FIELDS.find((key) => checked.errors[key] !== undefined);
      if (first !== undefined) document.getElementById(`${ids}-${first}`)?.focus();
      setNotice({ kind: "error", text: "Correct the fields that show an error." });
      return null;
    }
    let current = saved;
    if (isChanged({ ...form, password: "" }, saved)) {
      const answer = await client.saveEnvironment({ environment: checked.environment });
      if (!answer.ok) {
        setNotice({ kind: "error", text: answer.error.message });
        return null;
      }
      current = answer.value.environment;
    }
    if (current === null) return null;
    if (usesPassword(form.authMode) && form.password !== "") {
      const stored = await client.setPassword({ environmentId: current.id, password: form.password });
      // The password field is emptied either way, so it is not left sitting in the window.
      setForm((f) => ({ ...f, password: "" }));
      if (!stored.ok) {
        setSaved(current);
        onChanged();
        setNotice({ kind: "error", text: `The settings are saved. The password is not saved: ${stored.error.message}` });
        return null;
      }
      current = { ...current, hasPassword: true };
    }
    setSaved(current);
    setForm(formFromEnvironment(current));
    onChanged();
    return current;
  }

  async function onSave(): Promise<void> {
    setBusy("saving");
    const removed = losesPassword(form, saved);
    const result = await persist();
    setBusy(null);
    if (result !== null) {
      setNotice(null);
      if (removed && usesPassword(result.authMode) && !result.hasPassword) toast("info", `Environment "${result.name}" saved. The tenant address changed, so the saved password was removed. Enter the password again before you run a query.`);
      else toast("ok", `Environment "${result.name}" saved.`);
      onSaved(result);
    }
  }

  async function onTest(): Promise<void> {
    setBusy("saving");
    setNotice({ kind: "info", text: "Saving…" });
    const current = await persist();
    if (current === null) {
      setBusy(null);
      return;
    }
    if (!(await signedIn(current))) return;
    const requestId = crypto.randomUUID();
    testId.current = requestId;
    setBusy("testing");
    setNotice({ kind: "info", text: "Testing the connection…" });
    const answer = await client.testConnection({ requestId, environmentId: current.id });
    testId.current = null;
    setBusy(null);
    setNotice(null);
    if (answer.ok) toast("ok", testedMessage(current.name, { ok: true, durationMs: answer.value.durationMs }));
    else toast("error", testedMessage(current.name, { ok: false, message: answer.error.message }));
  }

  /** Browser sign-in: open the window first when nobody is signed in yet. False after showing why it did not work. */
  async function signedIn(current: EnvironmentSummary): Promise<boolean> {
    if (current.authMode !== "sso" || (signIn.stateOf(current.id) ?? "expired") !== "expired") return true;
    setBusy("testing");
    setNotice({ kind: "info", text: "Waiting for the sign-in window to finish…" });
    const problem = await signIn.signIn(current.id);
    if (problem === null) return true;
    setBusy(null);
    setNotice({ kind: "error", text: problem });
    return false;
  }

  /** Save, sign in if necessary, and create the report. Its path goes into the form, and Save keeps it. */
  async function onCreateReport(place: ReportPlace): Promise<void> {
    setAskCreate(false);
    setBusy("saving");
    const current = await persist(true);
    if (current === null) {
      setBusy(null);
      return;
    }
    if (!(await signedIn(current))) return;
    const requestId = crypto.randomUUID();
    testId.current = requestId;
    setBusy("testing");
    setNotice({ kind: "info", text: "Creating the report in BI Publisher…" });
    const answer = await client.publishReport({ requestId, environmentId: current.id, place });
    testId.current = null;
    setBusy(null);
    setNotice(null);
    await signIn.refresh();
    if (!answer.ok) {
      toast("error", createdMessage({ ok: false, message: answer.error.message }));
      return;
    }
    const { reportPath } = answer.value;
    setForm((f) => ({ ...f, reportPath }));
    setErrors({});
    toast("ok", createdMessage({ ok: true, reportPath, savedPath: current.reportPath }));
  }

  function onCancelTest(): void {
    if (testId.current !== null) void client.cancelQuery({ requestId: testId.current });
  }

  async function onClearPassword(): Promise<void> {
    if (saved === null) return;
    const answer = await client.clearPassword({ environmentId: saved.id });
    if (!answer.ok) {
      setNotice({ kind: "error", text: answer.error.message });
      return;
    }
    setSaved({ ...saved, hasPassword: false });
    onChanged();
    setNotice({ kind: "info", text: "SQL Sight deleted the saved password." });
  }

  async function onDelete(): Promise<void> {
    if (saved === null) return;
    const answer = await client.deleteEnvironment({ environmentId: saved.id });
    if (!answer.ok) {
      setNotice({ kind: "error", text: answer.error.message });
      setConfirmDelete(false);
      return;
    }
    onChanged();
    onDeleted();
  }

  const blocker = testBlocker(form, saved, saved?.id);
  const createBlocker = testBlocker(form, saved, saved?.id, true);
  const canCreate = form.authMode !== "password";
  const movedServer = losesPassword(form, saved);
  const working = busy !== null;
  const field = (key: FormField, label: string, input: React.ReactNode, hint?: React.ReactNode) => (
    <div className="form-field">
      <label htmlFor={`${ids}-${key}`}>{label}</label>
      {input}
      {errors[key] !== undefined ? (
        <p className="field-error" id={`${ids}-${key}-error`}>
          {errors[key]}
        </p>
      ) : hint !== undefined ? (
        <p className="field-hint">{hint}</p>
      ) : null}
    </div>
  );
  const text = (key: Exclude<FormField, "type">, extra: { readonly placeholder?: string } = {}) => (
    <input
      id={`${ids}-${key}`}
      ref={key === "name" ? firstField : undefined}
      className="input"
      type="text"
      value={form[key]}
      disabled={working}
      spellCheck={false}
      autoComplete="off"
      aria-invalid={errors[key] !== undefined}
      aria-describedby={errors[key] !== undefined ? `${ids}-${key}-error` : undefined}
      onChange={(e) => {
        set(key, e.target.value);
      }}
      {...extra}
    />
  );

  return (
    <div className="env-editor" role="form" aria-labelledby={`${ids}-title`}>
      <div className="env-editor-scroll">
        <h2 id={`${ids}-title`}>{saved === null ? "Add Environment" : "Edit Environment"}</h2>
        <div className="form-grid">
          {field("name", "Name (required)", text("name"))}
          {field(
            "type",
            "Environment Type (required)",
            <select
              id={`${ids}-type`}
              className="select"
              value={form.type}
              disabled={working}
              aria-invalid={errors.type !== undefined}
              aria-describedby={errors.type !== undefined ? `${ids}-type-error` : undefined}
              onChange={(e) => {
                set("type", e.target.value as EnvironmentForm["type"]);
              }}
            >
              <option value="">Choose…</option>
              <option value="dev">Dev</option>
              {/* Only for an environment that was saved with it in an earlier version. */}
              {saved?.type === "test" ? <option value="test">Test</option> : null}
              <option value="prod">Prod</option>
            </select>,
          )}
        </div>
        {field("tenantUrl", "Tenant (required)", text("tenantUrl", { placeholder: "https://your-tenant.example.com" }))}
        <div className="form-field">
          <label htmlFor={`${ids}-authMode`}>Sign-in method</label>
          <select
            id={`${ids}-authMode`}
            className="select"
            value={form.authMode}
            disabled={working}
            onChange={(e) => {
              set("authMode", AUTH_MODES.find((mode) => mode === e.target.value) ?? "basic");
            }}
          >
            {AUTH_MODES.map((mode) => (
              <option key={mode} value={mode}>
                {AUTH_MODE_NAMES[mode]}
              </option>
            ))}
          </select>
        </div>
        {usesPassword(form.authMode) ? (
          <p className="field-hint form-note">
            SQL Sight keeps the password in Windows Credential Manager, not in a file.{" "}
            {saved?.hasPassword === true ? (
              <button type="button" className="link" disabled={working} onClick={() => void onClearPassword()}>
                Delete saved password
              </button>
            ) : null}
          </p>
        ) : null}
        {form.authMode === "sso" ? (
          <>
            <p className="field-hint form-note">
              {saved === null ? "Save the environment, then sign in here." : null}
              {saved !== null ? (
                <>
                  Status: {SIGN_IN_TEXT[signIn.stateOf(saved.id) ?? "signed_out"]}.{" "}
                  {(signIn.stateOf(saved.id) ?? "expired") === "expired" ? <button
                    type="button"
                    className="link"
                    disabled={working}
                    onClick={() => {
                      void signIn.signIn(saved.id).then((problem) => {
                        setNotice(problem === null ? { kind: "info", text: "You are possibly signed in. Test the connection to make sure." } : { kind: "error", text: problem });
                      });
                    }}
                  >
                    Sign in
                  </button> : null}
                  {signIn.stateOf(saved.id) !== null ? (
                    <>
                      {" "}
                      <button
                        type="button"
                        className="link"
                        disabled={working}
                        onClick={() => {
                          void signIn.signOut(saved.id);
                        }}
                      >
                        Sign out
                      </button>
                    </>
                  ) : null}
                </>
              ) : null}
            </p>
          </>
        ) : (
        <div className="form-grid">
          {field("username", "User name (required)", text("username"))}
          <div className="form-field">
            <label htmlFor={`${ids}-password`}>Password (required)</label>
            <input
              id={`${ids}-password`}
              className="input"
              type="password"
              value={form.password}
              disabled={working}
              autoComplete="new-password"
              placeholder={saved?.hasPassword === true && !movedServer ? "Saved. Leave blank to keep it." : ""}
              aria-describedby={movedServer ? `${ids}-password-hint` : undefined}
              onChange={(e) => {
                set("password", e.target.value);
              }}
            />
            {movedServer ? (
              <p className="field-hint" id={`${ids}-password-hint`}>
                The tenant address changed. Enter the password again. SQL Sight does not send the saved password to a new address.
              </p>
            ) : null}
          </div>
        </div>
        )}
        {field(
          "reportPath",
          "Proxy report path (required)",
          <div className="path-row">
            {text("reportPath", { placeholder: "/Custom/Folder/Report.xdo" })}
            {canCreate ? (
              // Not "disabled" while it works: the closed dialog gives the focus back to this button.
              <button type="button" className="btn" disabled={createBlocker !== null} aria-disabled={working} title={createBlocker ?? undefined} onClick={() => { if (!working) setAskCreate(true); }}>
                Create Report…
              </button>
            ) : null}
          </div>,
          <>
            {canCreate ? "Use Create Report to add the report to BI Publisher. " : ""}
            If you already have a report in the instance, please mention the full path above. Examples include /Custom/Folder/Report.xdo (if the report is stored in Shared Folders) or /~user.name/Folder/Report.xdo (if the report is in My Folders).
          </>,
        )}
        {askCreate && form.type !== "" ? <CreateReportDialog environmentName={form.name.trim()} environmentType={form.type} tenantUrl={form.tenantUrl.trim()} username={usesPassword(form.authMode) ? form.username.trim() : ""} onCancel={() => { setAskCreate(false); }} onCreate={(place) => void onCreateReport(place)} /> : null}

        <div className="dialog-test">
          {busy === "testing" ? (
            <button type="button" className="btn" onClick={onCancelTest}>
              Cancel
            </button>
          ) : (
            <button type="button" className="btn" disabled={working || blocker !== null} title={blocker ?? undefined} onClick={() => void onTest()}>
              {isChanged(form, saved) ? "Save and test connection" : "Test connection"}
            </button>
          )}
          <p className={`notice notice-${notice?.kind ?? "none"}`} role="status" aria-live="polite">
            {notice?.text ?? (blocker !== null ? blocker : "")}
          </p>
        </div>

      </div>
        <div className="dialog-actions env-editor-actions">
          <button type="button" className="btn btn-primary" disabled={working} onClick={() => void onSave()}>
            Save
          </button>
          <button type="button" className="btn" disabled={working} onClick={onCancel}>
            Cancel
          </button>
          <span className="dialog-spacer" />
          {saved !== null && !confirmDelete ? (
            <button type="button" className="btn" disabled={working} onClick={() => { onDuplicate(saved.id); }}>
              Duplicate
            </button>
          ) : null}
          {saved !== null ? (
            confirmDelete ? (
              <>
                <span className="muted">Delete this environment and its saved password?</span>
                <button type="button" className="btn btn-prod" onClick={() => void onDelete()}>
                  Delete
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setConfirmDelete(false);
                  }}
                >
                  Keep it
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn btn-danger-quiet"
                disabled={working}
                onClick={() => {
                  setConfirmDelete(true);
                }}
              >
                Delete environment
              </button>
            )
          ) : null}
        </div>
    </div>
  );
}
