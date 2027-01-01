import { describe, expect, it } from "vitest";
import { IPC_CHANNELS, isKnownChannel, LIMITS, validateRequest, type IpcChannelName } from "../../../src/core/ipc/contracts";

const good = {
  runQuery: { requestId: "r1", environmentId: "env-dev", tabId: "tab-1", sql: "select 1 from dual", binds: {} },
  cancelQuery: { requestId: "r1" },
  testConnection: { requestId: "r1", environmentId: "env-dev" },
  loadMetadata: { requestId: "r1", environmentId: "env-dev", scope: "tables" },
  exportResults: { resultId: "res1", format: "csv", delimiter: ";", bom: true, title: "active_workers.sql" },
  readFile: { path: "C:\\Users\\me\\queries\\a.sql" },
  clearRecentFiles: {},
  saveFile: { path: null, text: "select 1 from dual", suggestedName: "a.sql" },
  getStartupNotes: {},
  getSession: {},
  saveSession: { session: { schemaVersion: 1, activeTabId: "t1", tabs: [{ id: "t1", title: "Query 1", filePath: null, environmentId: "env-dev" }] } },
  listEnvironments: {},
  saveEnvironment: {
    environment: { name: "Dev", type: "dev", tenantUrl: "https://tenant.example.com", reportPath: "/Custom/Test/Report.xdo", username: "test.user", authMode: "password" },
  },
  deleteEnvironment: { environmentId: "env-dev" },
  deleteAllEnvironments: {},
  setPassword: { environmentId: "env-dev", password: "Test-Only-Value-1" },
  clearPassword: { environmentId: "env-dev" },
  getWorkspace: {},
  pinFolder: {},
  unpinFolder: { path: "C:\\Users\\me\\queries" },
  openFile: { path: null },
  checkFiles: { paths: ["C:\\Users\\me\\queries\\a.sql"] },
  acceptFile: { path: "C:\\Users\\me\\queries\\a.sql" },
  writeAutosave: { docId: "t1", kind: "untitled", text: "select 1 from dual" },
  readAutosave: { docId: "t1", kind: "edit" },
  clearAutosave: { docId: "t1" },
  listAutosaves: {},
  readyToClose: { answer: "saved" },
  getHistory: { environmentId: "env-dev", text: "workers", limit: 50, offset: 0 },
  deleteHistoryEntry: { id: 3 },
  deleteTabHistory: { tabId: "tab-1" },
  closeTab: { tabId: "tab-1" },
  clearHistory: {},
  getHistorySettings: {},
  saveHistorySettings: { settings: { enabled: true, maxEntries: 1000, retentionDays: 90 } },
  getMetadata: { environmentId: "env-dev" },
  refreshMetadata: { requestId: "r9", environmentId: "env-dev", applicationId: "hcm" },
  getColumns: { requestId: "r10", environmentId: "env-dev", table: "PER_ALL_PEOPLE_F" },
  listThemes: {},
  openThemesFolder: {},
  watchThemes: { on: true },
  deleteTheme: { id: "mine" },
  exitApp: {},
  getStoragePaths: {},
  readClipboard: {},
  checkForUpdates: {},
  openUpdatePage: {},
  openGuide: { guide: "user_guide" },
  openStorageFolder: { target: "logs" },
  applyWindowColours: { titleBar: "#1F1F1F", symbols: "#FFFFFF" },
  getColumnDetails: { requestId: "r10b", environmentId: "env-dev", table: "PER_ALL_PEOPLE_F" },
  clearMetadata: { environmentId: "env-dev" },
  getMetadataSettings: {},
  getSignInStatus: {},
  publishReport: { requestId: "r1", environmentId: "env-1", place: "custom" },
  signIn: { environmentId: "env-1" },
  signOut: { environmentId: "env-1" },
  getPreferences: {},
  savePreferences: { preferences: { theme: "dark", followSystemTheme: false, interfaceSize: 100, editorFontSize: 14, editorFont: "consolas", tabKey: "spaces2", wordWrap: false, lineNumbers: true, indentGuides: true, formatIndent: 4, format: { keywordCase: "preserve", commaPosition: "end", logicalOperator: "before", indentStyle: "standard", denseOperators: false, useTabs: false, expressionWidth: 50 }, showToolbar: true, showWhitespace: false, newTabEnvironmentId: "env-dev", rowLimit: 50, timeoutSeconds: 60, startPanelHidden: false, panelWidth: 260, resultsHeight: 280, diagnosticsEnabled: true } },
  getAssistantSettings: {},
  saveAssistantSettings: { settings: { providerId: "claude", customUrl: null, acknowledged: false } },
  askAssistant: { question: "Please review the query." },
  buildQuestion: { sql: "SELECT 1 FROM dual", error: null, schema: [{ table: "PER_ALL_PEOPLE_F", columns: ["PERSON_ID"] }] },
  saveMetadataSettings: { settings: { applications: [{ id: "hcm", prefixes: ["PER_", "PAY_"] }, { id: "financials", prefixes: [] }, { id: "scm", prefixes: ["INV_"] }, { id: "common", prefixes: [] }] } },
} as const;

