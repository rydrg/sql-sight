import * as monaco from "monaco-editor/editor/editor.api";
import "../editorFeatures";
import { useEffect, useRef } from "react";
import type { Suggestion } from "../logic/suggest";
import { EDITOR_ACTION_IDS, TAB_COMMAND_IDS } from "../logic/editorActions";
import type { EditorAction } from "../logic/editorActions";
import { createEditorSearch, MarkStore } from "../editorSearch";
import type { EditorSearch } from "../editorSearch";
import { publishEditorStats } from "../logic/editorStats";
import type { MonacoThemeName } from "../../core/themes/theme";
import { EDITOR_FONTS, TAB_KEYS } from "../../core/preferences/preferences";
import type { Preferences } from "../../core/preferences/preferences";

declare global {
  interface Window {
    /** Where Monaco finds its background worker. It is served from the app itself; nothing is fetched. */
    MonacoEnvironment?: { getWorker: () => Worker };
  }
}

/** High contrast with the SQL keywords in bright cyan. */
const HIGH_CONTRAST = "sqlsight-hc";
monaco.editor.defineTheme(HIGH_CONTRAST, {
  base: "hc-black",
  inherit: true,
  rules: [
    { token: "keyword.sql", foreground: "1AEBFF" },
    { token: "keyword", foreground: "1AEBFF" },
    { token: "operator.sql", foreground: "1AEBFF" },
  ],
  colors: { "editor.background": "#000000", "editor.selectionBackground": "#1AEBFF55", "editor.lineHighlightBorder": "#1AEBFF" },
});

window.MonacoEnvironment = { getWorker: () => new Worker("./editor.worker.js") };

/** The marks of all tabs. They stay while the app runs. */
const marks = new MarkStore({
  inlineClassName: "search-mark",
  stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
  overviewRuler: { color: "#d9730d", position: monaco.editor.OverviewRulerLane.Center },
});

interface Props {
  /** Every open tab. A tab's text is read once, when its editor model is first made; after that the model owns it. */
  readonly docs: readonly { readonly id: string; readonly text: string; readonly revision: number; readonly view: { readonly line: number; readonly column: number; readonly scrollTop: number } | null }[];
  readonly activeId: string;
  readonly theme: MonacoThemeName;
  /** How the editor looks: font, text size, word wrap, line numbers and indent guides. */
  readonly look: Pick<Preferences, "editorFont" | "editorFontSize" | "tabKey" | "wordWrap" | "lineNumbers" | "indentGuides" | "showWhitespace">;
  readonly onEdit: (id: string, text: string) => void;
  /** Where the cursor and scroll are in the shown tab (reported a moment after they stop moving). */
  readonly onView: (id: string, view: { readonly line: number; readonly column: number; readonly scrollTop: number }) => void;
  /** F5 or Ctrl+Enter. */
  readonly onRun: () => void;
  /** Ctrl+M. */
  readonly onMark: () => void;
  readonly onFormat: () => void;
  /** The text on the clipboard, read by the shell (the page itself may not read it). */
  readonly readClipboard: () => Promise<string>;
  /** Names to offer at a position, from the tenant's table and column names. */
  readonly suggest: (text: string, offset: number) => Promise<readonly Suggestion[]>;
  /** Filled in with a way to put text at the cursor. */
  readonly apiRef: { current: EditorApi | null };
}

export interface EditorApi {
  insertText(text: string): void;
  /** Find, Replace and Mark. */
  readonly search: EditorSearch;
  /** An Edit menu action on the editor. */
  run(action: EditorAction): void;
  /** Put the keyboard focus back in the editor. */
  focus(): void;
  /** Focus the editor and type a Tab (an indent) there. */
  typeTab(): void;
  /** The selection (or the cursor, when start equals end) as character offsets into the tab's text, or null with no tab shown. */
  selection(): { readonly start: number; readonly end: number } | null;
  /** Replace the text between two offsets. One undo step. */
  replaceRange(start: number, end: number, text: string): void;
}

