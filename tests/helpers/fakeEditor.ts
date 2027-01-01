/** The few parts of a Monaco editor that Find, Replace and Mark use, on plain text. Monaco itself needs a page. */

import type * as monaco from "monaco-editor/editor/editor.api";

interface Position { readonly lineNumber: number; readonly column: number }
interface Edit { readonly range: monaco.IRange; readonly text: string }
type Offsets = readonly [start: number, end: number];

export class FakeModel {
  private readonly decorations = new Map<string, Offsets>();
  private nextId = 1;
  constructor(public text: string) {}

  getValueLength(): number { return this.text.length; }
  getOffsetAt({ lineNumber, column }: Position): number {
    return this.text.split("\n").slice(0, lineNumber - 1).reduce((sum, line) => sum + line.length + 1, 0) + column - 1;
  }
  getPositionAt(offset: number): Position {
    const before = this.text.slice(0, offset).split("\n");
    return { lineNumber: before.length, column: (before.at(-1) ?? "").length + 1 };
  }
  offsets(r: monaco.IRange): Offsets {
    return [this.getOffsetAt({ lineNumber: r.startLineNumber, column: r.startColumn }), this.getOffsetAt({ lineNumber: r.endLineNumber, column: r.endColumn })];
  }
  rangeAt([start, end]: Offsets) {
    const [from, to] = [this.getPositionAt(start), this.getPositionAt(end)];
    return { startLineNumber: from.lineNumber, startColumn: from.column, endLineNumber: to.lineNumber, endColumn: to.column, isEmpty: () => start === end, getStartPosition: () => from, getEndPosition: () => to };
  }
  getValueInRange(range: monaco.IRange): string { return this.text.slice(...this.offsets(range)); }
  findMatches(wanted: string, _scope: boolean, _regex: boolean, matchCase: boolean, separators: string | null) {
    const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const source = separators === null ? escape(wanted) : `\\b${escape(wanted)}\\b`;
    return [...this.text.matchAll(new RegExp(source, matchCase ? "g" : "gi"))].map((m) => ({ range: this.rangeAt([m.index, m.index + m[0].length]) }));
  }
  deltaDecorations(old: readonly string[], fresh: readonly { readonly range: monaco.IRange }[]): string[] {
    for (const id of old) this.decorations.delete(id);
    return fresh.map(({ range }) => {
      const id = String(this.nextId++);
      this.decorations.set(id, this.offsets(range));
      return id;
    });
  }
  getDecorationRange(id: string) {
    const at = this.decorations.get(id);
    return at === undefined ? null : this.rangeAt(at);
  }
  /** Changes at places of the text as it is now. Marks after a change move with the text. */
  apply(edits: readonly Edit[]): void {
    const places = edits.map((e) => ({ at: this.offsets(e.range), text: e.text })).sort((a, b) => b.at[0] - a.at[0]);
    for (const { at: [start, end], text } of places) {
      this.text = this.text.slice(0, start) + text + this.text.slice(end);
      const shift = text.length - (end - start);
      for (const [id, [s, e]] of this.decorations) if (s >= end) this.decorations.set(id, [s + shift, e + shift]);
    }
  }
}

export class FakeEditor {
  selected: Offsets = [0, 0];
  /** One entry for each undo step. */
  readonly undoSteps: string[] = [];
  /** What is highlighted now, and with which style. */
  highlights: readonly { readonly range: monaco.IRange; readonly options: { readonly inlineClassName?: string | null } }[] = [];
  private readonly listeners = new Set<() => void>();
  constructor(public model: FakeModel | null) {}

  getModel(): FakeModel | null { return this.model; }
  getSelection() { return this.model?.rangeAt(this.selected) ?? null; }
  setSelection(range: monaco.IRange): void { if (this.model !== null) this.selected = this.model.offsets(range); }
  setPosition(position: Position): void {
    const at = this.model?.getOffsetAt(position) ?? 0;
    this.selected = [at, at];
  }
  revealRangeInCenterIfOutsideViewport(): void { /* There is nothing to scroll. */ }
  pushUndoStop(): void { if (this.model !== null && this.undoSteps.at(-1) !== this.model.text) this.undoSteps.push(this.model.text); }
  executeEdits(_source: string, edits: readonly Edit[]): void { this.model?.apply(edits); }
  createDecorationsCollection() {
    return { set: (all: FakeEditor["highlights"]) => { this.highlights = all; }, clear: () => { this.highlights = []; } };
  }
  private listen = (listener: () => void) => {
    this.listeners.add(listener);
    return { dispose: () => { this.listeners.delete(listener); } };
  };
  readonly onDidChangeModelContent = this.listen;
  readonly onDidChangeCursorSelection = this.listen;
  readonly onDidChangeModel = this.listen;
  /** Tell the listeners that something changed. */
  changed(): void { for (const listener of this.listeners) listener(); }
}

export const asEditor = (editor: FakeEditor): monaco.editor.IStandaloneCodeEditor => editor as unknown as monaco.editor.IStandaloneCodeEditor;
export const asModel = (model: FakeModel): monaco.editor.ITextModel => model as unknown as monaco.editor.ITextModel;