const fails = (channel: IpcChannelName, payload: unknown): string => {
  const r = validateRequest(channel, payload);
  if (r.ok) throw new Error("expected a failure");
  return r.message;
};

describe("every channel", () => {
  it.each(Object.keys(IPC_CHANNELS) as IpcChannelName[])("accepts a good %s message", (channel) => {
    expect(validateRequest(channel, good[channel]).ok).toBe(true);
  });
  it.each(Object.keys(IPC_CHANNELS) as IpcChannelName[])("rejects non-objects and extra fields for %s", (channel) => {
    for (const bad of [null, undefined, 5, "x", [], [good[channel]]]) expect(validateRequest(channel, bad).ok).toBe(false);
    expect(fails(channel, { ...good[channel], smuggled: "rows" })).toMatch(/unexpected field "smuggled"/);
  });
  it.each(Object.keys(IPC_CHANNELS) as IpcChannelName[])("rejects odd prototypes for %s", (channel) => {
    class Evil {
      readonly marker = true;
    }
    expect(validateRequest(channel, Object.assign(new Evil(), good[channel])).ok).toBe(false);
  });
  it("knows its channel names", () => {
    expect(isKnownChannel("sqlsight:runQuery")).toBe(true);
    expect(isKnownChannel("sqlsight:evil")).toBe(false);
    expect(isKnownChannel("__proto__")).toBe(false);
    expect(isKnownChannel("")).toBe(false);
  });
});

describe("ids", () => {
  it.each(["", "a b", "a/b", "a\u0000b", "x".repeat(LIMITS.idChars + 1), "é"])("rejects id %j", (id) => {
    expect(validateRequest("cancelQuery", { requestId: id }).ok).toBe(false);
  });
  it("rejects a non-text id", () => {
    expect(fails("cancelQuery", { requestId: 5 })).toMatch(/must be text/);
    expect(fails("cancelQuery", {})).toMatch(/is required/);
  });
});

describe("runQuery", () => {
  it("passes binds through typed", () => {
    const r = validateRequest("runQuery", {
      ...good.runQuery,
      binds: { id: { type: "number", value: "5" }, n: { type: "text", value: "O'Brien" }, z: { type: "null" }, "1": { type: "date", value: "2026-01-01" } },
    });
    expect(r.ok && r.value.binds).toEqual({ id: { type: "number", value: "5" }, n: { type: "text", value: "O'Brien" }, z: { type: "null" }, "1": { type: "date", value: "2026-01-01" } });
  });
  it("refuses secrets or addresses sneaked in as fields", () => {
    for (const k of ["password", "tenantUrl", "username", "authorization", "path"]) {
      expect(fails("runQuery", { ...good.runQuery, [k]: "x" })).toMatch(/unexpected field/);
    }
  });
  it.each([
    ["empty sql", { sql: "" }],
    ["huge sql", { sql: "x".repeat(LIMITS.sqlChars + 1) }],
    ["sql not text", { sql: { toString: "x" } }],
    ["binds not an object", { binds: [] }],
    ["too many binds", { binds: Object.fromEntries(Array.from({ length: LIMITS.maxBinds + 1 }, (_, i) => [`b${String(i)}`, { type: "null" }])) }],
    ["bad bind name", { binds: { "a b": { type: "null" } } }],
    ["bind name with quote", { binds: { "a'": { type: "null" } } }],
    ["bind name too long", { binds: { [`a${"b".repeat(30)}`]: { type: "null" } } }],
    ["bind unknown type", { binds: { a: { type: "blob", value: "x" } } }],
    ["bind extra field", { binds: { a: { type: "null", extra: 1 } } }],
    ["bind value missing", { binds: { a: { type: "text" } } }],
    ["bind value not text", { binds: { a: { type: "number", value: 5 } } }],
    ["null bind with value", { binds: { a: { type: "null", value: "x" } } }],
    ["text bind too long", { binds: { a: { type: "text", value: "x".repeat(4001) } } }],
    ["number bind too long", { binds: { a: { type: "number", value: "1".repeat(65) } } }],
  ])("rejects %s", (_n, over) => {
    expect(validateRequest("runQuery", { ...good.runQuery, ...over }).ok).toBe(false);
  });
  it("rejects a bind literally named __proto__ and does not pollute", () => {
    const payload = JSON.parse('{"requestId":"r","environmentId":"e","sql":"select 1","binds":{"__proto__":{"type":"null"}}}') as unknown;
    expect(validateRequest("runQuery", payload).ok).toBe(false);
    expect(({} as Record<string, unknown>)["type"]).toBeUndefined();
  });
});

