import { describe, expect, it } from "vitest";
import { describeStats, publishEditorStats } from "../../src/ui/logic/editorStats";

const base = { length: 1234, lines: 56, line: 3, column: 14, selectedChars: 0, selectedLines: 0 };

describe("editor counters", () => {
  it("shows the size and the cursor position", () => {
    const text = describeStats(base);
    expect(text.size).toBe("Length 1,234   Lines 56");
    expect(text.position).toBe("Ln 3, Col 14   Sel 0");
  });

  it("shows the selection in characters and lines", () => {
    expect(describeStats({ ...base, selectedChars: 12, selectedLines: 1 }).position).toContain("Sel 12 (1 line)");
    expect(describeStats({ ...base, selectedChars: 2500, selectedLines: 4 }).position).toContain("Sel 2,500 (4 lines)");
  });

  it("handles an empty text", () => {
    const text = describeStats({ length: 0, lines: 1, line: 1, column: 1, selectedChars: 0, selectedLines: 0 });
    expect(text.size).toBe("Length 0   Lines 1");
    expect(text.position).toBe("Ln 1, Col 1   Sel 0");
  });

  it("accepts and clears published numbers without error", () => {
    publishEditorStats(base);
    publishEditorStats(base);
    publishEditorStats(null);
    publishEditorStats(null);
  });
});
