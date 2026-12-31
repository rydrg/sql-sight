/** The areas that F6 goes through, in the order in which they are on the screen. "page" is a view without an editor. */
export const REGIONS = ["panel", "commands", "page", "editor", "results", "status"] as const;
export type Region = (typeof REGIONS)[number];

/** The area after (or before) the current one, of those on the screen. It starts again at the other end. */
export function nextRegion(shown: readonly Region[], current: Region | null, backwards: boolean): Region | null {
  const order = REGIONS.filter((r) => shown.includes(r));
  const at = current === null ? -1 : order.indexOf(current);
  if (at < 0) return (backwards ? order.at(-1) : order[0]) ?? null;
  return order[(at + (backwards ? order.length - 1 : 1)) % order.length] ?? null;
}
