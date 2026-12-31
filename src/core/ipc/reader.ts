/**
 * Strict input reading for IPC messages. The privileged side never trusts what the
 * window sends: every message is checked field by field against an exact shape.
 *
 * Rules applied everywhere:
 * - an object must be plain (no class instances, no odd prototypes);
 * - only the listed fields may be present, so nothing can ride along unseen;
 * - every field has a type and a size limit;
 * - the first problem found is reported, in plain words, with the field name.
 *
 * Internally a problem is thrown as `Invalid` so the shape code stays short; it is
 * always caught inside `readRequest`, so callers only ever see a typed result.
 */

export type IpcValidation<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string };

class Invalid extends Error {}

function bad(path: string, what: string): never {
  throw new Invalid(`${path} ${what}.`);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export interface StringRules {
  readonly min?: number;
  readonly max: number;
  readonly pattern?: RegExp;
  /** Shown when the pattern does not match. */
  readonly patternHint?: string;
}

/** A plain object whose fields have been confirmed to be exactly the allowed set. */
export class ObjectReader {
  private constructor(
    private readonly data: Record<string, unknown>,
    private readonly path: string,
  ) {}

  /** Check `value` is a plain object with no fields outside `allowed`. */
  static of(value: unknown, allowed: readonly string[], path: string): ObjectReader {
    if (!isPlainObject(value)) return bad(path, "must be an object");
    for (const key of Object.keys(value)) {
      if (!allowed.includes(key)) return bad(path, `has an unexpected field "${key.slice(0, 40)}"`);
    }
    return new ObjectReader(value, path);
  }

  private at(key: string): string {
    return `${this.path}.${key}`;
  }

  private has(key: string): boolean {
    return Object.hasOwn(this.data, key) && this.data[key] !== undefined;
  }

  private raw(key: string): unknown {
    if (!this.has(key)) return bad(this.at(key), "is required");
    return this.data[key];
  }

  string(key: string, rules: StringRules): string {
    const value = this.raw(key);
    if (typeof value !== "string") return bad(this.at(key), "must be text");
    if (value.length < (rules.min ?? 0)) return bad(this.at(key), "is too short");
    if (value.length > rules.max) return bad(this.at(key), "is too long");
    if (rules.pattern !== undefined && !rules.pattern.test(value)) {
      return bad(this.at(key), rules.patternHint ?? "has an invalid format");
    }
    return value;
  }

  /** Text, or null when the field is null. The field itself is still required. */
  nullableString(key: string, rules: StringRules): string | null {
    return this.raw(key) === null ? null : this.string(key, rules);
  }

  /** Text, or undefined when the field is absent. */
  optionalString(key: string, rules: StringRules): string | undefined {
    return this.has(key) ? this.string(key, rules) : undefined;
  }

  optionalBoolean(key: string): boolean | undefined {
    if (!this.has(key)) return undefined;
    const value = this.data[key];
    return typeof value === "boolean" ? value : bad(this.at(key), "must be true or false");
  }

  integer(key: string, min: number, max: number): number {
    const value = this.raw(key);
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) {
      return bad(this.at(key), `must be a whole number from ${String(min)} to ${String(max)}`);
    }
    return value;
  }

  /** A whole number in range, or undefined when the field is absent. */
  optionalInteger(key: string, min: number, max: number): number | undefined {
    return this.has(key) ? this.integer(key, min, max) : undefined;
  }

  boolean(key: string): boolean {
    const value = this.raw(key);
    return typeof value === "boolean" ? value : bad(this.at(key), "must be true or false");
  }

  /** A whole number in range, or null when the field is null. The field itself is still required. */
  nullableInteger(key: string, min: number, max: number): number | null {
    return this.raw(key) === null ? null : this.integer(key, min, max);
  }

  oneOf<T extends string>(key: string, options: readonly T[]): T {
    const value = this.raw(key);
    const hit = options.find((o) => o === value);
    return hit ?? bad(this.at(key), `must be one of: ${options.join(", ")}`);
  }

  optionalOneOf<T extends string>(key: string, options: readonly T[]): T | undefined {
    return this.has(key) ? this.oneOf(key, options) : undefined;
  }

  /** The literal number `expected` (used for schemaVersion). */
  literal(key: string, expected: number): number {
    return this.raw(key) === expected ? expected : bad(this.at(key), `must be ${String(expected)}`);
  }

  object<T>(key: string, allowed: readonly string[], read: (inner: ObjectReader) => T): T {
    return read(ObjectReader.of(this.raw(key), allowed, this.at(key)));
  }

  /** Like `object`, or undefined when the field is absent. */
  optionalObject<T>(key: string, allowed: readonly string[], read: (inner: ObjectReader) => T): T | undefined {
    return this.has(key) ? this.object(key, allowed, read) : undefined;
  }

  /** A required object whose field names are chosen by the sender (for example bind names). */
  record<T>(key: string, maxEntries: number, read: (name: string, inner: unknown, path: string) => T): Record<string, T> {
    const value = this.raw(key);
    const path = this.at(key);
    if (!isPlainObject(value)) return bad(path, "must be an object");
    const entries = Object.entries(value);
    if (entries.length > maxEntries) return bad(path, `has more than ${String(maxEntries)} entries`);
    return Object.fromEntries(entries.map(([name, inner]) => [name, read(name, inner, `${path}.${name.slice(0, 40)}`)]));
  }

  array<T>(key: string, maxItems: number, read: (item: unknown, path: string) => T): T[] {
    const value = this.raw(key);
    const path = this.at(key);
    if (!Array.isArray(value)) return bad(path, "must be a list");
    if (value.length > maxItems) return bad(path, `has more than ${String(maxItems)} items`);
    return (value as unknown[]).map((item, i) => read(item, `${path}[${String(i)}]`));
  }

  /** Like `array`, or undefined when the field is absent. */
  optionalArray<T>(key: string, maxItems: number, read: (item: unknown, path: string) => T): T[] | undefined {
    return this.has(key) ? this.array(key, maxItems, read) : undefined;
  }

  /** Read a nested value that is itself an object with the given fields. */
  static item<T>(value: unknown, allowed: readonly string[], path: string, read: (inner: ObjectReader) => T): T {
    return read(ObjectReader.of(value, allowed, path));
  }
}

/** Run a reader and turn any problem into a typed result. */
export function readRequest<T>(value: unknown, allowed: readonly string[], read: (r: ObjectReader) => T): IpcValidation<T> {
  try {
    return { ok: true, value: read(ObjectReader.of(value, allowed, "request")) };
  } catch (error) {
    if (error instanceof Invalid) return { ok: false, message: error.message };
    throw error;
  }
}

export { bad as invalidField };
