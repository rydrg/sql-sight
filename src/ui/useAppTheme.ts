import { useCallback, useEffect, useMemo, useState } from "react";
import { builtInTheme, pickTheme } from "../core/themes/theme";
import type { ThemeFile } from "../core/themes/theme";
import { useClient } from "./clientContext";
import { fluentThemeFor } from "./logic/fluentTheme";
import { themeVariables } from "./logic/themeCss";

export interface AppThemeApi {
  /** The theme being drawn: the preview while one is shown, else the saved choice. */
  readonly theme: ThemeFile;
  /** The built-in Light or Dark theme that matches the system setting right now. */
  readonly systemTheme: ThemeFile;
  /** Custom themes read from the themes folder. */
  readonly custom: readonly ThemeFile[];
  readonly reload: () => Promise<void>;
  /** Show a theme without saving it (null stops the preview). */
  readonly preview: (theme: ThemeFile | null) => void;
  readonly fluentTheme: ReturnType<typeof fluentThemeFor>;
  /** CSS variables for the root container. */
  readonly variables: Record<string, string>;
}

/** The theme in use: the saved choice (a built-in or a custom file), any live preview, and the colours the page and window are drawn with. */
export function useAppTheme(themeId: string, followSystem: boolean): AppThemeApi {
  const client = useClient();
  const [custom, setCustom] = useState<readonly ThemeFile[]>([]);
  const [previewed, setPreviewed] = useState<ThemeFile | null>(null);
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
  const systemTheme = useMemo(() => builtInTheme(systemDark ? "dark" : "light") as ThemeFile, [systemDark]);

  const reload = useCallback(async (): Promise<void> => {
    const answer = await client.listThemes({});
    if (answer.ok) setCustom(answer.value.themes);
  }, [client]);
  useEffect(() => {
    void reload();
  }, [reload]);

  const saved = useMemo(() => (followSystem ? systemTheme : pickTheme(themeId, custom)), [followSystem, systemTheme, themeId, custom]);
  const theme = previewed ?? saved;
  const fluentTheme = useMemo(() => fluentThemeFor(theme), [theme]);
  const variables = useMemo(() => themeVariables(fluentTheme, theme), [fluentTheme, theme]);

  // The whole page, the window's own buttons and the base (for contrast rules) follow the theme.
  useEffect(() => {
    const root = document.documentElement;
    for (const [name, value] of Object.entries(variables)) root.style.setProperty(name, value);
    root.dataset["base"] = theme.base;
    root.style.colorScheme = theme.base === "light" ? "light" : "dark";
    void client.applyWindowColours({ titleBar: theme.chrome.titleBarBg, symbols: theme.chrome.titleBarFg });
  }, [client, variables, theme]);

  return { theme, systemTheme, custom, reload, preview: setPreviewed, fluentTheme, variables };
}