describe("loadMetadata", () => {
  it("needs a table for columns and refuses one for tables", () => {
    expect(validateRequest("loadMetadata", { ...good.loadMetadata, scope: "columns", table: "PER_ALL_PEOPLE_F" }).ok).toBe(true);
    expect(fails("loadMetadata", { ...good.loadMetadata, scope: "columns" })).toMatch(/required for columns/);
    expect(fails("loadMetadata", { ...good.loadMetadata, table: "T" })).toMatch(/only used for columns/);
  });
  it.each(["a b", "t; drop", "1abc", "a.b", "\"x\"", "", "x".repeat(129)])("rejects table name %j", (table) => {
    expect(validateRequest("loadMetadata", { ...good.loadMetadata, scope: "columns", table }).ok).toBe(false);
  });
  it("rejects an unknown scope", () => {
    expect(validateRequest("loadMetadata", { ...good.loadMetadata, scope: "everything" }).ok).toBe(false);
  });
});

describe("exportResults", () => {
  it("never accepts a path to write to", () => {
    expect(fails("exportResults", { ...good.exportResults, path: "C:\\x.csv" })).toMatch(/unexpected field/);
  });
  it("never accepts a file name or an environment: the shell knows where the rows came from", () => {
    expect(fails("exportResults", { ...good.exportResults, suggestedName: "a_DEV_20261215.csv" })).toMatch(/unexpected field/);
    expect(fails("exportResults", { ...good.exportResults, environmentType: "dev" })).toMatch(/unexpected field/);
    expect(validateRequest("exportResults", { ...good.exportResults, title: "x".repeat(LIMITS.titleChars + 1) }).ok).toBe(false);
  });
  it.each(["..\\x.csv", "C:\\x.csv", "a/b.csv", "CON.csv", "x.csv.", "x.csv ", "a:b.csv", "", "a\u0000.csv", "x".repeat(101)])(
    "rejects file name %j",
    (suggestedName) => {
      expect(validateRequest("saveFile", { path: null, text: "x", suggestedName }).ok).toBe(false);
    },
  );
  it("rejects a bad delimiter and csv options on xlsx", () => {
    expect(validateRequest("exportResults", { ...good.exportResults, delimiter: "x" }).ok).toBe(false);
    expect(validateRequest("exportResults", { ...good.exportResults, bom: "yes" }).ok).toBe(false);
    expect(fails("exportResults", { ...good.exportResults, format: "xlsx" })).toMatch(/xlsx has no delimiter/);
    expect(validateRequest("exportResults", { resultId: "r", format: "xlsx", title: "a" }).ok).toBe(true);
    expect(validateRequest("exportResults", { ...good.exportResults, format: "pdf" }).ok).toBe(false);
  });
});

describe("file messages", () => {
  it("returns the canonical path", () => {
    const r = validateRequest("readFile", { path: "C:\\Users\\me\\.\\queries\\..\\a.sql" });
    expect(r.ok && r.value.path).toBe("C:\\Users\\me\\a.sql");
  });
  it.each(["relative.sql", "\\\\?\\C:\\x.sql", "\\\\server\\share\\a.sql", "C:\\a.sql:stream", "C:\\..\\..\\x", "C:\\CON", "", "C:\\a\u0000.sql", `C:\\${"x".repeat(LIMITS.pathChars)}`])(
    "refuses path %j",
    (path) => {
      expect(validateRequest("readFile", { path }).ok).toBe(false);
      expect(validateRequest("saveFile", { path, text: "x" }).ok).toBe(false);
    },
  );
  it("allows Save As with a null path and limits the text size", () => {
    expect(validateRequest("saveFile", { path: null, text: "" }).ok).toBe(true);
    expect(validateRequest("saveFile", { path: null, text: "x".repeat(LIMITS.fileTextChars + 1) }).ok).toBe(false);
    expect(validateRequest("saveFile", { path: null, text: 5 }).ok).toBe(false);
    expect(validateRequest("saveFile", { path: null, text: "x", suggestedName: "..\\a.sql" }).ok).toBe(false);
    expect(validateRequest("saveFile", { text: "x" }).ok).toBe(false);
  });
});

