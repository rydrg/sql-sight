/** Style sheets are bundled by the UI build; importing one has no value. */
declare module "*.css";

declare module "monaco-editor/languages/definitions/sql/sql" {
  /** Monaco ships no types for this file. Only the two lists the app changes are named. */
  export const language: { keywords: string[]; operators: string[] };
}
