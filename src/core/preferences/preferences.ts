/**
 * General preferences: the theme, how the editor looks (font, size, word wrap, line numbers,
 * indent guides), the indent used by Format, and which environment a new tab starts on. Pure rules; the shell keeps them in
 * preferences.json and the window shows them under Settings > General.
 */

/** The id of a built-in theme or of a custom theme file. An id that no longer exists shows the Light theme. */
export type ThemeChoice = string;

import { DEFAULT_FORMAT_STYLE } from "../sql/format";
import type { FormatStyle } from "../sql/format";
import { DEFAULT_THEME_ID, THEME_ID } from "../themes/theme";

export type EditorFont = "consolas" | "cascadia" | "courier";
/** The fonts offered for the editor, with the CSS list each stands for. */
export const EDITOR_FONTS: readonly { readonly id: EditorFont; readonly label: string; readonly css: string }[] = [
  { id: "consolas", label: "Consolas", css: "Consolas, 'Courier New', Monaco, monospace" },
  { id: "cascadia", label: "Cascadia Mono", css: "'Cascadia Mono', Consolas, monospace" },
  { id: "courier", label: "Courier New", css: "'Courier New', monospace" },
];

/** The sizes offered for the interface, in percent. */
export const INTERFACE_SIZES = [100, 110, 125, 150, 175, 200] as const;
export type InterfaceSize = (typeof INTERFACE_SIZES)[number];

/** What the Tab key types in the editor. `spaces` null: a tab character, drawn as wide as `width`. */
export const TAB_KEYS = [
  { id: "tab", label: "Tab character", spaces: null, width: 4 },
  { id: "spaces2", label: "2 spaces", spaces: 2, width: 2 },
  { id: "spaces3", label: "3 spaces", spaces: 3, width: 3 },
  { id: "spaces4", label: "4 spaces", spaces: 4, width: 4 },
] as const;
export type TabKey = (typeof TAB_KEYS)[number]["id"];

export interface Preferences {
  readonly theme: ThemeChoice;
  /** Use the Light or Dark theme to match the system setting. The chosen theme is kept but not used while this is on. */
  readonly followSystemTheme: boolean;
  /** Size of the full window content, in percent. */
  readonly interfaceSize: InterfaceSize;
  /** Editor text size in pixels. */
  readonly editorFontSize: number;
  readonly editorFont: EditorFont;
  readonly tabKey: TabKey;
  readonly wordWrap: boolean;
  readonly lineNumbers: boolean;
  readonly indentGuides: boolean;
  /** Spaces per indent level used by Format. */
  readonly formatIndent: 2 | 4;
  /** The rest of how Format lays a query out. */
  readonly format: FormatStyle;
  /** Whether the icon toolbar is shown above the editor. */
  readonly showToolbar: boolean;
  /** Whether spaces and tabs are drawn in the editor. */
  readonly showWhitespace: boolean;
  /** The environment a new tab starts on, or null to copy the environment of the current tab. */
  readonly newTabEnvironmentId: string | null;
  /** Rows a query may return before it is cut. Applies to every environment. */
  readonly rowLimit: number;
  /** Seconds a query may run before it is stopped. Applies to every environment. */
  readonly timeoutSeconds: number;
  /** Start with the side panel hidden. */
  readonly startPanelHidden: boolean;
  /** Width of the side panel in pixels, set by dragging its edge. */
  readonly panelWidth: number;
  /** Height of the results area in pixels, set by dragging its top edge. */
  readonly resultsHeight: number;
  /** Whether the local diagnostic log is written. It never leaves the computer. */
  readonly diagnosticsEnabled: boolean;
}

export const FONT_SIZE_RANGE = { min: 10, max: 24 } as const;
export const ROW_LIMIT_RANGE = { min: 1, max: 1_000_000 } as const;
export const TIMEOUT_SECONDS_RANGE = { min: 1, max: 3600 } as const;
export const PANEL_WIDTH_RANGE = { min: 180, max: 600 } as const;
export const RESULTS_HEIGHT_RANGE = { min: 80, max: 2000 } as const;
export const FORMAT_INDENTS: readonly (2 | 4)[] = [2, 4];
const ENVIRONMENT_ID = /^[A-Za-z0-9_-]{1,64}$/;