describe("session", () => {
  const s = (over: object) => ({ session: { ...good.saveSession.session, ...over } });
  it("canonicalises tab paths", () => {
    const r = validateRequest("saveSession", s({ tabs: [{ id: "t1", title: "x", filePath: "C:\\a\\..\\b.sql", environmentId: null }] }));
    expect(r.ok && r.value.session.tabs[0]?.filePath).toBe("C:\\b.sql");
  });
  it("accepts an empty session", () => {
    expect(validateRequest("saveSession", s({ tabs: [], activeTabId: null })).ok).toBe(true);
  });
  it.each([
    ["wrong version", { schemaVersion: 2 }],
    ["missing version", { schemaVersion: undefined }],
    ["active tab that does not exist", { activeTabId: "nope" }],
    ["repeated tab ids", { tabs: [{ id: "t1", title: "a", filePath: null, environmentId: null }, { id: "t1", title: "b", filePath: null, environmentId: null }] }],
    ["too many tabs", { tabs: Array.from({ length: LIMITS.maxTabs + 1 }, (_, i) => ({ id: `t${String(i)}`, title: "x", filePath: null, environmentId: null })), activeTabId: null }],
    ["tab with query text smuggled in", { tabs: [{ id: "t1", title: "a", filePath: null, environmentId: null, text: "select 1" }] }],
    ["tab with rows smuggled in", { tabs: [{ id: "t1", title: "a", filePath: null, environmentId: null, rows: [[1]] }] }],
    ["tabs not a list", { tabs: {} }],
    ["tab title too long", { tabs: [{ id: "t1", title: "x".repeat(121), filePath: null, environmentId: null }] }],
    ["bad tab path", { tabs: [{ id: "t1", title: "a", filePath: "..\\x", environmentId: null }] }],
  ])("rejects %s", (_n, over) => {
    expect(validateRequest("saveSession", s(over)).ok).toBe(false);
  });
  it("only accepts an empty object for getSession", () => {
    expect(validateRequest("getSession", {}).ok).toBe(true);
    expect(validateRequest("getSession", { a: 1 }).ok).toBe(false);
  });
});

describe("error messages", () => {
  it("name the field and never echo long values", () => {
    const longKey = "k".repeat(500);
    const msg = fails("cancelQuery", { [longKey]: 1 });
    expect(msg.length).toBeLessThan(120);
    expect(fails("runQuery", { ...good.runQuery, sql: "" })).toMatch(/^request\.sql /);
  });
});

describe("environment and password messages", () => {
  const env = good.saveEnvironment.environment;
  const save = (over: Record<string, unknown>) => ({ environment: { ...env, ...over } });

  it("accepts a new environment (no id) and a changed one (with id)", () => {
    expect(validateRequest("saveEnvironment", save({})).ok).toBe(true);
    expect(validateRequest("saveEnvironment", save({ id: "env-1" })).ok).toBe(true);
  });
  it.each([
    ["no type", { type: undefined }],
    ["unknown type", { type: "staging" }],
    ["http tenant", { tenantUrl: "http://tenant.example.com" }],
    ["tenant with credentials in the address", { tenantUrl: "https://user:pw@tenant.example.com" }],
    ["empty name", { name: "" }],
    ["empty user name", { username: "" }],
    ["a retired row limit field", { maxRows: 500 }],
    ["report path with the Shared Folders prefix", { reportPath: "/Shared Folders/Custom/Report.xdo" }],
    ["id with a space", { id: "a b" }],
  ])("rejects an environment with %s", (_n, over) => {
    expect(validateRequest("saveEnvironment", save(over)).ok).toBe(false);
  });
  it("refuses a password inside the environment settings", () => {
    expect(fails("saveEnvironment", save({ password: "x" }))).toMatch(/unexpected field "password"/);
  });
  it("accepts a password only on setPassword, with a length limit", () => {
    expect(validateRequest("setPassword", { environmentId: "env-1", password: "x".repeat(LIMITS.passwordChars) }).ok).toBe(true);
    expect(validateRequest("setPassword", { environmentId: "env-1", password: "" }).ok).toBe(false);
    expect(validateRequest("setPassword", { environmentId: "env-1", password: "x".repeat(LIMITS.passwordChars + 1) }).ok).toBe(false);
    expect(validateRequest("setPassword", { environmentId: "env-1", password: 12345 }).ok).toBe(false);
  });
  it("never echoes the password in a failure message", () => {
    const secret = "Sup3r-Secret-Value";
    const messages = [
      fails("setPassword", { environmentId: "bad id", password: secret }),
      fails("setPassword", { environmentId: "env-1", password: secret, extra: 1 }),
      fails("setPassword", { environmentId: "env-1", password: secret.repeat(100) }),
    ];
    for (const m of messages) expect(m).not.toContain(secret);
  });
});

