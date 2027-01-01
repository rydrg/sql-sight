import { describe, expect, it } from "vitest";
import { wordsAsKeywords } from "../../src/ui/logic/sqlWords";

describe("wordsAsKeywords", () => {
  it("moves the word operators to the keywords, and is safe to run twice", () => {
    const language = { keywords: ["SELECT"], operators: ["AND", "OR", "IN"] };
    wordsAsKeywords(language);
    wordsAsKeywords(language);
    expect(language).toEqual({ keywords: ["SELECT", "AND", "OR", "IN"], operators: [] });
  });
});
