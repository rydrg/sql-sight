/** Where the window was when it closed, and where it can open again. */

export interface Rectangle {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
export interface WindowState extends Rectangle {
  readonly maximized: boolean;
}

export const MIN_WINDOW = { width: 900, height: 600 } as const;
export const DEFAULT_WINDOW = { width: 1280, height: 800 } as const;
/** This much of the title bar must be on a screen, so the window can be moved. */
const VISIBLE_PX = 100;

const isPixel = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && Math.abs(v) <= 100_000;

export function readWindowState(raw: unknown): WindowState | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { x, y, width, height, maximized } = raw as Record<string, unknown>;
  if (!isPixel(x) || !isPixel(y) || !isPixel(width) || !isPixel(height) || width < 1 || height < 1 || typeof maximized !== "boolean") return null;
  return { x, y, width, height, maximized };
}

/** The saved place when it is still on a screen. Null: the screen is gone, so use the default size in the middle. */
export function placeWindow(saved: WindowState | null, screens: readonly Rectangle[]): Rectangle | null {
  if (saved === null) return null;
  const width = Math.max(saved.width, MIN_WINDOW.width);
  const height = Math.max(saved.height, MIN_WINDOW.height);
  const visible = screens.some(
    (s) => saved.x + width - VISIBLE_PX >= s.x && saved.x + VISIBLE_PX <= s.x + s.width && saved.y >= s.y - 10 && saved.y + 30 <= s.y + s.height,
  );
  return visible ? { x: saved.x, y: saved.y, width, height } : null;
}