/** What Tab types, for one text. Monaco keeps this with each text and not with the editor. */
function tabOptions(look: Props["look"]): monaco.editor.ITextModelUpdateOptions {
  const key = TAB_KEYS.find((t) => t.id === look.tabKey) ?? TAB_KEYS[1];
  return { tabSize: key.width, indentSize: key.width, insertSpaces: key.spaces !== null };
}

/** Monaco's option values for the saved look. */
function lookOptions(look: Props["look"]): monaco.editor.IEditorOptions {
  return {
    fontSize: look.editorFontSize,
    fontFamily: EDITOR_FONTS.find((f) => f.id === look.editorFont)?.css ?? "Consolas, monospace",
    wordWrap: look.wordWrap ? "on" : "off",
    lineNumbers: look.lineNumbers ? "on" : "off",
    guides: { indentation: look.indentGuides },
    renderWhitespace: look.showWhitespace ? "all" : "none",
  };
}

/**
 * One Monaco editor for all tabs. Each tab keeps its own text model, so undo
 * history, cursor and scroll position survive switching tabs.
 */
export function EditorPane({ docs, activeId, theme, look, onEdit, onView, onRun, onMark, onFormat, readClipboard, suggest, apiRef }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const lookRef = useRef(look);
  lookRef.current = look;
  const models = useRef(new Map<string, monaco.editor.ITextModel>());
  const viewStates = useRef(new Map<string, monaco.editor.ICodeEditorViewState | null>());
  const shownId = useRef<string | null>(null);
  // The revision of each tab's text that its model holds, and whether we are the ones changing the model (a reload).
  const appliedRevision = useRef(new Map<string, number>());
  const replacing = useRef(false);
  const docsRef = useRef(docs);
  docsRef.current = docs;
  const onEditRef = useRef(onEdit);
  onEditRef.current = onEdit;
  const onRunRef = useRef(onRun);
  onRunRef.current = onRun;
  const onPasteRef = useRef(readClipboard);
  onPasteRef.current = readClipboard;
  const onViewRef = useRef(onView);
  onViewRef.current = onView;
  const onMarkRef = useRef(onMark);
  onMarkRef.current = onMark;
  const onFormatRef = useRef(onFormat);
  onFormatRef.current = onFormat;
  const suggestRef = useRef(suggest);
  suggestRef.current = suggest;

  // Create the editor once.
  useEffect(() => {
    if (host.current === null) return;
    const editor = monaco.editor.create(host.current, {
      model: null,
      automaticLayout: true,
      // At the end of the text, the wheel moves the page around the editor. With little space, that page scrolls.
      scrollbar: { alwaysConsumeMouseWheel: false },
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      ...lookOptions(look),
      // The setting decides what Tab types, and not the text of the file.
      detectIndentation: false,
      // Tab always types in the editor; it never moves focus to the next control.
      tabFocusMode: false,
      // Tab types here, so a person who uses only the keyboard must hear how to leave.
      ariaLabel: "SQL editor. Press F6 to go to the next area.",
    });
    // Ctrl+M is for Mark. In Monaco it switches Tab into "move focus" mode, but Tab must type, even if that mode is somehow on.
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyM, () => {
      onMarkRef.current();
    });
    editor.addCommand(monaco.KeyCode.Tab, () => {
      editor.trigger("keyboard", TAB_COMMAND_IDS.indent, null);
    }, "editorTextFocus && editorTabMovesFocus");
    editor.addCommand(monaco.KeyMod.Shift | monaco.KeyCode.Tab, () => {
      editor.trigger("keyboard", TAB_COMMAND_IDS.outdent, null);
    }, "editorTextFocus && editorTabMovesFocus");
    for (const key of [monaco.KeyCode.F5, monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter]) {
      editor.addCommand(key, () => {
        onRunRef.current();
      });
    }
    editor.addCommand(monaco.KeyMod.Shift | monaco.KeyMod.Alt | monaco.KeyCode.KeyF, () => {
      onFormatRef.current();
    });
    editorRef.current = editor;
    apiRef.current = {
      search: createEditorSearch(editor, marks, editor.getOption(monaco.editor.EditorOption.wordSeparators)),
      run: (action) => {
        editor.focus();
        if (action === "cut" || action === "copy") {
          const model = editor.getModel();
          const selection = editor.getSelection();
          if (model === null || selection === null) return;
          // Like most editors, with nothing selected the whole current line is used.
          const range = selection.isEmpty() ? new monaco.Range(selection.startLineNumber, 1, selection.startLineNumber + 1, 1) : selection;
          const text = model.getValueInRange(range);
          void navigator.clipboard.writeText(text).then(
            () => {
              if (action === "cut") editor.executeEdits("sqlsight-cut", [{ range: model.validateRange(range), text: "" }]);
            },
            () => undefined,
          );
          return;
        }
        if (action === "paste") {
          // Reads the clipboard text and puts it where the selection is.
          void onPasteRef.current().then((text) => {
            const selection = editor.getSelection();
            if (selection !== null && text !== "") editor.executeEdits("sqlsight-paste", [{ range: selection, text, forceMoveMarkers: true }]);
          });
          return;
        }
        editor.trigger("menu", EDITOR_ACTION_IDS[action], null);
      },
      selection: () => {
        const model = editor.getModel();
        const range = editor.getSelection();
        if (model === null || range === null) return null;
        return { start: model.getOffsetAt(range.getStartPosition()), end: model.getOffsetAt(range.getEndPosition()) };
      },
      replaceRange: (start, end, text) => {
        const model = editor.getModel();
        if (model === null) return;
        const from = model.getPositionAt(start);
        const to = model.getPositionAt(end);
        editor.executeEdits("sqlsight-replace", [{ range: new monaco.Range(from.lineNumber, from.column, to.lineNumber, to.column), text, forceMoveMarkers: true }]);
        editor.focus();
      },
      focus: () => {
        editor.focus();
      },
      typeTab: () => {
        editor.focus();
        editor.trigger("keyboard", TAB_COMMAND_IDS.indent, null);
      },
      insertText: (text) => {
        const selection = editor.getSelection();
        if (selection === null) return;
        editor.executeEdits("sqlsight-insert", [{ range: selection, text, forceMoveMarkers: true }]);
        editor.focus();
      },
    };
    // Table and column names from the tenant. The word being typed is replaced by the chosen name.
    const completions = monaco.languages.registerCompletionItemProvider("sql", {
      triggerCharacters: ["."],
      provideCompletionItems: async (model, position) => {
        const word = model.getWordUntilPosition(position);
        const range = { startLineNumber: position.lineNumber, endLineNumber: position.lineNumber, startColumn: word.startColumn, endColumn: word.endColumn };
        const found = await suggestRef.current(model.getValue(), model.getOffsetAt(position));
        return {
          suggestions: found.map((s, i) => ({
            label: s.label,
            kind: s.kind === "table" ? monaco.languages.CompletionItemKind.Class : monaco.languages.CompletionItemKind.Field,
            insertText: s.label,
            range,
            // Keep our ranking instead of Monaco's alphabetical order.
            sortText: String(i).padStart(5, "0"),
          })),
        };
      },
    });
    // Report the cursor and scroll once they have stopped moving, so the session can bring them back.
    let viewTimer: number | undefined;
    const reportView = (): void => {
      window.clearTimeout(viewTimer);
      viewTimer = window.setTimeout(() => {
        const id = shownId.current;
        const at = editor.getPosition();
        if (id === null || at === null) return;
        onViewRef.current(id, { line: at.lineNumber, column: at.column, scrollTop: Math.max(0, Math.round(editor.getScrollTop())) });
      }, 500);
    };
    const cursorWatch = editor.onDidChangeCursorPosition(reportView);
    // The counters in the status bar: length, lines, cursor and selection. Numbers only.
    const publishStats = (): void => {
      const model = editor.getModel();
      const selection = editor.getSelection();
      const at = editor.getPosition();
      if (model === null || selection === null || at === null) {
        publishEditorStats(null);
        return;
      }
      publishEditorStats({
        length: model.getValueLength(),
        lines: model.getLineCount(),
        line: at.lineNumber,
        column: at.column,
        selectedChars: selection.isEmpty() ? 0 : model.getValueLengthInRange(selection),
        selectedLines: selection.isEmpty() ? 0 : selection.endLineNumber - selection.startLineNumber + 1,
      });
    };
    const statsWatches = [editor.onDidChangeCursorSelection(publishStats), editor.onDidChangeModelContent(publishStats), editor.onDidChangeModel(publishStats)];
    const scrollWatch = editor.onDidScrollChange((e) => {
      if (e.scrollTopChanged) reportView();
    });
    const modelsMap = models.current;
    return () => {
      window.clearTimeout(viewTimer);
      cursorWatch.dispose();
      for (const watch of statsWatches) watch.dispose();
      publishEditorStats(null);
      scrollWatch.dispose();
      completions.dispose();
      apiRef.current = null;
      for (const [id, model] of modelsMap) {
        marks.keep(id, model);
        model.dispose();
      }
      modelsMap.clear();
      viewStates.current.clear();
      shownId.current = null;
      editor.dispose();
      editorRef.current = null;
    };
  }, []);

  // Show the active tab's model, keeping the previous tab's cursor and scroll.
  useEffect(() => {
    const editor = editorRef.current;
    const doc = docsRef.current.find((d) => d.id === activeId);
    if (editor === null || doc === undefined) return;
    if (shownId.current !== null && shownId.current !== activeId) viewStates.current.set(shownId.current, editor.saveViewState());
    let model = models.current.get(activeId);
    if (model === undefined) {
      const created = monaco.editor.createModel(doc.text, "sql", monaco.Uri.parse(`sqlsight-doc:///${doc.id}`));
      created.updateOptions(tabOptions(lookRef.current));
      created.onDidChangeContent(() => {
        if (!replacing.current) onEditRef.current(doc.id, created.getValue());
      });
      marks.putBack(activeId, created);
      models.current.set(activeId, created);
      appliedRevision.current.set(activeId, doc.revision);
      model = created;
    }
    editor.setModel(model);
    const saved = viewStates.current.get(activeId);
    if (saved !== undefined && saved !== null) editor.restoreViewState(saved);
    else if (doc.view !== null) {
      // First time this tab is shown in this run: go back to where the last session left it.
      editor.setPosition({ lineNumber: doc.view.line, column: doc.view.column });
      editor.setScrollTop(doc.view.scrollTop);
    }
    shownId.current = activeId;
    editor.focus();
  }, [activeId]);

  // Release the models of closed tabs, and load text that was replaced from outside the editor (a reload from disk).
  useEffect(() => {
    const open = new Set(docs.map((d) => d.id));
    for (const [id, model] of models.current) {
      if (open.has(id)) continue;
      model.dispose();
      models.current.delete(id);
      viewStates.current.delete(id);
      appliedRevision.current.delete(id);
    }
    for (const doc of docs) {
      const model = models.current.get(doc.id);
      if (model === undefined || appliedRevision.current.get(doc.id) === doc.revision) continue;
      replacing.current = true;
      try {
        // One undoable step, so Ctrl+Z brings back the text from before a reload or Format.
        model.pushStackElement();
        model.pushEditOperations([], [{ range: model.getFullModelRange(), text: doc.text }], () => null);
        model.pushStackElement();
      } finally {
        replacing.current = false;
      }
      appliedRevision.current.set(doc.id, doc.revision);
    }
  }, [docs]);

  useEffect(() => {
    editorRef.current?.updateOptions(lookOptions(look));
    for (const model of models.current.values()) model.updateOptions(tabOptions(look));
  }, [look]);

  useEffect(() => {
    monaco.editor.setTheme(theme === "hc-black" ? HIGH_CONTRAST : theme);
  }, [theme]);

  return <div className="editor-host" ref={host} />;
}
