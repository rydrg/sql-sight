import type { CSSProperties } from "react";
import { BUILT_IN_THEMES, builtInTheme } from "../../core/themes/theme";
import type { Theme, ThemeBase } from "../../core/themes/theme";

/** In the theme list: Light or Dark, the same as Windows. It cannot be the ID of a theme file. */
export const SYSTEM_THEME = "@system";

const BASE_NAMES: Readonly<Record<ThemeBase, string>> = { light: "Light", dark: "Dark", "high-contrast": "High contrast" };

const bar = (width: number, color: string): CSSProperties => ({ width, background: color });

/** A small picture of a theme: title bar, side bar, a few lines of SQL and the Run button. */
function Picture({ theme }: { readonly theme: Theme }) {
  const c = theme.colors;
  const e = theme.editor;
  const lines = [
    [e.keyword, 30, e.text, 46],
    [e.keyword, 22, e.string, 38],
    [e.keyword, 34, e.number, 18],
  ] as const;
  return (
    <span className="theme-picture">
      <span className="theme-picture-title" style={{ background: c.titleBar, borderBottomColor: c.titleBarLine }} />
      <span className="theme-picture-body">
        <span className="theme-picture-side" style={{ background: c.sideBar }} />
        <span className="theme-picture-editor" style={{ background: e.background }}>
          {lines.map(([first, width, second, rest]) => (
            <span key={width} className="theme-picture-line">
              <span style={bar(width, first)} />
              <span style={bar(rest, second)} />
            </span>
          ))}
          <span className="theme-picture-button" style={{ background: c.primaryButton }} />
        </span>
      </span>
    </span>
  );
}

interface CardProps {
  readonly value: string;
  readonly name: string;
  readonly note: string;
  readonly pictures: readonly Theme[];
  readonly chosen: string;
  readonly onChoose: (value: string) => void;
  /** A right-click or the menu key on the card, at this place in the window. */
  readonly onMenu?: (x: number, y: number) => void;
  /** The Delete key on the card. */
  readonly onDelete?: () => void;
}

function Card({ value, name, note, pictures, chosen, onChoose, onMenu, onDelete }: CardProps) {
  return (
    <label
      className="theme-card"
      onContextMenu={
        onMenu === undefined
          ? undefined
          : (e) => {
              e.preventDefault();
              // The menu key gives no pointer position, so the card's own corner is used.
              const box = e.currentTarget.getBoundingClientRect();
              if (e.clientX === 0 && e.clientY === 0) onMenu(box.left, box.bottom);
              else onMenu(e.clientX, e.clientY);
            }
      }
      onKeyDown={(e) => {
        if (e.key === "Delete" && onDelete !== undefined) onDelete();
      }}
    >
      <input type="radio" name="theme" value={value} checked={chosen === value} onChange={() => { onChoose(value); }} />
      <span className="theme-pictures" aria-hidden="true">
        {pictures.map((theme) => (
          <Picture key={theme.id} theme={theme} />
        ))}
      </span>
      <span className="theme-card-name">{name}</span>
      <span className="theme-card-note">{note}</span>
    </label>
  );
}

interface Props {
  /** SYSTEM_THEME or the id of the chosen theme. */
  readonly chosen: string;
  readonly custom: readonly Theme[];
  readonly onChoose: (value: string) => void;
}

interface CustomProps extends Props {
  readonly onMenu: (id: string, x: number, y: number) => void;
  readonly onDelete: (id: string) => void;
}

/** System and the built-in themes. Arrow keys move between all theme cards, the custom ones too. */
export function ThemePicker({ chosen, onChoose }: Pick<Props, "chosen" | "onChoose">) {
  return (
    <fieldset className="theme-picker" aria-describedby="theme-note">
      <legend>Theme</legend>
      <div className="theme-grid">
        <Card value={SYSTEM_THEME} name="System" note="Follows Windows" pictures={[builtInTheme("light") as Theme, builtInTheme("dark") as Theme]} chosen={chosen} onChoose={onChoose} />
        {BUILT_IN_THEMES.map((t) => (
          <Card key={t.id} value={t.id} name={t.name} note={BASE_NAMES[t.base]} pictures={[t]} chosen={chosen} onChoose={onChoose} />
        ))}
      </div>
    </fieldset>
  );
}

/** The themes made from files, apart from the built-in ones. */
export function CustomThemeCards({ chosen, custom, onChoose, onMenu, onDelete }: CustomProps) {
  if (custom.length === 0) return null;
  return (
    <fieldset className="theme-picker">
      <legend className="visually-hidden">Custom theme</legend>
      <div className="theme-grid">
        {custom.map((t) => (
          <Card key={t.id} value={t.id} name={t.name} note={BASE_NAMES[t.base]} pictures={[t]} chosen={chosen} onChoose={onChoose} onMenu={(x, y) => { onMenu(t.id, x, y); }} onDelete={() => { onDelete(t.id); }} />
        ))}
      </div>
    </fieldset>
  );
}