describe("exportResults row selection", () => {
  const base = { resultId: "res1", format: "csv", title: "a" };
  it("accepts positions, including none", () => {
    expect(validateRequest("exportResults", { ...base, rowOrder: [0, 5, 2] }).ok).toBe(true);
    expect(validateRequest("exportResults", { ...base, rowOrder: [] }).ok).toBe(true);
  });
  it.each([
    ["a negative position", [-1]],
    ["a fraction", [1.5]],
    ["text", ["1"]],
    ["an unsafe integer", [2 ** 60]],
    ["NaN", [Number.NaN]],
    ["not a list", { 0: 1 }],
    ["too many", Array.from({ length: LIMITS.maxExportRows + 1 }, () => 0)],
  ])("rejects %s", (_n, rowOrder) => {
    expect(validateRequest("exportResults", { ...base, rowOrder }).ok).toBe(false);
  });
});

describe("file, workspace and autosave messages", () => {
  it("canonicalises and limits the paths in checkFiles", () => {
    const r = validateRequest("checkFiles", { paths: ["C:\\a\\.\\b.sql"] });
    expect(r.ok && r.value.paths).toEqual(["C:\\a\\b.sql"]);
    expect(validateRequest("checkFiles", { paths: [] }).ok).toBe(true);
    for (const paths of [["..\\x.sql"], [5], ["\\\\server\\share\\a.sql"], Array.from({ length: LIMITS.maxTabs + 1 }, () => "C:\\a.sql"), "C:\\a.sql"]) {
      expect(validateRequest("checkFiles", { paths }).ok).toBe(false);
    }
  });
  it("accepts a path or null for openFile, and nothing else", () => {
    expect(validateRequest("openFile", { path: null }).ok).toBe(true);
    expect(validateRequest("openFile", { path: "C:\\q\\a.sql" }).ok).toBe(true);
    expect(validateRequest("openFile", { path: "q\\a.sql" }).ok).toBe(false);
    expect(validateRequest("openFile", {}).ok).toBe(false);
  });
  it("takes no arguments for pinFolder and getWorkspace, and a folder path for unpinFolder", () => {
    expect(validateRequest("pinFolder", { path: "C:\\x" }).ok).toBe(false);
    expect(validateRequest("getWorkspace", { a: 1 }).ok).toBe(false);
    expect(validateRequest("unpinFolder", { path: "relative" }).ok).toBe(false);
  });
  it.each([
    ["an id with a path in it", { docId: "..\\evil", kind: "untitled", text: "x" }],
    ["an unknown kind", { docId: "t1", kind: "other", text: "x" }],
    ["text that is too long", { docId: "t1", kind: "edit", text: "x".repeat(LIMITS.fileTextChars + 1) }],
    ["no text", { docId: "t1", kind: "edit" }],
    ["a relative file path", { docId: "t1", kind: "edit", text: "x", filePath: "q\\a.sql" }],
    ["a network file path", { docId: "t1", kind: "edit", text: "x", filePath: "\\\\server\\share\\a.sql" }],
  ])("rejects autosave with %s", (_n, payload) => {
    expect(validateRequest("writeAutosave", payload).ok).toBe(false);
  });
  it("accepts the file that edits belong to, and takes only the known answers for readyToClose", () => {
    const edit = { docId: "t1", kind: "edit", text: "x", filePath: "C:\\q\\a.sql" };
    expect(validateRequest("writeAutosave", edit)).toEqual({ ok: true, value: edit });
    expect(validateRequest("readyToClose", { answer: "yes" }).ok).toBe(false);
    expect(validateRequest("readyToClose", {}).ok).toBe(false);
    expect(validateRequest("listAutosaves", { folder: "C:\\" }).ok).toBe(false);
  });
  it("accepts the overwrite flag on saveFile only as a boolean", () => {
    expect(validateRequest("saveFile", { path: "C:\\q\\a.sql", text: "x", overwriteExternal: true }).ok).toBe(true);
    expect(validateRequest("saveFile", { path: "C:\\q\\a.sql", text: "x", overwriteExternal: "yes" }).ok).toBe(false);
  });
});

