/**
 * Passwords live only in the Windows Credential Manager, one entry per environment
 * ID. They are never written to a file, a log or an exported profile. The keyring
 * library is passed in so this is tested with a fake.
 */

export interface KeyringEntry {
  getPassword(): string | null;
  setPassword(password: string): void;
  deletePassword(): boolean;
}
export type KeyringFactory = (service: string, account: string) => KeyringEntry;
/** Every entry of a service. The library also gives the passwords; only the accounts are used. */
export type KeyringSearch = (service: string) => readonly { readonly account: string }[];

export const CREDENTIAL_SERVICE = "SQLSight";
/** Credential Manager stores at most 2560 bytes per entry (1280 UTF-16 characters). */
export const MAX_PASSWORD_CHARS = 1000;
const ENVIRONMENT_ID = /^[A-Za-z0-9_-]{1,64}$/;

export interface CredentialStore {
  /** The saved password, or null when none is saved. */
  getPassword(environmentId: string): Promise<string | null>;
  setPassword(environmentId: string, password: string): Promise<void>;
  /** True when an entry was removed. */
  deletePassword(environmentId: string): Promise<boolean>;
  /** The environment IDs that have a saved password, those of other copies of SQL Sight included. */
  listIds(): Promise<readonly string[]>;
}

function entryFor(make: KeyringFactory, environmentId: string): KeyringEntry {
  if (!ENVIRONMENT_ID.test(environmentId)) throw new RangeError("Invalid environment ID.");
  return make(CREDENTIAL_SERVICE, environmentId);
}

export function createCredentialStore(make: KeyringFactory, search: KeyringSearch): CredentialStore {
  return {
    getPassword: (id) => Promise.resolve().then(() => entryFor(make, id).getPassword()),
    setPassword: (id, password) =>
      Promise.resolve().then(() => {
        if (password === "" || password.length > MAX_PASSWORD_CHARS) throw new RangeError("The password length is not supported.");
        entryFor(make, id).setPassword(password);
      }),
    deletePassword: (id) => Promise.resolve().then(() => entryFor(make, id).deletePassword()),
    listIds: () => Promise.resolve().then(() => search(CREDENTIAL_SERVICE).map((found) => found.account).filter((id) => ENVIRONMENT_ID.test(id))),
  };
}
