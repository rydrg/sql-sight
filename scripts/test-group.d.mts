export interface TestGroup {
  /** What the group is for, in words. */
  readonly covers: string;
  /** Groups that always run with this one. */
  readonly includes?: readonly string[];
  readonly unit: readonly string[];
  readonly app: readonly string[];
}
export function pickTests(groups: Readonly<Record<string, TestGroup>>, names: readonly string[]): { readonly groups: readonly string[]; readonly unit: readonly string[]; readonly app: readonly string[] };
