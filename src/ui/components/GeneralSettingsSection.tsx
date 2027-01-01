import { weakColors } from "../logic/themeCss";
import { useEffect, useMemo, useState } from "react";
import { useClient } from "../clientContext";
import { onThemesChanged } from "../client";
import { pickTheme } from "../../core/themes/theme";
import { DEFAULT_PREFERENCES, INTERFACE_SIZES } from "../../core/preferences/preferences";
import type { EnvironmentSummary } from "../../core/ipc/contracts";
import { environmentOptionLabel } from "../logic/environmentForm";
import type { AppThemeApi } from "../useAppTheme";
import type { PreferencesApi } from "../usePreferences";
import { HistoryCard, useHistoryForm } from "./HistoryCard";
import { ConfirmDialog } from "./ConfirmDialog";
import { ContextMenu } from "./ContextMenu";
import { SettingsFooter } from "./SettingsFooter";
import { CustomThemeCards, SYSTEM_THEME, ThemePicker } from "./ThemePicker";
import { useToast } from "./Toasts";

/** Appearance, new tabs, startup and query history. */
export function GeneralSettingsSection({ prefs, appTheme, environments }: { readonly prefs: PreferencesApi; readonly appTheme: AppThemeApi; readonly environments: readonly EnvironmentSummary[] }) {
  const toast = useToast();
  const client = useClient();
  const preview = appTheme.preview;
  const history = useHistoryForm();
  const [themeId, setThemeId] = useState<string>(prefs.preferences.theme);
  const [followSystem, setFollowSystem] = useState(prefs.preferences.followSystemTheme);
  const [interfaceSize, setInterfaceSize] = useState(prefs.preferences.interfaceSize);
  const [envId, setEnvId] = useState<string>(prefs.preferences.newTabEnvironmentId ?? "");
  const [startHidden, setStartHidden] = useState(prefs.preferences.startPanelHidden);

  // Show what was loaded from disk once it arrives.
  useEffect(() => {
    setThemeId(prefs.preferences.theme);
    setFollowSystem(prefs.preferences.followSystemTheme);
    setInterfaceSize(prefs.preferences.interfaceSize);
    setEnvId(prefs.preferences.newTabEnvironmentId ?? "");
    setStartHidden(prefs.preferences.startPanelHidden);
  }, [prefs.preferences]);

  const selected = useMemo(() => pickTheme(themeId, appTheme.custom), [themeId, appTheme.custom]);

  // The themes folder is read and watched only while this page is open.
  const reload = appTheme.reload;
  useEffect(() => {
    const stop = onThemesChanged(() => void reload());
    void client.watchThemes({ on: true }).then(() => reload());
    return () => {
      stop();
      void client.watchThemes({ on: false });
    };
  }, [client, reload]);

  // The chosen theme is shown at once; leaving the page puts the saved theme back.
  const systemTheme = appTheme.systemTheme;
  const shown = followSystem ? systemTheme : selected;
  const weak = useMemo(() => weakColors(shown), [shown]);
  useEffect(() => {
    preview(followSystem ? systemTheme : selected);
  }, [followSystem, systemTheme, selected, preview]);
  useEffect(
    () => () => {
      preview(null);
    },
    [preview],
  );

  const save = async (): Promise<void> => {
    if (!(await history.save())) {
      toast("error", "Correct the history settings first.");
      return;
    }
    const problem = await prefs.save({ ...prefs.preferences, theme: themeId, followSystemTheme: followSystem, interfaceSize, newTabEnvironmentId: envId === "" ? null : envId, startPanelHidden: startHidden });
    if (problem !== null) toast("error", problem);
    else toast("ok", "General settings saved.");
  };

  const chosen = followSystem ? SYSTEM_THEME : selected.id;
  const choose = (value: string): void => {
    setFollowSystem(value === SYSTEM_THEME);
    if (value !== SYSTEM_THEME) setThemeId(value);
  };

  const [menu, setMenu] = useState<{ readonly id: string; readonly x: number; readonly y: number } | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const toDelete = appTheme.custom.find((t) => t.id === deleteId);

  const remove = async (id: string): Promise<void> => {
    setDeleteId(null);
    const answer = await client.deleteTheme({ id });
    if (!answer.ok) toast("error", answer.error.message);
    await reload();
    if (!answer.ok) return;
    // A deleted theme that was chosen gives way to System.
    if (themeId === id) {
      setThemeId(DEFAULT_PREFERENCES.theme);
      setFollowSystem(true);
    }
    if (prefs.preferences.theme === id) await prefs.save({ ...prefs.preferences, theme: DEFAULT_PREFERENCES.theme, followSystemTheme: true });
  };

  const openThemes = async (): Promise<void> => {
    const answer = await client.openThemesFolder({});
    if (!answer.ok) toast("error", answer.error.message);
  };

  return (
    <section className="settings-page" aria-labelledby="general-heading">
      <div className="settings-scroll">
        <h1 id="general-heading">General Settings</h1>
        <p className="muted">How the app looks, how it starts, and query history.</p>
        <div className="card">
          <h2>Appearance</h2>
          <ThemePicker chosen={chosen} onChoose={choose} />
          <label className="field-row">
            <span>Interface size</span>
            <select className="select" aria-describedby="interface-size-note" value={interfaceSize} onChange={(e) => { setInterfaceSize(INTERFACE_SIZES.find((s) => String(s) === e.target.value) ?? DEFAULT_PREFERENCES.interfaceSize); }}>
              {INTERFACE_SIZES.map((s) => (
                <option key={s} value={s}>{String(s)}%</option>
              ))}
            </select>
          </label>
          {weak.length > 0 ? <p className="notice-banner notice-warn">Some parts of this theme are difficult to read: {weak.join(", ")}.</p> : null}
          <p className="muted" id="theme-note">System is Light or Dark, the same as Windows.</p>
          <p className="muted" id="interface-size-note">Interface size makes all text and buttons larger when you save. To change only the text in the editor, press Ctrl+Plus or Ctrl+Minus.</p>
          <hr />
          <h3>Custom Themes</h3>
          <p className="muted">
            A theme is a JSON file. To add a theme, copy <code>example.json</code>. Change its <code>id</code>, <code>name</code> and colors, and save it as <code>&lt;id&gt;.json</code>. The new theme appears here. To delete one, right-click its card, or choose it and press Delete.
          </p>
          <CustomThemeCards chosen={chosen} custom={appTheme.custom} onChoose={choose} onMenu={(id, x, y) => { setMenu({ id, x, y }); }} onDelete={setDeleteId} />
          <div aria-live="polite">
            {appTheme.rejected.length > 0 ? (
              <div className="notice-banner notice-warn theme-rejected">
                <p>These theme files are not used:</p>
                <ul>
                  {appTheme.rejected.map((r) => (
                    <li key={r.file}>
                      <strong>{r.file}</strong>: {r.reason}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
          <button type="button" className="btn" onClick={() => void openThemes()}>
            Open Themes Folder
          </button>
        </div>
        <div className="card">
          <h2>Startup and New Tabs</h2>
          <label className="field-row">
            <span>A new tab starts on</span>
            <select className="select" value={envId} onChange={(e) => { setEnvId(e.target.value); }}>
              <option value="">The environment of the current tab</option>
              {environments.map((env) => (
                <option key={env.id} value={env.id}>{environmentOptionLabel(env)}</option>
              ))}
            </select>
          </label>
          <label className="check">
            <input type="checkbox" checked={startHidden} onChange={(e) => { setStartHidden(e.target.checked); }} /> Start with the side panel hidden
          </label>
        </div>
        <HistoryCard api={history} />
      </div>
      {menu === null ? null : (
        <ContextMenu x={menu.x} y={menu.y} items={[{ label: "Delete…", danger: true, onSelect: () => { setDeleteId(menu.id); } }]} onClose={() => { setMenu(null); }} />
      )}
      {toDelete === undefined ? null : (
        <ConfirmDialog
          title={`Delete ${toDelete.name}?`}
          message={`This deletes ${toDelete.id}.json from the themes folder. You cannot undo this.`}
          confirmLabel="Delete"
          cancelLabel="Keep it"
          onCancel={() => { setDeleteId(null); }}
          onConfirm={() => void remove(toDelete.id)}
        />
      )}
      <SettingsFooter
        onSave={() => void save()}
        onReset={() => {
          setThemeId(DEFAULT_PREFERENCES.theme);
          setFollowSystem(DEFAULT_PREFERENCES.followSystemTheme);
          setInterfaceSize(DEFAULT_PREFERENCES.interfaceSize);
          setEnvId("");
          setStartHidden(DEFAULT_PREFERENCES.startPanelHidden);
          history.reset();
        }}
      />
    </section>
  );
}