describe("history requests", () => {
  it("refuses bad page sizes, offsets and ids", () => {
    expect(fails("getHistory", { limit: 0, offset: 0 })).toContain("limit");
    expect(fails("getHistory", { limit: 501, offset: 0 })).toContain("limit");
    expect(fails("getHistory", { limit: 10, offset: -1 })).toContain("offset");
    expect(fails("getHistory", { limit: 10, offset: 0, text: "x".repeat(201) })).toContain("text");
    expect(fails("deleteHistoryEntry", { id: 0 })).toContain("id");
    expect(fails("deleteHistoryEntry", { id: 1.5 })).toContain("id");
  });
  it("drops an empty search text", () => {
    const r = validateRequest("getHistory", { text: "", limit: 10, offset: 0 });
    expect(r.ok && "text" in r.value).toBe(false);
  });
  it("refuses bad settings", () => {
    expect(fails("saveHistorySettings", { settings: { enabled: "yes", maxEntries: 5, retentionDays: null } })).toContain("enabled");
    expect(fails("saveHistorySettings", { settings: { enabled: true, maxEntries: 0, retentionDays: null } })).toContain("maxEntries");
    expect(fails("saveHistorySettings", { settings: { enabled: true, maxEntries: 5, retentionDays: 0 } })).toContain("retentionDays");
    expect(fails("saveHistorySettings", { settings: { enabled: true, maxEntries: 5 } })).toContain("retentionDays");
    expect(fails("saveHistorySettings", { settings: { enabled: true, maxEntries: 5, retentionDays: null, extra: 1 } })).toContain("extra");
  });
});

describe("metadata requests", () => {
  it("refuses bad table names and ids", () => {
    expect(fails("getColumns", { requestId: "r", environmentId: "e", table: "A B" })).toContain("table");
    expect(fails("getColumns", { requestId: "r", environmentId: "e", table: "A'; DROP" })).toContain("table");
    expect(fails("getMetadata", { environmentId: "../x" })).toContain("environmentId");
  });
  it("refuses prefix settings that are not one clean entry per application", () => {
    const entry = (id: string, prefixes: unknown) => ({ id, prefixes });
    const four = (hcm: unknown) => [entry("hcm", hcm), entry("financials", []), entry("scm", []), entry("common", [])];
    for (const prefixes of [["per_"], ["PER_", "PER_"], ["1X"], ["A B"], [5], "PER_"]) {
      expect(validateRequest("saveMetadataSettings", { settings: { applications: four(prefixes) } }).ok).toBe(false);
    }
    expect(validateRequest("saveMetadataSettings", { settings: { applications: four([]) } }).ok).toBe(true);
    expect(validateRequest("saveMetadataSettings", { settings: { applications: four(["PER_"]).slice(0, 3) } }).ok).toBe(false);
    expect(validateRequest("saveMetadataSettings", { settings: { applications: [entry("financials", []), entry("hcm", []), entry("scm", []), entry("common", [])] } }).ok).toBe(false);
    expect(fails("saveMetadataSettings", { settings: { applications: four([]), extra: 1 } })).toContain("extra");
  });
  it("refuses an unknown application when loading", () => {
    expect(fails("refreshMetadata", { requestId: "r", environmentId: "e", applicationId: "payroll" })).toContain("applicationId");
    expect(fails("refreshMetadata", { requestId: "r", environmentId: "e" })).toContain("applicationId");
  });
  it("refuses extra fields when loading", () => {
    const base = { requestId: "r", environmentId: "e", applicationId: "hcm" };
    expect(validateRequest("refreshMetadata", base).ok).toBe(true);
    expect(fails("refreshMetadata", { ...base, columns: false })).toContain("columns");
  });
});

