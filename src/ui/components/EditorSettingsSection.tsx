import { formatCount } from "../logic/format";
import { useEffect, useState } from "react";
import { DEFAULT_PREFERENCES, EDITOR_FONTS, FONT_SIZE_RANGE, FORMAT_INDENTS, ROW_LIMIT_RANGE, TAB_KEYS, TIMEOUT_SECONDS_RANGE } from "../../core/preferences/preferences";
import type { EditorFont, Preferences, TabKey } from "../../core/preferences/preferences";
import { FORMAT_CHOICES } from "../../core/preferences/preferences";
import type { FormatStyle } from "../../core/sql/format";
import type { PreferencesApi } from "../usePreferences";
import { SettingsFooter } from "./SettingsFooter";
import { useToast } from "./Toasts";

/** Editor font and size, word wrap, line numbers, indent guides, and the indent Format uses. */
export function EditorSettingsSection({ prefs }: { readonly prefs: PreferencesApi }) {
  const toast = useToast();
  const p = prefs.preferences;
  const [font, setFont] = useState<EditorFont>(p.editorFont);
  const [fontSize, setFontSize] = useState(String(p.editorFontSize));
  const [tabKey, setTabKey] = useState<TabKey>(p.tabKey);
  const [indent, setIndent] = useState<2 | 4>(p.formatIndent);
  const [style, setStyle] = useState<FormatStyle>(p.format);
  const [wordWrap, setWordWrap] = useState(p.wordWrap);
  const [lineNumbers, setLineNumbers] = useState(p.lineNumbers);
  const [indentGuides, setIndentGuides] = useState(p.indentGuides);
  const [rowLimit, setRowLimit] = useState(String(p.rowLimit));
  const [timeoutSeconds, setTimeoutSeconds] = useState(String(p.timeoutSeconds));
  const [limitErrors, setLimitErrors] = useState<{ rowLimit?: string; timeoutSeconds?: string }>({});
  const [error, setError] = useState<string | null>(null);

  // Show what was loaded from disk once it arrives.
  useEffect(() => {
    setFont(p.editorFont);
    setFontSize(String(p.editorFontSize));
    setTabKey(p.tabKey);
    setIndent(p.formatIndent);
    setStyle(p.format);
    setWordWrap(p.wordWrap);
    setLineNumbers(p.lineNumbers);
    setIndentGuides(p.indentGuides);
    setRowLimit(String(p.rowLimit));
    setTimeoutSeconds(String(p.timeoutSeconds));
  }, [p]);

  const save = async (): Promise<void> => {
    const text = fontSize.trim();
    const size = /^\d{1,3}$/.test(text) ? Number(text) : Number.NaN;
    if (!Number.isInteger(size) || size < FONT_SIZE_RANGE.min || size > FONT_SIZE_RANGE.max) {
      setError(`Enter a whole number from ${String(FONT_SIZE_RANGE.min)} to ${String(FONT_SIZE_RANGE.max)}.`);
      document.getElementById("editor-font-size")?.focus();
      return;
    }
    const whole = (value: string, range: { readonly min: number; readonly max: number }, label: string): number | string => {
      const t = value.trim();
      const n = /^\d{1,7}$/.test(t) ? Number(t) : Number.NaN;
      return Number.isInteger(n) && n >= range.min && n <= range.max ? n : `${label} must be a whole number from ${formatCount(range.min)} to ${formatCount(range.max)}.`;
    };
    const rows = whole(rowLimit, ROW_LIMIT_RANGE, "The row limit");
    const seconds = whole(timeoutSeconds, TIMEOUT_SECONDS_RANGE, "The timeout");
    if (typeof rows === "string" || typeof seconds === "string") {
      setLimitErrors({ ...(typeof rows === "string" ? { rowLimit: rows } : {}), ...(typeof seconds === "string" ? { timeoutSeconds: seconds } : {}) });
      document.getElementById(typeof rows === "string" ? "editor-row-limit" : "editor-timeout")?.focus();
      return;
    }
    setLimitErrors({});
    setError(null);
    const next: Preferences = { ...prefs.preferences, editorFont: font, editorFontSize: size, tabKey, formatIndent: indent, format: style, wordWrap, lineNumbers, indentGuides, rowLimit: rows, timeoutSeconds: seconds };
    const problem = await prefs.save(next);
    if (problem !== null) toast("error", problem);
    else toast("ok", "Editor settings updated.");
  };

  return (
    <section className="settings-page" aria-labelledby="editor-heading">
      <div className="settings-scroll">
        <h1 id="editor-heading">Editor and Format</h1>
        <p className="muted">How the editor looks, and how Format changes a query.</p>
        <div className="card">
          <h2>Font and Editor</h2>
          <div className="option-grid">
            <label className="field">
              <span>Font:</span>
              <select className="select" value={font} onChange={(e) => { setFont(EDITOR_FONTS.find((f) => f.id === e.target.value)?.id ?? "consolas"); }}>
                {EDITOR_FONTS.map((f) => (
                  <option key={f.id} value={f.id}>{f.label}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Font size (px):</span>
              <input className="input narrow" inputMode="numeric" id="editor-font-size" value={fontSize} aria-invalid={error !== null} aria-describedby={error !== null ? "editor-font-size-error" : undefined} onChange={(e) => { setFontSize(e.target.value); }} />
            </label>
            <label className="field">
              <span>Tab key adds:</span>
              <select className="select" id="editor-tab-key" value={tabKey} onChange={(e) => { setTabKey(TAB_KEYS.find((t) => t.id === e.target.value)?.id ?? DEFAULT_PREFERENCES.tabKey); }}>
                {TAB_KEYS.map((t) => (
                  <option key={t.id} value={t.id}>{t.label}</option>
                ))}
              </select>
            </label>
          </div>
          {error !== null ? <p id="editor-font-size-error" className="field-error">{error}</p> : null}
          <div className="check-grid three">
            <label className="check"><input type="checkbox" checked={wordWrap} onChange={(e) => { setWordWrap(e.target.checked); }} /> Word wrap long lines</label>
            <label className="check"><input type="checkbox" checked={lineNumbers} onChange={(e) => { setLineNumbers(e.target.checked); }} /> Show line numbers</label>
            <label className="check"><input type="checkbox" checked={indentGuides} onChange={(e) => { setIndentGuides(e.target.checked); }} /> Show indent guides</label>
          </div>
        </div>
        <div className="card">
          <h2>Query Limits</h2>
          <div className="option-grid">
            <label className="field">
              <span>Row limit (rows):</span>
              <input className="input narrow" inputMode="numeric" id="editor-row-limit" value={rowLimit} aria-invalid={limitErrors.rowLimit !== undefined} aria-describedby={limitErrors.rowLimit !== undefined ? "editor-row-limit-error" : undefined} onChange={(e) => { setRowLimit(e.target.value); }} />
            </label>
            <label className="field">
              <span>Timeout (seconds):</span>
              <input className="input narrow" inputMode="numeric" id="editor-timeout" value={timeoutSeconds} aria-invalid={limitErrors.timeoutSeconds !== undefined} aria-describedby={limitErrors.timeoutSeconds !== undefined ? "editor-timeout-error" : undefined} onChange={(e) => { setTimeoutSeconds(e.target.value); }} />
            </label>
          </div>
          {limitErrors.rowLimit !== undefined ? <p id="editor-row-limit-error" className="field-error">{limitErrors.rowLimit}</p> : null}
          {limitErrors.timeoutSeconds !== undefined ? <p id="editor-timeout-error" className="field-error">{limitErrors.timeoutSeconds}</p> : null}
        </div>
        <div className="card">
          <h2>Format Rules</h2>
          <div className="option-grid">
          <label className="field">
            <span>Clause indent:</span>
            <select className="select" value={indent} onChange={(e) => { setIndent(FORMAT_INDENTS.find((n) => String(n) === e.target.value) ?? 2); }}>
              {FORMAT_INDENTS.map((n) => (
                <option key={n} value={n}>{String(n)} spaces</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Keyword case:</span>
            <select className="select" value={style.keywordCase} onChange={(e) => { setStyle({ ...style, keywordCase: FORMAT_CHOICES.keywordCase.find((v) => v === e.target.value) ?? "preserve" }); }}>
              <option value="preserve">Keep as typed</option>
              <option value="upper">UPPER CASE</option>
              <option value="lower">lower case</option>
            </select>
          </label>
          <label className="field">
            <span>Comma position:</span>
            <select className="select" value={style.commaPosition} onChange={(e) => { setStyle({ ...style, commaPosition: FORMAT_CHOICES.commaPosition.find((v) => v === e.target.value) ?? "end" }); }}>
              <option value="end">End of line (a, b)</option>
              <option value="start">Start of next line (, b)</option>
            </select>
          </label>
          <label className="field">
            <span>AND / OR position:</span>
            <select className="select" value={style.logicalOperator} onChange={(e) => { setStyle({ ...style, logicalOperator: FORMAT_CHOICES.logicalOperator.find((v) => v === e.target.value) ?? "before" }); }}>
              <option value="before">Start of the line</option>
              <option value="after">End of the line</option>
            </select>
          </label>
          <label className="field">
            <span>Keyword alignment:</span>
            <select className="select" value={style.indentStyle} onChange={(e) => { setStyle({ ...style, indentStyle: FORMAT_CHOICES.indentStyle.find((v) => v === e.target.value) ?? "standard" }); }}>
              <option value="standard">Standard</option>
              <option value="tabularLeft">Aligned in a column (left)</option>
              <option value="tabularRight">Aligned in a column (right)</option>
            </select>
          </label>
          <label className="field">
            <span>Longest line:</span>
            <select className="select" value={style.expressionWidth} onChange={(e) => { setStyle({ ...style, expressionWidth: FORMAT_CHOICES.expressionWidth.find((v) => String(v) === e.target.value) ?? 50 }); }}>
              {FORMAT_CHOICES.expressionWidth.map((n) => (
                <option key={n} value={n}>{String(n)} characters</option>
              ))}
            </select>
          </label>
          </div>
          <div className="check-grid three">
            <label className="check"><input type="checkbox" checked={style.denseOperators} onChange={(e) => { setStyle({ ...style, denseOperators: e.target.checked }); }} /> No spaces around operators (a=b)</label>
            <label className="check"><input type="checkbox" checked={style.useTabs} onChange={(e) => { setStyle({ ...style, useTabs: e.target.checked }); }} /> Indent with tabs</label>
          </div>
        </div>
      </div>
      <SettingsFooter
        onSave={() => void save()}
        onReset={() => {
          setFont(DEFAULT_PREFERENCES.editorFont);
          setFontSize(String(DEFAULT_PREFERENCES.editorFontSize));
          setTabKey(DEFAULT_PREFERENCES.tabKey);
          setIndent(DEFAULT_PREFERENCES.formatIndent);
          setStyle(DEFAULT_PREFERENCES.format);
          setWordWrap(DEFAULT_PREFERENCES.wordWrap);
          setLineNumbers(DEFAULT_PREFERENCES.lineNumbers);
          setIndentGuides(DEFAULT_PREFERENCES.indentGuides);
          setRowLimit(String(DEFAULT_PREFERENCES.rowLimit));
          setTimeoutSeconds(String(DEFAULT_PREFERENCES.timeoutSeconds));
          setLimitErrors({});
          setError(null);
        }}
      />
    </section>
  );
}
