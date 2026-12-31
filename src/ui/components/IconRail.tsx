import { CodeIcon, DatabaseIcon, GearIcon } from "./Icons";

export type AppView = "code" | "tables" | "settings";

interface Props {
  readonly view: AppView;
  readonly onSelect: (view: AppView) => void;
}

/** The narrow bar at the far left: Code and Tables and Views at the top, Settings at the bottom. */
export function IconRail({ view, onSelect }: Props) {
  const item = (target: AppView, label: string, icon: React.ReactNode) => (
    <button
      type="button"
      className={`rail-item rail-${target}${view === target ? " active" : ""}`}
      aria-label={label}
      aria-pressed={view === target}
      title={label}
      onClick={() => {
        onSelect(target);
      }}
    >
      {icon}
    </button>
  );
  return (
    <nav className="rail" aria-label="Main">
      {item("code", "Code", <CodeIcon />)}
      {item("tables", "Tables and Views", <DatabaseIcon />)}
      <span className="rail-spacer" />
      {item("settings", "Settings", <GearIcon />)}
    </nav>
  );
}
