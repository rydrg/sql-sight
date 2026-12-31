import type * as monaco from "monaco-editor/editor/editor.api";
import { selectedMatch, stepTo } from "./logic/search";
import type { SearchOptions, Span, Step } from "./logic/search";

/** Find, Replace and Mark on the tab that the editor shows. */
export interface EditorSearch {
  selectedText(): string;
  /** Show every match of this text, or stop that with an empty text. */
  highlight(text: string, options: SearchOptions): void;
  /** How many matches there are, and which one is selected. */
  position(): { readonly at: number | null; readonly total: number };
  /** Select the next or the previous match. */
  step(text: string, options: SearchOptions, backwards: boolean): Step;
  /** Replace the match that is selected, and select the next one. False: no match was selected, so nothing is replaced. */
  replace(text: string, replacement: string, options: SearchOptions): { readonly replaced: boolean; readonly step: Step };
  /** Replace all matches in one undo step. */
  replaceAll(text: string, replacement: string, options: SearchOptions): number;
  /** Mark all matches. The marks stay until they are cleared, and each tab has its own. */
  mark(text: string, options: SearchOptions): number;
  clearMarks(): void;
  /** Call this when the text, the selection or the tab changes. Returns a way to stop. */
  onChange(listener: () => void): () => void;
}

/** Keeps the marks of each tab. The editor is made again after a visit to Settings, and then puts them back. */
export class MarkStore {
  private readonly kept = new Map<string, readonly Span[]>();
  private readonly ids = new WeakMap<monaco.editor.ITextModel, string[]>();

  constructor(private readonly style: monaco.editor.IModelDecorationOptions) {}

  spans(model: monaco.editor.ITextModel): readonly Span[] {
    return (this.ids.get(model) ?? []).flatMap((id) => {
      const range = model.getDecorationRange(id);
      return range === null || range.isEmpty() ? [] : [{ start: model.getOffsetAt(range.getStartPosition()), end: model.getOffsetAt(range.getEndPosition()) }];
    });
  }
  add(model: monaco.editor.ITextModel, matches: readonly Span[]): void {
    const marked = new Set(this.spans(model).map((s) => `${String(s.start)}-${String(s.end)}`));
    const fresh = matches.filter((s) => !marked.has(`${String(s.start)}-${String(s.end)}`));
    this.ids.set(model, [...(this.ids.get(model) ?? []), ...model.deltaDecorations([], fresh.map((s) => ({ range: rangeOf(model, s), options: this.style })))]);
  }
  clear(model: monaco.editor.ITextModel): void {
    model.deltaDecorations(this.ids.get(model) ?? [], []);
    this.ids.delete(model);
  }
  keep(tabId: string, model: monaco.editor.ITextModel): void {
    this.kept.set(tabId, this.spans(model));
  }
  putBack(tabId: string, model: monaco.editor.ITextModel): void {
    this.add(model, (this.kept.get(tabId) ?? []).filter((s) => s.end <= model.getValueLength()));
    this.kept.delete(tabId);
  }
}

function rangeOf(model: monaco.editor.ITextModel, span: Span): monaco.IRange {
  const from = model.getPositionAt(span.start);
  const to = model.getPositionAt(span.end);
  return { startLineNumber: from.lineNumber, startColumn: from.column, endLineNumber: to.lineNumber, endColumn: to.column };
}

/** Monaco stops at 999 matches when it gets no limit. */
const NO_LIMIT = 10_000_000;
/** More highlights than this make typing slow. Count, Replace All and Mark All always use every match. */
const MAX_HIGHLIGHTS = 5000;
const CHANGE_DELAY_MS = 80;

