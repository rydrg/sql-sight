/** Problems that stay on the screen until the person closes them. */

/** Add a problem at the end. One that is already on the screen is not repeated. */
export function addNotice(notices: readonly string[], text: string): readonly string[] {
  return notices.includes(text) ? notices : [...notices, text];
}

export function removeNotice(notices: readonly string[], text: string): readonly string[] {
  return notices.filter((n) => n !== text);
}

/** The offer to open autosave copies that no tab uses. */
export function leftoverText(count: number): string {
  return count === 1 ? "SQL Sight found unsaved text that is not in an open tab." : `SQL Sight found ${String(count)} copies of unsaved text that are not in an open tab.`;
}
