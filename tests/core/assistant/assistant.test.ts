import { describe, expect, it } from "vitest";
import {
  buildQuestion,
  DEFAULT_ASSISTANT_SETTINGS,
  fitForAddress,
  planLaunch,
  PROVIDERS,
  validateAssistantSettings,
  validateCustomUrl,
} from "../../../src/core/assistant/assistant";
import type { PromptContext } from "../../../src/core/assistant/assistant";

/** The question for a query, made to fit an address. */
const buildPrompt = (c: PromptContext, max?: number) => fitForAddress(buildQuestion(c), max);
const ctx = (over: Partial<PromptContext> = {}): PromptContext => ({ sql: "SELECT * FROM PER_ALL_PEOPLE_F", error: null, schema: [], ...over });

describe("providers", () => {
  it("default to Claude, with unique ids", () => {
    expect(DEFAULT_ASSISTANT_SETTINGS.providerId).toBe("claude");
    expect(new Set(PROVIDERS.map((p) => p.id)).size).toBe(PROVIDERS.length);
  });
  it("only ever use https, with the prompt in exactly one place", () => {
    for (const p of PROVIDERS) {
      for (const text of [p.template, p.home]) {
        if (text !== null) expect(text.startsWith("https://")).toBe(true);
      }
      if (p.template !== null) expect(p.template.split("{q}")).toHaveLength(2);
    }
  });
});

describe("validateCustomUrl", () => {
  it("accepts an https address with {q}", () => {
    expect(validateCustomUrl("https://example.com/search?q={q}")).toEqual({ ok: true, value: "https://example.com/search?q={q}" });
    expect(validateCustomUrl("  https://example.com/{q}  ").ok).toBe(true);
  });
  it.each([
    ["no placeholder", "https://example.com/"],
    ["http", "http://example.com/?q={q}"],
    ["a script address", "javascript:alert({q})"],
    ["a file address", "file:///C:/x?{q}"],
    ["a user name in it", "https://user:pw@example.com/?q={q}"],
    ["not an address", "not a url {q}"],
    ["empty", ""],
    ["too long", `https://example.com/?q={q}${"a".repeat(500)}`],
  ])("refuses %s", (_name, text) => {
    expect(validateCustomUrl(text).ok).toBe(false);
  });
});

describe("validateAssistantSettings", () => {
  it("accepts a built-in provider with no custom address", () => {
    expect(validateAssistantSettings({ providerId: "gemini", customUrl: null, acknowledged: true }).ok).toBe(true);
  });
  it("accepts the custom provider with a good address", () => {
    expect(validateAssistantSettings({ providerId: "custom", customUrl: "https://example.com/?q={q}", acknowledged: false }).ok).toBe(true);
  });
  it.each([
    ["null", null],
    ["a list", []],
    ["an unknown provider", { providerId: "other", customUrl: null, acknowledged: false }],
    ["a built-in provider with an address", { providerId: "claude", customUrl: "https://example.com/?q={q}", acknowledged: false }],
    ["custom with no address", { providerId: "custom", customUrl: null, acknowledged: false }],
    ["custom with a bad address", { providerId: "custom", customUrl: "http://example.com/?q={q}", acknowledged: false }],
    ["a non-boolean acknowledged", { providerId: "claude", customUrl: null, acknowledged: "yes" }],
    ["a missing field", { providerId: "claude", customUrl: null }],
    ["an extra field", { providerId: "claude", customUrl: null, acknowledged: false, extra: 1 }],
  ])("refuses %s", (_name, value) => {
    expect(validateAssistantSettings(value).ok).toBe(false);
  });
});

