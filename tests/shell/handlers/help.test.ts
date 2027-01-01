import { buildQuestion } from "../../../src/core/assistant/assistant";
import { describe, expect, it } from "vitest";
import { ROW_VALUE, faultWithValue, setup, run } from "../../helpers/handlers";

describe("Ask AI", () => {
  const parts = { sql: "SELECT * FROM PER_ALL_PEOPLE_F", error: "ORA-00942: table or view does not exist", schema: [{ table: "PER_ALL_PEOPLE_F", columns: ["PERSON_ID"] }] };
  const ask = { question: buildQuestion(parts) };

  it("opens Claude in the browser with the query, the error and the columns", async () => {
    const s = setup();
    const r = await s.handlers.askAssistant(ask);
    expect(r).toEqual({ ok: true, value: { providerName: "Claude", copied: false, truncated: false } });
    expect(s.opened).toHaveLength(1);
    const url = new URL(s.opened[0] ?? "");
    expect(url.host).toBe("claude.ai");
    const q = url.searchParams.get("q") ?? "";
    expect(q).toContain("SELECT * FROM PER_ALL_PEOPLE_F");
    expect(q).toContain("ORA-00942");
    expect(q).toContain("PER_ALL_PEOPLE_F: PERSON_ID");
    expect(s.copied).toEqual([]);
  });

  it("builds the question without opening or copying anything", async () => {
    const s = setup();
    const r = await s.handlers.buildQuestion(parts);
    expect(r).toEqual({ ok: true, value: ask });
    expect(s.opened).toEqual([]);
    expect(s.copied).toEqual([]);
  });

  it("sends the question as the person changed it", async () => {
    const s = setup();
    await s.handlers.askAssistant({ question: "Only this, please." });
    expect(new URL(s.opened[0] ?? "").searchParams.get("q")).toBe("Only this, please.");
  });

  it("never puts a value quoted by a database error in the question or the web address", async () => {
    const s = setup({ respond: () => Promise.resolve({ status: 500, body: faultWithValue }) });
    const failed = await s.handlers.runQuery(run);
    const message = failed.ok ? "" : failed.error.message;
    // The person still sees the whole error in the app.
    expect(message).toContain(ROW_VALUE);
    const built = await s.handlers.buildQuestion({ ...parts, error: message });
    const question = built.ok ? built.value.question : "";
    expect(question).toContain("ORA-01722: invalid number");
    expect(question).not.toContain(ROW_VALUE);
    await s.handlers.askAssistant({ question });
    expect(s.opened).toHaveLength(1);
    expect(decodeURIComponent(s.opened[0] ?? "")).not.toContain(ROW_VALUE);
  });

  it("sends nothing about the environment: no tenant, user name, password or environment name", async () => {
    const s = setup();
    await s.handlers.askAssistant(ask);
    const everything = decodeURIComponent(s.opened[0] ?? "");
    for (const secret of ["tenant.example.com", "test.user", "Dev", "/Custom/Test/Report.xdo"]) expect(everything).not.toContain(secret);
  });

  it("uses the saved provider, and copies the prompt when the site cannot be pre-filled", async () => {
    const s = setup();
    await s.handlers.saveAssistantSettings({ settings: { providerId: "gemini", customUrl: null, acknowledged: true } });
    const r = await s.handlers.askAssistant(ask);
    expect(r).toEqual({ ok: true, value: { providerName: "Gemini", copied: true, truncated: false } });
    expect(s.opened).toEqual(["https://gemini.google.com/app"]);
    expect(s.copied[0]).toContain("SELECT * FROM PER_ALL_PEOPLE_F");
  });

  it("uses a custom https address", async () => {
    const s = setup();
    await s.handlers.saveAssistantSettings({ settings: { providerId: "custom", customUrl: "https://example.com/ask?text={q}", acknowledged: true } });
    await s.handlers.askAssistant(ask);
    expect(new URL(s.opened[0] ?? "").host).toBe("example.com");
  });

  it("copies the full prompt and says so when the address version had to be cut", async () => {
    const s = setup();
    const r = await s.handlers.askAssistant({ question: buildQuestion({ sql: `SELECT ${"some_column, ".repeat(3000)} x FROM t`, error: null, schema: [] }) });
    expect(r.ok && r.value.truncated).toBe(true);
    expect(r.ok && r.value.copied).toBe(true);
    expect((s.copied[0] ?? "").length).toBeGreaterThan(30_000);
    expect(encodeURIComponent(s.opened[0] ?? "").length).toBeLessThan(20_000);
  });

  it("does not open anything when the copy fails but was needed", async () => {
    const s = setup({ clipboardFails: true });
    await s.handlers.saveAssistantSettings({ settings: { providerId: "gemini", customUrl: null, acknowledged: true } });
    const r = await s.handlers.askAssistant(ask);
    expect(!r.ok && r.error.kind).toBe("clipboard");
    expect(s.opened).toEqual([]);
  });

  it("reports a browser that cannot be opened without details", async () => {
    const s = setup({ openFails: true });
    const r = await s.handlers.askAssistant(ask);
    expect(!r.ok && r.error.kind).toBe("open");
    expect(JSON.stringify(r)).not.toContain("EACCES");
  });

  it("falls back to Claude when the saved file holds an unusable custom address, never an arbitrary one", async () => {
    const s = setup();
    // A hand-edited file cannot be saved through the handler, so write it straight to the store.
    await s.assistantStore.save({ providerId: "custom", customUrl: "http://evil.example/?q={q}", acknowledged: true });
    const r = await s.handlers.askAssistant(ask);
    expect(r.ok && r.value.providerName).toBe("Claude");
    expect(new URL(s.opened[0] ?? "").host).toBe("claude.ai");
  });

  it("saves and returns the settings", async () => {
    const s = setup();
    const first = await s.handlers.getAssistantSettings({});
    expect(first).toEqual({ ok: true, value: { providerId: "claude", customUrl: null, acknowledged: false } });
    const saved = await s.handlers.saveAssistantSettings({ settings: { providerId: "duckduckgo", customUrl: null, acknowledged: true } });
    expect(saved.ok).toBe(true);
    expect(await s.handlers.getAssistantSettings({})).toEqual({ ok: true, value: { providerId: "duckduckgo", customUrl: null, acknowledged: true } });
  });
});