describe("Ask AI requests", () => {
  const good = { sql: "SELECT 1 FROM dual", error: null, schema: [{ table: "PER_X", columns: ["A", "B"] }] };
  it("accepts a query, an error and a few tables", () => {
    expect(validateRequest("buildQuestion", good).ok).toBe(true);
    expect(validateRequest("buildQuestion", { sql: "", error: "boom", schema: [] }).ok).toBe(true);
  });
  it("refuses anything else being sent along", () => {
    expect(fails("buildQuestion", { ...good, results: [["secret"]] })).toContain("results");
    expect(fails("buildQuestion", { ...good, tenantUrl: "https://x" })).toContain("tenantUrl");
    expect(fails("buildQuestion", { ...good, schema: [{ table: "PER_X", columns: [], rows: [] }] })).toContain("rows");
  });
  it("refuses bad table and column names, too many tables, and too-long text", () => {
    expect(fails("buildQuestion", { ...good, schema: [{ table: "A B", columns: [] }] })).toContain("table");
    expect(fails("buildQuestion", { ...good, schema: [{ table: "T", columns: [5] }] })).toContain("column");
    expect(fails("buildQuestion", { ...good, schema: Array.from({ length: 6 }, () => ({ table: "T", columns: [] })) })).toContain("schema");
    expect(fails("buildQuestion", { ...good, error: "x".repeat(2001) })).toContain("error");
    expect(fails("buildQuestion", { ...good, sql: "x".repeat(LIMITS.sqlChars + 1) })).toContain("sql");
  });
  it("takes only the question to open, never an address", () => {
    expect(validateRequest("askAssistant", { question: "Why?" }).ok).toBe(true);
    expect(fails("askAssistant", { question: "Why?", url: "https://evil.example" })).toContain("url");
    expect(fails("askAssistant", { question: "" })).toContain("question");
    expect(fails("askAssistant", { question: "x".repeat(LIMITS.questionChars + 1) })).toContain("question");
  });
  it("checks the preferences like the saved file does", () => {
    const base = { theme: "argon", followSystemTheme: false, interfaceSize: 100, editorFontSize: 13, editorFont: "consolas", tabKey: "spaces2", wordWrap: false, lineNumbers: true, indentGuides: true, formatIndent: 2, format: { keywordCase: "preserve", commaPosition: "end", logicalOperator: "before", indentStyle: "standard", denseOperators: false, useTabs: false, expressionWidth: 50 }, showToolbar: true, showWhitespace: false, newTabEnvironmentId: null, rowLimit: 50, timeoutSeconds: 60, startPanelHidden: false, panelWidth: 260, resultsHeight: 280, diagnosticsEnabled: true };
    const save = (over: Record<string, unknown>) => validateRequest("savePreferences", { preferences: { ...base, ...over } }).ok;
    expect(save({})).toBe(true);
    expect(save({ theme: "light", editorFontSize: 10, formatIndent: 4, newTabEnvironmentId: "env-1" })).toBe(true);
    expect(save({ followSystemTheme: true })).toBe(true);
    expect(save({ followSystemTheme: "yes" })).toBe(false);
    expect(save({ tabKey: "tab" })).toBe(true);
    expect(save({ tabKey: "spaces5" })).toBe(false);
    expect(save({ tabKey: 4 })).toBe(false);
    expect(save({ interfaceSize: 200 })).toBe(true);
    expect(save({ interfaceSize: 130 })).toBe(false);
    expect(save({ interfaceSize: "200" })).toBe(false);
    expect(save({ theme: "Blue Sky" })).toBe(false);
    expect(save({ editorFontSize: 9 })).toBe(false);
    expect(save({ editorFontSize: 25 })).toBe(false);
    expect(save({ editorFontSize: 13.5 })).toBe(false);
    expect(save({ formatIndent: 3 })).toBe(false);
    expect(save({ rowLimit: 0 })).toBe(false);
    expect(save({ rowLimit: 1_000_001 })).toBe(false);
    expect(save({ timeoutSeconds: 0 })).toBe(false);
    expect(save({ timeoutSeconds: 3601 })).toBe(false);
    expect(save({ timeoutSeconds: 1.5 })).toBe(false);
    expect(save({ panelWidth: 100 })).toBe(false);
    expect(save({ resultsHeight: 5000 })).toBe(false);
    expect(save({ diagnosticsEnabled: "yes" })).toBe(false);
    expect(save({ rowLimit: 1, timeoutSeconds: 3600, panelWidth: 600, resultsHeight: 80 })).toBe(true);
    expect(save({ format: { ...base.format, keywordCase: "shout" } })).toBe(false);
    expect(save({ format: { ...base.format, expressionWidth: 70 } })).toBe(false);
    expect(save({ format: { ...base.format, extra: 1 } })).toBe(false);
    expect(save({ format: "upper" })).toBe(false);
    expect(save({ showToolbar: "yes" })).toBe(false);
    expect(save({ editorFont: "comic" })).toBe(false);
    expect(save({ wordWrap: "yes" })).toBe(false);
    expect(save({ newTabEnvironmentId: "..\\evil" })).toBe(false);
    expect(validateRequest("savePreferences", { preferences: { ...base, extra: 1 } }).ok).toBe(false);
  });
  it("checks the provider settings like the saved file does", () => {
    const save = (settings: unknown) => validateRequest("saveAssistantSettings", { settings }).ok;
    expect(save({ providerId: "gemini", customUrl: null, acknowledged: true })).toBe(true);
    expect(save({ providerId: "custom", customUrl: "https://example.com/?q={q}", acknowledged: false })).toBe(true);
    expect(save({ providerId: "custom", customUrl: "javascript:alert({q})", acknowledged: false })).toBe(false);
    expect(save({ providerId: "custom", customUrl: "http://example.com/?q={q}", acknowledged: false })).toBe(false);
    expect(save({ providerId: "nope", customUrl: null, acknowledged: false })).toBe(false);
    expect(save({ providerId: "claude", customUrl: "https://example.com/?q={q}", acknowledged: false })).toBe(false);
  });
});

