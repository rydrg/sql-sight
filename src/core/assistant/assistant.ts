import { shareableError } from "../bip/oracleError";

/**
 * "Ask AI": hand a question to the AI assistant or search engine the person chose.
 * Pure logic: the list of providers, what the prompt contains and how it is kept
 * short enough for a web address, and the rules for the saved choice.
 *
 * Only the query, the error and table and column names go into the question. An
 * Oracle error goes in as its code, because its text can quote a value from a row.
 * The person sees the question, and can change it, before the browser opens.
 * Never results, tenant addresses, user names, passwords or environment names.
 * The shell opens the address in the person's own browser; the app itself sends
 * nothing to the provider.
 */

export type ProviderId = "claude" | "gemini" | "copilot" | "google" | "duckduckgo" | "custom";

export interface Provider {
  readonly id: ProviderId;
  readonly name: string;
  /** Web address with `{q}` where the prompt goes, or null when the site cannot be pre-filled (the prompt is copied instead). */
  readonly template: string | null;
  /** Where to go when there is no template. Null for a custom provider, which has its own address. */
  readonly home: string | null;
}

export const PROVIDERS: readonly Provider[] = [
  { id: "claude", name: "Claude", template: "https://claude.ai/new?q={q}", home: "https://claude.ai/new" },
  { id: "gemini", name: "Gemini", template: null, home: "https://gemini.google.com/app" },
  { id: "copilot", name: "Microsoft Copilot", template: "https://copilot.microsoft.com/?q={q}", home: "https://copilot.microsoft.com/" },
  { id: "google", name: "Google Search", template: "https://www.google.com/search?q={q}", home: "https://www.google.com/" },
  { id: "duckduckgo", name: "DuckDuckGo", template: "https://duckduckgo.com/?q={q}", home: "https://duckduckgo.com/" },
  { id: "custom", name: "Other (your own address)", template: null, home: null },
];
export const DEFAULT_PROVIDER_ID: ProviderId = "claude";
const PROVIDER_IDS = PROVIDERS.map((p) => p.id);

export interface AssistantSettings {
  readonly providerId: ProviderId;
  /** For the "custom" provider: an https address with {q} where the prompt goes. Otherwise null. */
  readonly customUrl: string | null;
  /** True once the person has seen what Ask AI sends and agreed. */
  readonly acknowledged: boolean;
}
export const DEFAULT_ASSISTANT_SETTINGS: AssistantSettings = { providerId: DEFAULT_PROVIDER_ID, customUrl: null, acknowledged: false };
export const MAX_CUSTOM_URL_CHARS = 500;

export type Checked<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string };

/** An address with {q}: https only, no user name or password in it, and {q} once or more. */
export function validateCustomUrl(text: string): Checked<string> {
  const trimmed = text.trim();
  if (trimmed === "" || trimmed.length > MAX_CUSTOM_URL_CHARS) return { ok: false, message: `Enter a web address of up to ${String(MAX_CUSTOM_URL_CHARS)} characters.` };
  if (!trimmed.includes("{q}")) return { ok: false, message: "The address must contain {q} where the question goes, for example https://example.com/?q={q}" };
  let parsed: URL;
  try {
    parsed = new URL(trimmed.split("{q}").join("x"));
  } catch {
    return { ok: false, message: "That is not a valid web address." };
  }
  if (parsed.protocol !== "https:") return { ok: false, message: "The address must start with https://" };
  if (parsed.username !== "" || parsed.password !== "") return { ok: false, message: "The address must not contain a user name or password." };
  if (parsed.hostname === "") return { ok: false, message: "That is not a valid web address." };
  return { ok: true, value: trimmed };
}

export function validateAssistantSettings(raw: unknown): Checked<AssistantSettings> {
  const bad = { ok: false as const, message: "The Ask AI settings are not valid." };
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return bad;
  const o = raw as Record<string, unknown>;
  if (Object.keys(o).sort().join(",") !== "acknowledged,customUrl,providerId") return bad;
  const providerId = PROVIDER_IDS.find((id) => id === o["providerId"]);
  if (providerId === undefined || typeof o["acknowledged"] !== "boolean") return bad;
  const url = o["customUrl"];
  if (providerId === "custom") {
    if (typeof url !== "string") return { ok: false, message: "Enter the web address to use for the other provider." };
    const checked = validateCustomUrl(url);
    if (!checked.ok) return checked;
    return { ok: true, value: { providerId, customUrl: checked.value, acknowledged: o["acknowledged"] } };
  }
  if (url !== null) return bad;
  return { ok: true, value: { providerId, customUrl: null, acknowledged: o["acknowledged"] } };
}

// ---- Prompt --------------------------------------------------------------------

export interface TableColumns {
  readonly table: string;
  readonly columns: readonly string[];
}