export const DEFAULT_PREFERENCES: Preferences = {
  theme: DEFAULT_THEME_ID,
  followSystemTheme: false,
  interfaceSize: 100,
  editorFontSize: 13,
  editorFont: "consolas",
  tabKey: "spaces2",
  wordWrap: false,
  lineNumbers: true,
  indentGuides: true,
  formatIndent: 2,
  format: DEFAULT_FORMAT_STYLE,
  showToolbar: true,
  showWhitespace: false,
  newTabEnvironmentId: null,
  rowLimit: 50,
  timeoutSeconds: 60,
  startPanelHidden: false,
  panelWidth: 260,
  resultsHeight: 280,
  diagnosticsEnabled: true,
};

/** The keys a preferences object must have, sorted. */
const PREFERENCE_KEYS = Object.keys(DEFAULT_PREFERENCES).sort().join(",");

function wholeNumberIn(v: unknown, range: { readonly min: number; readonly max: number }): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= range.min && v <= range.max;
}

export type Checked<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string };

/** Check a value that claims to be preferences. Exact keys only; anything else is refused. */
export function validatePreferences(raw: unknown): Checked<Preferences> {
  const bad = (message: string): Checked<Preferences> => ({ ok: false, message });
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return bad("The preferences are not valid.");
  const o = raw as Record<string, unknown>;
  if (Object.keys(o).sort().join(",") !== PREFERENCE_KEYS) return bad("The preferences are not valid.");
  const theme = o["theme"];
  if (typeof theme !== "string" || !THEME_ID.test(theme)) return bad("The theme is not valid.");
  const followSystemTheme = o["followSystemTheme"];
  if (typeof followSystemTheme !== "boolean") return bad("Follow system theme must be on or off.");
  const interfaceSize = INTERFACE_SIZES.find((s) => s === o["interfaceSize"]);
  if (interfaceSize === undefined) return bad("Choose one of the listed interface sizes.");
  const size = o["editorFontSize"];
  if (typeof size !== "number" || !Number.isInteger(size) || size < FONT_SIZE_RANGE.min || size > FONT_SIZE_RANGE.max) {
    return bad(`The editor text size must be a whole number from ${String(FONT_SIZE_RANGE.min)} to ${String(FONT_SIZE_RANGE.max)}.`);
  }
  const font = EDITOR_FONTS.find((f) => f.id === o["editorFont"]);
  if (font === undefined) return bad("Choose one of the listed editor fonts.");
  const tabKey = TAB_KEYS.find((t) => t.id === o["tabKey"]);
  if (tabKey === undefined) return bad("Choose one of the listed actions for the Tab key.");
  const wordWrap = o["wordWrap"];
  const lineNumbers = o["lineNumbers"];
  const indentGuides = o["indentGuides"];
  if (typeof wordWrap !== "boolean" || typeof lineNumbers !== "boolean" || typeof indentGuides !== "boolean") return bad("The editor options must be on or off.");
  const indent = o["formatIndent"];
  if (indent !== 2 && indent !== 4) return bad("The format indent must be 2 or 4 spaces.");
  const style = validateFormatStyle(o["format"]);
  if (style === null) return bad("The format options are not valid.");
  const showToolbar = o["showToolbar"];
  const showWhitespace = o["showWhitespace"];
  if (typeof showToolbar !== "boolean" || typeof showWhitespace !== "boolean") return bad("The toolbar and whitespace options must be on or off.");
  const env = o["newTabEnvironmentId"];
  if (env !== null && (typeof env !== "string" || !ENVIRONMENT_ID.test(env))) return bad("The environment for new tabs is not valid.");
  const rowLimit = o["rowLimit"];
  if (!wholeNumberIn(rowLimit, ROW_LIMIT_RANGE)) return bad(`The row limit must be a whole number from ${String(ROW_LIMIT_RANGE.min)} to ${ROW_LIMIT_RANGE.max.toLocaleString("en-US")}.`);
  const timeoutSeconds = o["timeoutSeconds"];
  if (!wholeNumberIn(timeoutSeconds, TIMEOUT_SECONDS_RANGE)) return bad(`The timeout must be a whole number of seconds from ${String(TIMEOUT_SECONDS_RANGE.min)} to ${String(TIMEOUT_SECONDS_RANGE.max)}.`);
  const panelWidth = o["panelWidth"];
  const resultsHeight = o["resultsHeight"];
  if (!wholeNumberIn(panelWidth, PANEL_WIDTH_RANGE) || !wholeNumberIn(resultsHeight, RESULTS_HEIGHT_RANGE)) return bad("The panel sizes are not valid.");
  const startPanelHidden = o["startPanelHidden"];
  const diagnosticsEnabled = o["diagnosticsEnabled"];
  if (typeof startPanelHidden !== "boolean" || typeof diagnosticsEnabled !== "boolean") return bad("The startup and diagnostics options must be on or off.");
  return {
    ok: true,
    value: { theme, followSystemTheme, interfaceSize, editorFontSize: size, editorFont: font.id, tabKey: tabKey.id, wordWrap, lineNumbers, indentGuides, formatIndent: indent, format: style, showToolbar, showWhitespace, newTabEnvironmentId: env, rowLimit, timeoutSeconds, startPanelHidden, panelWidth, resultsHeight, diagnosticsEnabled },
  };
}

