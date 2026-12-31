import type { EnvironmentsState } from "../useEnvironments";
import type { AssistantApi } from "../useAssistant";
import type { SignInApi } from "../useSignIn";
import type { PreferencesApi } from "../usePreferences";
import type { AppThemeApi } from "../useAppTheme";
import { AssistantSettingsSection } from "./AssistantSettingsSection";
import { DataSettingsSection } from "./DataSettingsSection";
import { EditorSettingsSection } from "./EditorSettingsSection";
import { EnvironmentsSettingsSection } from "./EnvironmentsSettingsSection";
import { GeneralSettingsSection } from "./GeneralSettingsSection";
import { GearIcon } from "./Icons";

export type SettingsSection = "general" | "environments" | "data" | "editor" | "assistant";

const SECTIONS: readonly { readonly id: SettingsSection; readonly title: string; readonly subtitle: string }[] = [
  { id: "general", title: "General", subtitle: "Appearance, startup, history" },
  { id: "environments", title: "Environments", subtitle: "Tenant address and sign-in" },
  { id: "data", title: "Data and Diagnostics", subtitle: "Folders and the diagnostic log" },
  { id: "editor", title: "Editor", subtitle: "Font, limits, formatting" },
  { id: "assistant", title: "Ask AI", subtitle: "The assistant that it opens" },
];

interface Props {
  readonly environments: EnvironmentsState;
  readonly onChanged: () => void;
  readonly section: SettingsSection;
  readonly onSection: (section: SettingsSection) => void;
  readonly prefs: PreferencesApi;
  readonly appTheme: AppThemeApi;
  readonly assistant: AssistantApi;
  readonly signIn: SignInApi;
}

/** Settings: a list of sections on the left and the chosen one on the right. */
export function SettingsView({ environments, onChanged, section, onSection, prefs, appTheme, assistant, signIn }: Props) {
  return (
    <div className="settings">
      <nav className="settings-nav" aria-label="Settings sections">
        <div className="settings-nav-head">
          <h2 className="panel-title">Settings</h2>
          <GearIcon />
        </div>
        {SECTIONS.map((s) => (
          <button key={s.id} type="button" className={`settings-nav-item${section === s.id ? " active" : ""}`} aria-current={section === s.id ? "page" : undefined} onClick={() => { onSection(s.id); }}>
            <span className="strong">{s.title}</span>
            <span className="small">{s.subtitle}</span>
          </button>
        ))}
      </nav>
      {section === "general" ? <GeneralSettingsSection prefs={prefs} appTheme={appTheme} environments={environments.environments} /> : null}
      {section === "environments" ? <EnvironmentsSettingsSection environments={environments} signIn={signIn} onChanged={onChanged} /> : null}
      {section === "data" ? <DataSettingsSection prefs={prefs} /> : null}
      {section === "editor" ? <EditorSettingsSection prefs={prefs} /> : null}
      {section === "assistant" ? <AssistantSettingsSection assistant={assistant} /> : null}
    </div>
  );
}