describe("theme messages", () => {
  it("checks the window colours", () => {
    expect(validateRequest("applyWindowColours", { titleBar: "#1F1F1F", symbols: "#FFFFFF" }).ok).toBe(true);
    expect(validateRequest("applyWindowColours", { titleBar: "url(x)", symbols: "#FFFFFF" }).ok).toBe(false);
    expect(validateRequest("applyWindowColours", { titleBar: "#1F1F1F" }).ok).toBe(false);
  });
  it("takes no fields to list themes", () => {
    expect(validateRequest("listThemes", { extra: 1 }).ok).toBe(false);
  });
  it("takes only a theme ID to delete, never a path", () => {
    expect(validateRequest("deleteTheme", { id: "mine" }).ok).toBe(true);
    for (const id of ["..\\mine", "a/b", "mine.json", "", 1]) expect(validateRequest("deleteTheme", { id }).ok).toBe(false);
  });
  it("takes only on or off to watch the themes folder", () => {
    expect(validateRequest("watchThemes", { on: false }).ok).toBe(true);
    expect(validateRequest("watchThemes", { on: "yes" }).ok).toBe(false);
    expect(validateRequest("watchThemes", { on: true, folder: "C:\\" }).ok).toBe(false);
  });
});

describe("runQuery limits for one run", () => {
  const base = { requestId: "r1", environmentId: "env-dev", tabId: "tab-1", sql: "select 1 from dual", binds: {} };
  const ok = (over: Record<string, unknown>) => validateRequest("runQuery", { ...base, ...over }).ok;
  it("accepts a row limit and timeout inside the allowed ranges, or neither", () => {
    expect(ok({})).toBe(true);
    expect(ok({ rowLimit: 1, timeoutSeconds: 1 })).toBe(true);
    expect(ok({ rowLimit: 1_000_000, timeoutSeconds: 3600 })).toBe(true);
  });
  it.each([
    ["row limit zero", { rowLimit: 0 }],
    ["row limit above the maximum", { rowLimit: 1_000_001 }],
    ["fractional row limit", { rowLimit: 2.5 }],
    ["row limit as text", { rowLimit: "50" }],
    ["row limit null", { rowLimit: null }],
    ["timeout zero", { timeoutSeconds: 0 }],
    ["timeout above an hour", { timeoutSeconds: 3601 }],
    ["fractional timeout", { timeoutSeconds: 1.5 }],
  ])("rejects %s", (_n, over) => {
    expect(ok(over)).toBe(false);
  });
});

describe("session: cursor and scroll", () => {
  const tab = (view: unknown) => ({ session: { schemaVersion: 1, activeTabId: "t1", tabs: [{ id: "t1", title: "x", filePath: null, environmentId: null, ...(view === undefined ? {} : { view }) }] } });
  it("accepts a tab with a cursor and scroll position, or without one", () => {
    expect(validateRequest("saveSession", tab({ line: 12, column: 4, scrollTop: 300 })).ok).toBe(true);
    expect(validateRequest("saveSession", tab(undefined)).ok).toBe(true);
  });
  it.each([
    ["line zero", { line: 0, column: 1, scrollTop: 0 }],
    ["negative scroll", { line: 1, column: 1, scrollTop: -1 }],
    ["fractional column", { line: 1, column: 1.5, scrollTop: 0 }],
    ["text for a number", { line: "1", column: 1, scrollTop: 0 }],
    ["a missing field", { line: 1, column: 1 }],
    ["an extra field", { line: 1, column: 1, scrollTop: 0, text: "select 1" }],
    ["too large", { line: 1, column: 1, scrollTop: 1e12 }],
    ["not an object", 5],
    ["null", null],
  ])("rejects %s", (_n, view) => {
    expect(validateRequest("saveSession", tab(view)).ok).toBe(false);
  });
});

describe("openGuide", () => {
  it("takes only the name of a known guide", () => {
    for (const guide of ["user_guide", "bi_publisher_setup"]) expect(validateRequest("openGuide", { guide }).ok).toBe(true);
    for (const guide of ["", "readme", "https://example.com", "__proto__", "toString", 1, null, ["user_guide"]]) {
      expect(validateRequest("openGuide", { guide }).ok).toBe(false);
    }
    expect(fails("openGuide", {})).toMatch(/is required/);
  });
  it("refuses an address from the window", () => {
    expect(fails("openGuide", { guide: "user_guide", url: "https://example.com" })).toMatch(/unexpected field/);
  });
});