export function createEditorSearch(editor: monaco.editor.IStandaloneCodeEditor, marks: MarkStore, wordSeparators: string): EditorSearch {
  const highlights = editor.createDecorationsCollection();
  let shown: { readonly text: string; readonly options: SearchOptions } | null = null;
  // The matches of the highlighted text. A step, and each move of the cursor, reads them again.
  let matches: readonly Span[] = [];

  const find = (text: string, options: SearchOptions): readonly Span[] => {
    const model = editor.getModel();
    if (model === null || text === "") return [];
    return model
      .findMatches(text, false, false, options.matchCase, options.wholeWord ? wordSeparators : null, false, NO_LIMIT)
      .map(({ range }) => ({ start: model.getOffsetAt({ lineNumber: range.startLineNumber, column: range.startColumn }), end: model.getOffsetAt({ lineNumber: range.endLineNumber, column: range.endColumn }) }));
  };
  const selection = (): Span => {
    const model = editor.getModel();
    const range = editor.getSelection();
    if (model === null || range === null) return { start: 0, end: 0 };
    return { start: model.getOffsetAt(range.getStartPosition()), end: model.getOffsetAt(range.getEndPosition()) };
  };
  const draw = (): void => {
    const model = editor.getModel();
    if (model === null || shown === null) {
      matches = [];
      highlights.clear();
      return;
    }
    matches = find(shown.text, shown.options);
    const at = selectedMatch(matches, selection());
    highlights.set(matches.slice(0, MAX_HIGHLIGHTS).map((m, i) => ({ range: rangeOf(model, m), options: { inlineClassName: i === at ? "search-match search-match-active" : "search-match" } })));
  };
  const select = (span: Span): void => {
    const model = editor.getModel();
    if (model === null) return;
    const range = rangeOf(model, span);
    editor.setSelection(range);
    editor.revealRangeInCenterIfOutsideViewport(range);
  };
  const step: EditorSearch["step"] = (text, options, backwards) => {
    const found = find(text, options);
    const next = stepTo(found, selection(), backwards, options.wrap);
    const span = next.kind === "found" ? found[next.index] : undefined;
    if (span !== undefined) select(span);
    draw();
    return next;
  };

  return {
    selectedText: () => {
      const range = editor.getSelection();
      return range === null ? "" : (editor.getModel()?.getValueInRange(range) ?? "");
    },
    highlight(text, options) {
      shown = text === "" ? null : { text, options };
      draw();
    },
    position: () => ({ at: selectedMatch(matches, selection()), total: matches.length }),
    step,
    replace(text, replacement, options) {
      const model = editor.getModel();
      const chosen = selection();
      if (model === null || selectedMatch(find(text, options), chosen) === null) return { replaced: false, step: step(text, options, false) };
      editor.pushUndoStop();
      editor.executeEdits("sqlsight-search", [{ range: rangeOf(model, chosen), text: replacement, forceMoveMarkers: true }]);
      editor.pushUndoStop();
      // Go on after the new text, so a replacement that contains the search text is not replaced again.
      editor.setPosition(model.getPositionAt(chosen.start + replacement.length));
      return { replaced: true, step: step(text, options, false) };
    },
    replaceAll(text, replacement, options) {
      const model = editor.getModel();
      const found = find(text, options);
      if (model === null || found.length === 0) return 0;
      editor.pushUndoStop();
      editor.executeEdits("sqlsight-search", found.map((m) => ({ range: rangeOf(model, m), text: replacement, forceMoveMarkers: true })));
      editor.pushUndoStop();
      draw();
      return found.length;
    },
    mark(text, options) {
      const model = editor.getModel();
      const found = find(text, options);
      if (model !== null) marks.add(model, found);
      return found.length;
    },
    clearMarks() {
      const model = editor.getModel();
      if (model !== null) marks.clear(model);
    },
    onChange(listener) {
      let timer: number | undefined;
      const changed = (): void => {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          draw();
          listener();
        }, CHANGE_DELAY_MS);
      };
      const watches = [editor.onDidChangeModelContent(changed), editor.onDidChangeCursorSelection(changed), editor.onDidChangeModel(changed)];
      return () => {
        window.clearTimeout(timer);
        for (const watch of watches) watch.dispose();
      };
    },
  };
}