const RELEASE_LIST = JSON.stringify([
  { tag_name: "v0.3.6-pre.7", html_url: "https://github.com/rydrg/sql-sight/releases/tag/v0.3.6-pre.7", draft: false, prerelease: true },
  { tag_name: "v0.3.6-pre.6", html_url: "https://github.com/rydrg/sql-sight/releases/tag/v0.3.6-pre.6", draft: false, prerelease: true },
  { tag_name: "v0.3.5", html_url: "https://github.com/rydrg/sql-sight/releases/tag/v0.3.5", draft: false, prerelease: false },
]);

describe("checkForUpdates", () => {
  it("asks only the fixed releases address and reports a newer release without its address", async () => {
    const s = setup({ releases: { status: 200, text: RELEASE_LIST } });
    expect(await s.handlers.checkForUpdates({})).toEqual({ ok: true, value: { status: "available", current: "0.3.6-pre.6", latest: "0.3.6-pre.7", prerelease: true } });
    expect(s.fetched).toEqual(["https://api.github.com/repos/rydrg/sql-sight/releases?per_page=30"]);
    expect(s.opened).toEqual([]);
  });
  it("says so when this is the newest version", async () => {
    const r = await setup({ releases: { status: 200, text: RELEASE_LIST }, appVersion: "0.3.6-pre.7" }).handlers.checkForUpdates({});
    expect(r).toEqual({ ok: true, value: { status: "up_to_date", current: "0.3.6-pre.7", latest: "0.3.6-pre.7", prerelease: true } });
  });
  it("opens the release page found by the check, and the list of releases before any check", async () => {
    const s = setup({ releases: { status: 200, text: RELEASE_LIST } });
    await s.handlers.openUpdatePage({});
    await s.handlers.checkForUpdates({});
    await s.handlers.openUpdatePage({});
    expect(s.opened).toEqual(["https://github.com/rydrg/sql-sight/releases", "https://github.com/rydrg/sql-sight/releases/tag/v0.3.6-pre.7"]);
  });
  it("fails with a plain message on a network error, an HTTP error or an unreadable answer, logging only the outcome", async () => {
    const events: string[] = [];
    const log = (event: string, fields?: Record<string, unknown>): void => { events.push(`${event}:${String(fields?.["outcome"])}`); };
    expect((await setup({ releases: "throws", diagnostics: log }).handlers.checkForUpdates({})).ok).toBe(false);
    expect((await setup({ releases: { status: 404, text: "{}" }, diagnostics: log }).handlers.checkForUpdates({})).ok).toBe(false);
    const bad = await setup({ releases: { status: 200, text: "<html>" }, diagnostics: log }).handlers.checkForUpdates({});
    expect(bad).toEqual({ ok: false, error: { kind: "update", message: "The list of releases was not in the expected form." } });
    expect(events).toEqual(["update.check:network_error", "update.check:http_error", "update.check:unreadable"]);
  });
  it("reports a plain failure when the browser cannot be opened", async () => {
    expect(await setup({ openFails: true }).handlers.openUpdatePage({})).toEqual({ ok: false, error: { kind: "open", message: "The browser could not be opened." } });
  });
});

describe("openGuide", () => {
  it("opens the fixed address of each guide in the browser", async () => {
    const s = setup();
    expect(await s.handlers.openGuide({ guide: "user_guide" })).toEqual({ ok: true, value: null });
    expect(await s.handlers.openGuide({ guide: "bi_publisher_setup" })).toEqual({ ok: true, value: null });
    expect(s.opened).toEqual(["https://github.com/rydrg/sql-sight/blob/main/docs/user-guide.md", "https://github.com/rydrg/sql-sight/blob/main/docs/bi-publisher-setup.md"]);
    expect(s.fetched).toEqual([]);
  });
  it("reports a plain failure when the browser cannot be opened", async () => {
    expect(await setup({ openFails: true }).handlers.openGuide({ guide: "user_guide" })).toEqual({ ok: false, error: { kind: "open", message: "The browser could not be opened." } });
  });
});
