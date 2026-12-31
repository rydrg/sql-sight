import { fluentThemeFor } from "../logic/fluentTheme";
import { weakColors } from "../logic/themeCss";
import { useEffect, useMemo, useState } from "react";
import { useClient } from "../clientContext";
import { BUILT_IN_THEMES, pickTheme } from "../../core/themes/theme";
import { DEFAULT_PREFERENCES, INTERFACE_SIZES } from "../../core/preferences/preferences";
import type { EnvironmentSummary } from "../../core/ipc/contracts";
import { environmentOptionLabel } from "../logic/environmentForm";
import type { AppThemeApi } from "../useAppTheme";
import type { PreferencesApi } from "../usePreferences";
import { HistoryCard, useHistoryForm } from "./HistoryCard";
import { SettingsFooter } from "./SettingsFooter";
import { useToast } from "./Toasts";

/** In the Theme list: Light or Dark, the same as Windows. It cannot be the ID of a theme file. */
const SYSTEM_THEME = "@system";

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

  // The built-in themes, then any valid theme file found in the themes folder.
  const themes = useMemo(() => [...BUILT_IN_THEMES, ...appTheme.custom], [appTheme.custom]);
  const selected = useMemo(() => pickTheme(themeId, appTheme.custom), [themeId, appTheme.custom]);

  const weak = useMemo(() => weakColors(fluentThemeFor(selected), selected), [selected]);

  // The chosen theme is shown at once; leaving the page puts the saved theme back.
  const systemTheme = appTheme.systemTheme;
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
    const problem = await prefs.save({ ...prefs.preferences, theme: selected.id, followSystemTheme: followSystem, interfaceSize, newTabEnvironmentId: envId === "" ? null : envId, startPanelHidden: startHidden });
    if (problem !== null) toast("error", problem);
    else toast("ok", "General settings saved.");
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
          <label className="field-row">
            <span>Theme</span>
            <select
              className="select"
              aria-describedby="theme-note"
              value={followSystem ? SYSTEM_THEME : selected.id}
              onChange={(e) => {
                setFollowSystem(e.target.value === SYSTEM_THEME);
                if (e.target.value !== SYSTEM_THEME) setThemeId(e.target.value);
              }}
            >
              <option value={SYSTEM_THEME}>System (Light or Dark)</option>
              {themes.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          </label>
          <label className="field-row">
            <span>Interface size</span>
            <select className="select" aria-describedby="interface-size-note" value={interfaceSize} onChange={(e) => { setInterfaceSize(INTERFACE_SIZES.find((s) => String(s) === e.target.value) ?? DEFAULT_PREFERENCES.interfaceSize); }}>
              {INTERFACE_SIZES.map((s) => (
                <option key={s} value={s}>{String(s)}%</option>
              ))}
            </select>
          </label>
          {weak.length > 0 ? <p className="notice-banner notice-warn">Some parts of this theme are difficult to read: {weak.join(", ")}.</p> : null}
          <p className="muted" id="theme-note">The System theme is Light or Dark, the same as Windows.</p>
          <p className="muted" id="interface-size-note">Interface size makes all text and buttons larger when you save. To change only the text in the editor, press Ctrl+Plus or Ctrl+Minus.</p>
          <hr />
          <h3>Custom Themes</h3>
          <p className="muted">
            A theme is a JSON file. To add a theme, copy <code>example.json</code>. Change its <code>id</code>, <code>name</code> and colors, and save it as <code>&lt;id&gt;.json</code>. Then start SQL Sight again.
          </p>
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
