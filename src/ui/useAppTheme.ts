import { useCallback, useEffect, useMemo, useState } from "react";
import { builtInTheme, pickTheme } from "../core/themes/theme";
import type { Theme } from "../core/themes/theme";
import { useClient } from "./clientContext";
import { fluentThemeFor } from "./logic/fluentTheme";
import { themeVariables } from "./logic/themeCss";

export interface AppThemeApi {
  /** The theme being drawn: the preview while one is shown, else the saved choice. */
  readonly theme: Theme;
  /** The built-in Light or Dark theme that matches the system setting right now. */
  readonly systemTheme: Theme;
  /** Custom themes read from the themes folder. */
  readonly custom: readonly Theme[];
  /** Theme files that are left out, and why. */
  readonly rejected: readonly { readonly file: string; readonly reason: string }[];
  readonly reload: () => Promise<void>;
  /** Show a theme without saving it (null stops the preview). */
  readonly preview: (theme: Theme | null) => void;
  readonly fluentTheme: ReturnType<typeof fluentThemeFor>;
  /** CSS variables for the root container. */
  readonly variables: Record<string, string>;
}

/** The theme in use: the saved choice (a built-in or a custom file), any live preview, and the colours the page and window are drawn with. */
export function useAppTheme(themeId: string, followSystem: boolean): AppThemeApi {
  const client = useClient();
  const [custom, setCustom] = useState<readonly Theme[]>([]);
  const [rejected, setRejected] = useState<AppThemeApi["rejected"]>([]);
  const [previewed, setPreviewed] = useState<Theme | null>(null);
  // The system's light or dark setting, kept current while the app runs.
  const [systemDark, setSystemDark] = useState(() => window.matchMedia("(prefers-color-scheme: dark)").matches);
  useEffect(() => {
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (e: MediaQueryListEvent): void => {
      setSystemDark(e.matches);
    };
    query.addEventListener("change", onChange);
    return () => {
      query.removeEventListener("change", onChange);
    };
  }, []);
  const systemTheme = useMemo(() => builtInTheme(systemDark ? "dark" : "light") as Theme, [systemDark]);

  const reload = useCallback(async (): Promise<void> => {
    const answer = await client.listThemes({});
    if (!answer.ok) return;
    setCustom(answer.value.themes);
    setRejected(answer.value.rejected);
  }, [client]);
  useEffect(() => {
    void reload();
  }, [reload]);

  const saved = useMemo(() => (followSystem ? systemTheme : pickTheme(themeId, custom)), [followSystem, systemTheme, themeId, custom]);
  const theme = previewed ?? saved;
  const fluentTheme = useMemo(() => fluentThemeFor(theme), [theme]);
  const variables = useMemo(() => themeVariables(theme), [theme]);

  // The whole page, the window's own buttons and the base (for contrast rules) follow the theme.
  useEffect(() => {
    const root = document.documentElement;
    for (const [name, value] of Object.entries(variables)) root.style.setProperty(name, value);
    root.dataset["base"] = theme.base;
    root.style.colorScheme = theme.base === "light" ? "light" : "dark";
    void client.applyWindowColours({ titleBar: theme.colors.titleBar, symbols: theme.colors.titleBarText });
  }, [client, variables, theme]);

  return { theme, systemTheme, custom, rejected, reload, preview: setPreviewed, fluentTheme, variables };
}
