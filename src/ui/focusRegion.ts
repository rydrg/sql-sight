import { nextRegion, REGIONS } from "./logic/regions";
import type { Region } from "./logic/regions";

const CONTROLS = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]';

const find = (region: Region): HTMLElement | null => document.querySelector<HTMLElement>(`[data-region="${region}"]`);

/** Put the focus in an area: on the part it names for this, else on its first control, else on the area. */
export function focusRegion(region: Region): void {
  const area = find(region);
  if (area === null) return;
  const chosen = area.querySelector<HTMLElement>("[data-region-focus]") ?? [...area.querySelectorAll<HTMLElement>(CONTROLS)].find((e) => e.checkVisibility()) ?? area;
  chosen.focus();
}

/** F6 and Shift+F6: go to the next or previous area. The editor gets the focus in its own way. */
export function moveToRegion(backwards: boolean, focusEditor: () => void): void {
  const current = document.activeElement?.closest<HTMLElement>("[data-region]")?.dataset["region"];
  const next = nextRegion(REGIONS.filter((r) => find(r) !== null), REGIONS.find((r) => r === current) ?? null, backwards);
  if (next === "editor") focusEditor();
  else if (next !== null) focusRegion(next);
}