describe("buildQuestion and fitForAddress", () => {
  it("includes the query, the error and the columns, and nothing else", () => {
    const p = buildPrompt(ctx({ error: "ORA-00942: table or view does not exist", schema: [{ table: "PER_ALL_PEOPLE_F", columns: ["PERSON_ID", "PERSON_NUMBER"] }] }));
    expect(p.full).toContain("SELECT * FROM PER_ALL_PEOPLE_F");
    expect(p.full).toContain("ORA-00942");
    expect(p.full).toContain("PER_ALL_PEOPLE_F: PERSON_ID, PERSON_NUMBER");
    expect(p.full).toContain("Please explain what is wrong");
    expect(p.truncated).toBe(false);
    expect(p.forUrl).toBe(p.full);
  });
  it("asks for a review when there is no error, and for help when there is no query", () => {
    expect(buildPrompt(ctx()).full).toContain("Please review the query");
    expect(buildPrompt(ctx({ sql: "  " })).full).toContain("I need help writing a query.");
  });
  it("leaves out empty sections and tables with no columns", () => {
    const p = buildPrompt(ctx({ schema: [{ table: "T", columns: [] }] })).full;
    expect(p).not.toContain("It failed");
    expect(p).not.toContain("Table columns");
  });
  it("cuts columns first when too long, keeping the query and the error", () => {
    const columns = Array.from({ length: 400 }, (_, i) => `COLUMN_NUMBER_${String(i)}`);
    const p = buildPrompt(ctx({ error: "boom", schema: [{ table: "BIG_T", columns }] }), 1500);
    expect(p.truncated).toBe(true);
    expect(encodeURIComponent(p.forUrl).length).toBeLessThanOrEqual(1500);
    expect(p.forUrl).toContain("SELECT * FROM PER_ALL_PEOPLE_F");
    expect(p.forUrl).toContain("boom");
    expect(p.full).toContain("COLUMN_NUMBER_399");
  });
  it("cuts the end of a very long query last, and says so", () => {
    const sql = `SELECT ${"a_long_column_name, ".repeat(2000)} x FROM t`;
    const p = buildPrompt(ctx({ sql }), 2000);
    expect(p.truncated).toBe(true);
    expect(encodeURIComponent(p.forUrl).length).toBeLessThanOrEqual(2000);
    expect(p.forUrl).toContain("(cut: the question is longer)");
    expect(p.full).toContain(sql.trim());
  });
});

describe("fitForAddress", () => {
  it("keeps the request at the end, and closes a code block it cuts", () => {
    const p = buildPrompt(ctx({ sql: `SELECT ${"c, ".repeat(3000)} x FROM t` }), 1500);
    expect(p.forUrl.endsWith("Please review the query and suggest improvements.")).toBe(true);
    expect(p.forUrl.split("```")).toHaveLength(3);
  });
  it("fits one very long line, and characters that take many places", () => {
    for (const q of ["x".repeat(50_000), "é".repeat(20_000), "😀".repeat(9_000), `a\n${"b".repeat(9000)}`]) {
      const p = fitForAddress(q, 1000);
      expect(encodeURIComponent(p.forUrl).length).toBeLessThanOrEqual(1000);
      expect(p.full).toBe(q);
    }
  });
  it("does not fail on half a character pair", () => {
    expect(fitForAddress("a\uD83D b").forUrl).toBe("a\uFFFD b");
  });
});

describe("planLaunch", () => {
  const prompt = buildPrompt(ctx());
  it("puts the encoded prompt into the address for a provider that supports it", () => {
    const plan = planLaunch(DEFAULT_ASSISTANT_SETTINGS, prompt);
    expect(plan.ok && plan.value.url.startsWith("https://claude.ai/new?q=")).toBe(true);
    expect(plan.ok && plan.value.url).toContain(encodeURIComponent("SELECT * FROM PER_ALL_PEOPLE_F"));
    expect(plan.ok && plan.value.needsCopy).toBe(false);
    expect(plan.ok && plan.value.providerName).toBe("Claude");
  });
  it("cannot be tricked by the prompt text: it is always encoded", () => {
    const evil = buildPrompt(ctx({ sql: "x&q=injected#frag\nhttps://evil.example/?a=b" }));
    const plan = planLaunch(DEFAULT_ASSISTANT_SETTINGS, evil);
    const url = plan.ok ? plan.value.url : "";
    expect(new URL(url).host).toBe("claude.ai");
    expect(new URL(url).searchParams.getAll("q")).toHaveLength(1);
    expect(new URL(url).hash).toBe("");
  });
  it("opens the home page and asks for the prompt to be copied when the provider cannot be pre-filled", () => {
    const plan = planLaunch({ providerId: "gemini", customUrl: null, acknowledged: true }, prompt);
    expect(plan.ok && plan.value).toEqual({ url: "https://gemini.google.com/app", needsCopy: true, providerName: "Gemini" });
  });
  it("asks for the full prompt to be copied when the address version was cut", () => {
    const long = buildPrompt(ctx({ sql: `SELECT ${"c, ".repeat(5000)} x FROM t` }), 1000);
    const plan = planLaunch(DEFAULT_ASSISTANT_SETTINGS, long);
    expect(plan.ok && plan.value.needsCopy).toBe(true);
  });
  it("uses the custom address, and refuses an invalid one", () => {
    const ok = planLaunch({ providerId: "custom", customUrl: "https://example.com/ask?text={q}", acknowledged: true }, prompt);
    expect(ok.ok && ok.value.url.startsWith("https://example.com/ask?text=")).toBe(true);
    const bad = planLaunch({ providerId: "custom", customUrl: "http://example.com/?q={q}", acknowledged: true }, prompt);
    expect(bad.ok).toBe(false);
    const none = planLaunch({ providerId: "custom", customUrl: null, acknowledged: true }, prompt);
    expect(none.ok).toBe(false);
  });
});
