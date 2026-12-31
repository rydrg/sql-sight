import { useEffect, useState } from "react";

/** The page is narrow: a large interface size, or a small window. The same limit is in styles.css ("Little space"). */
export const NARROW = "(max-width: 899px)";

/** Whether a media query is true now. */
export function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const list = window.matchMedia(query);
    const update = (): void => {
      setMatches(list.matches);
    };
    update();
    list.addEventListener("change", update);
    return () => {
      list.removeEventListener("change", update);
    };
  }, [query]);
  return matches;
}
