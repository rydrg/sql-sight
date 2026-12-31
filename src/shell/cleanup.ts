/**
 * Used by the uninstaller: forget the passwords saved in Windows Credential Manager, one per
 * environment ID. It reads only the environment IDs and never touches anything else.
 */

import type { CredentialStore } from "./credentialStore";

/** The command-line option the uninstaller passes. The app then forgets the passwords and exits, with no window. */
export const FORGET_PASSWORDS_FLAG = "--forget-saved-passwords";

/** Delete the saved password of each environment. One that fails does not stop the rest; `failed` counts those. */
export async function forgetSavedPasswords(environmentIds: readonly string[], credentials: CredentialStore): Promise<{ readonly removed: number; readonly failed: number }> {
  let removed = 0;
  let failed = 0;
  for (const id of environmentIds) {
    try {
      if (await credentials.deletePassword(id)) removed += 1;
    } catch {
      failed += 1;
    }
  }
  return { removed, failed };
}