export interface PromptContext {
  /** The query in the editor. May be empty. */
  readonly sql: string;
  /** The error from the last run, or null. */
  readonly error: string | null;
  /** Columns of the tables the query uses, from the saved names. */
  readonly schema: readonly TableColumns[];
}

/** The longest web address the app will open, counting the prompt as it is written into the address. */
export const MAX_ENCODED_PROMPT_CHARS = 6000;

/** Build the question the person is shown. */
export function buildQuestion(ctx: PromptContext): string {
  const { sql, schema } = ctx;
  const error = ctx.error === null ? null : shareableError(ctx.error, `${sql}\n${schema.map((t) => `${t.table} ${t.columns.join(" ")}`).join("\n")}`);
  const lines: string[] = ["I am writing Oracle SQL for Oracle Fusion HCM. Queries are read-only SELECT statements."];
  if (sql.trim() !== "") lines.push("", "My query:", "```sql", sql.trim(), "```");
  if (error !== null && error.trim() !== "") lines.push("", "It failed with this error:", error.trim());
  const withColumns = schema.filter((t) => t.columns.length > 0);
  if (withColumns.length > 0) {
    lines.push("", "Table columns (names only):");
    for (const t of withColumns) lines.push(`${t.table}: ${t.columns.join(", ")}`);
  }
  lines.push("", error !== null && error.trim() !== "" ? "Please explain what is wrong and how to fix it." : ctx.sql.trim() === "" ? "I need help writing a query." : "Please review the query and suggest improvements.");
  return lines.join("\n");
}

const encodedLength = (text: string): number => encodeURIComponent(text).length;

export interface FittedQuestion {
  /** Everything, for the clipboard. */
  readonly full: string;
  /** Short enough for a web address. The same as `full` when nothing had to be cut. */
  readonly forUrl: string;
  readonly truncated: boolean;
}

/** Half of a character pair (left by a cut, or pasted in) cannot be written into an address. */
const wellFormed = (text: string): string => text.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "\uFFFD");
/** End an open code block, so what follows is not read as SQL. */
const closeFence = (text: string): string => (text.split("```").length % 2 === 0 ? `${text}\n\`\`\`` : text);
/** The last line is the request itself ("Please explain…"), so it is kept if it is short. */
const MAX_LAST_LINE = 200;

/**
 * Make a question fit a web address. It is cut from the end, but keeps its last line: in the
 * question the app builds, the column names go first, then the error, then the end of the query.
 */
export function fitForAddress(question: string, maxEncoded: number = MAX_ENCODED_PROMPT_CHARS): FittedQuestion {
  const full = wellFormed(question);
  if (encodedLength(full) <= maxEncoded) return { full, forUrl: full, truncated: false };
  const at = full.lastIndexOf("\n");
  const last = at < 0 ? "" : full.slice(at + 1).trim();
  const keepLast = last !== "" && last.length <= MAX_LAST_LINE;
  const body = keepLast ? full.slice(0, at) : full;
  const cut = (keep: number): string => `${closeFence(wellFormed(body.slice(0, keep)).trimEnd())}\n(cut: the question is longer)${keepLast ? `\n\n${last}` : ""}`;
  // Every character takes at least one place in the address, so more than this can never fit.
  let keep = Math.min(body.length, maxEncoded);
  while (keep > 0 && encodedLength(cut(keep)) > maxEncoded) keep = Math.floor(keep * 0.95);
  return { full, forUrl: cut(keep), truncated: true };
}

// ---- Address -------------------------------------------------------------------

export function providerById(id: ProviderId): Provider {
  return PROVIDERS.find((p) => p.id === id) ?? (PROVIDERS[0] as Provider);
}

export type LaunchPlan = {
  /** The https address to open. */
  readonly url: string;
  /** True when the prompt could not go into the address and should be copied for pasting. */
  readonly needsCopy: boolean;
  readonly providerName: string;
};

/**
 * Where to send the person. A provider with a template gets the prompt in the
 * address; one without gets its home page and the prompt is copied instead.
 */
export function planLaunch(settings: AssistantSettings, prompt: FittedQuestion): Checked<LaunchPlan> {
  const provider = providerById(settings.providerId);
  const template = provider.id === "custom" ? settings.customUrl : provider.template;
  if (template === null) {
    return provider.home === null
      ? { ok: false, message: "Enter a web address for the other provider in Settings." }
      : { ok: true, value: { url: provider.home, needsCopy: true, providerName: provider.name } };
  }
  const checked = provider.id === "custom" ? validateCustomUrl(template) : { ok: true as const, value: template };
  if (!checked.ok) return checked;
  const url = checked.value.split("{q}").join(encodeURIComponent(prompt.forUrl));
  return { ok: true, value: { url, needsCopy: prompt.truncated, providerName: provider.name } };
}