/** Keep each setting of a file that is correct, and use the default for the others. `ignored` names the settings that were not correct. */
export function repairPreferences(raw: Readonly<Record<string, unknown>>): { readonly preferences: Preferences; readonly ignored: readonly string[] } {
  let preferences = DEFAULT_PREFERENCES;
  const ignored: string[] = [];
  for (const key of Object.keys(DEFAULT_PREFERENCES)) {
    // A file of an older version lacks the newer settings.
    if (!Object.hasOwn(raw, key)) continue;
    const checked = validatePreferences({ ...preferences, [key]: raw[key] });
    if (checked.ok) preferences = checked.value;
    else ignored.push(key);
  }
  return { preferences, ignored };
}

/** The choices offered for each Format option, so the window and the checks agree. */
export const FORMAT_CHOICES = {
  keywordCase: ["preserve", "upper", "lower"],
  commaPosition: ["end", "start"],
  logicalOperator: ["before", "after"],
  indentStyle: ["standard", "tabularLeft", "tabularRight"],
  expressionWidth: [50, 80, 120],
} as const;

/** Check a value that claims to be Format options. Exact keys only; null when anything is off. */
export function validateFormatStyle(raw: unknown): FormatStyle | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (Object.keys(o).sort().join(",") !== "commaPosition,denseOperators,expressionWidth,indentStyle,keywordCase,logicalOperator,useTabs") return null;
  const keywordCase = FORMAT_CHOICES.keywordCase.find((v) => v === o["keywordCase"]);
  const commaPosition = FORMAT_CHOICES.commaPosition.find((v) => v === o["commaPosition"]);
  const logicalOperator = FORMAT_CHOICES.logicalOperator.find((v) => v === o["logicalOperator"]);
  const indentStyle = FORMAT_CHOICES.indentStyle.find((v) => v === o["indentStyle"]);
  const expressionWidth = FORMAT_CHOICES.expressionWidth.find((v) => v === o["expressionWidth"]);
  const dense = o["denseOperators"];
  const tabs = o["useTabs"];
  if (keywordCase === undefined || commaPosition === undefined || logicalOperator === undefined || indentStyle === undefined || expressionWidth === undefined) return null;
  if (typeof dense !== "boolean" || typeof tabs !== "boolean") return null;
  return { keywordCase, commaPosition, logicalOperator, indentStyle, denseOperators: dense, useTabs: tabs, expressionWidth };
}
