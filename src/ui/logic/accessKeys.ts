/**
 * The letter of each menu and command that the person types after Alt. It is the first letter where possible.
 * No letter is used two times in one list.
 */
export function accessKeys(labels: readonly string[]): readonly (string | null)[] {
  const used = new Set<string>();
  return labels.map((label) => {
    const words = label.toLowerCase().match(/[a-z]+/g) ?? [];
    // The first letters of the words come before the other letters, because people see them first.
    const letters = [...words.map((word) => word.slice(0, 1)), ...(words.join("").match(/./g) ?? [])];
    const free = letters.find((letter) => !used.has(letter)) ?? null;
    if (free !== null) used.add(free);
    return free;
  });
}

/** A label in three parts, so its letter can be underlined: before, the letter, after. */
export function splitLabel(label: string, letter: string | null): readonly [string, string, string] {
  if (letter === null) return [label, "", ""];
  const atWord = label.search(new RegExp(`\\b${letter}`, "i"));
  const at = atWord >= 0 ? atWord : label.toLowerCase().indexOf(letter);
  return at < 0 ? [label, "", ""] : [label.slice(0, at), label.slice(at, at + 1), label.slice(at + 1)];
}
