/** The two word lists of Monaco's SQL highlighter that matter here. */
export interface SqlWords {
  keywords: string[];
  operators: string[];
}

/**
 * Monaco counts words such as AND, OR, IN and JOIN as operators, and colors them like signs.
 * Move them to the keywords, so they look like SELECT. Signs such as = stay operators.
 */
export function wordsAsKeywords(language: SqlWords): void {
  language.keywords = [...language.keywords, ...language.operators];
  language.operators = [];
}
