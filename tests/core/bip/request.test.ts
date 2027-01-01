import { describe, expect, it } from "vitest";
import { basicAuthHeader, buildEndpointUrl, buildRunReportRequest, buildWssRequest, escapeXml, pathPartProblem, validateReportPath } from "../../../src/core/bip/request";
import { decodeBase64Utf8 } from "../../../src/core/util/base64";

const base = { reportPath: "/Custom/Test/Report.xdo", sql: "select 1 from dual", username: "user.one", password: "pa<ss>&'\"word" };

describe("buildEndpointUrl", () => {
  it("builds the v11 service URL from the tenant origin", () => {
    expect(buildEndpointUrl("https://tenant.example.com/some/path?x=1")).toEqual({ ok: true, url: "https://tenant.example.com/xmlpserver/services/PublicReportService_v11" });
    expect(buildEndpointUrl("https://tenant.example.com:11431/")).toEqual({ ok: true, url: "https://tenant.example.com:11431/xmlpserver/services/PublicReportService_v11" });
  });

  it("rejects http, other schemes, credentials in the URL and garbage", () => {
    for (const bad of ["http://tenant.example.com", "ftp://tenant.example.com", "https://u:p@tenant.example.com", "not a url", "", "javascript:alert(1)"]) {
      const r = buildEndpointUrl(bad);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.kind).toBe("config");
    }
  });
});

describe("validateReportPath", () => {
  it("accepts a normal path", () => {
    expect(validateReportPath("/Custom/SQLInsight/Report.xdo")).toBeNull();
  });

  it("rejects the /Shared Folders prefix, relative paths, empty and control characters", () => {
    for (const bad of ["/Shared Folders/Custom/R.xdo", "/shared folders/x", "Custom/R.xdo", "", "/a\u0000b", `/${"a".repeat(600)}`]) {
      expect(validateReportPath(bad)?.kind).toBe("config");
    }
  });
});

describe("pathPartProblem", () => {
  const BAD = ["/Custom/../R.xdo", "/Custom/./R.xdo", "/Custom//R.xdo", "/Custom/", "/Custom\\..\\R.xdo", "/Custom/a\nb.xdo"];
  it("accepts plain names, also with dots, spaces and a personal folder", () => {
    for (const good of ["/Custom/SQL Sight/Report.xdo", "/~first.last@example.com/a..b/R.xdo"]) expect(pathPartProblem(good)).toBeNull();
  });
  it("refuses a path that could lead to another place, with each sign-in method", () => {
    for (const path of BAD) {
      expect(pathPartProblem(path)?.kind).toBe("config");
      expect(buildRunReportRequest({ ...base, reportPath: path }).ok).toBe(false);
      expect(buildWssRequest("https://tenant.example.com", path, base.sql).ok).toBe(false);
    }
  });
});

describe("buildRunReportRequest", () => {
  it("carries the SQL only as base64 in the query1 parameter", () => {
    const r = buildRunReportRequest(base);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.body).not.toContain("select 1 from dual");
    const m = /<pub:name>query1<\/pub:name><pub:values><pub:item>([^<]+)<\/pub:item>/.exec(r.body);
    expect(m).not.toBeNull();
    expect(decodeBase64Utf8(m?.[1] ?? "")).toBe("select 1 from dual");
  });

  it("escapes credentials and the report path so they cannot break out of the XML", () => {
    const r = buildRunReportRequest({ ...base, username: "a</pub:userID><x/>", reportPath: "/a&b<c>.xdo" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.body).toContain("<pub:userID>a&lt;/pub:userID&gt;&lt;x/&gt;</pub:userID>");
    expect(r.body).toContain("<pub:reportAbsolutePath>/a&amp;b&lt;c&gt;.xdo</pub:reportAbsolutePath>");
    expect(r.body).toContain("<pub:password>pa&lt;ss&gt;&amp;&apos;&quot;word</pub:password>");
    expect(r.body).not.toContain("<x/>");
  });

  it("is well-formed with hostile SQL (quotes, markup, CDATA end)", () => {
    const r = buildRunReportRequest({ ...base, sql: "select ']]><evil/>' from dual" });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.body).not.toContain("evil");
  });

  it("rejects missing credentials, characters XML cannot carry, and bad paths", () => {
    expect(buildRunReportRequest({ ...base, username: "" }).ok).toBe(false);
    expect(buildRunReportRequest({ ...base, password: "" }).ok).toBe(false);
    expect(buildRunReportRequest({ ...base, password: "a\u0000b" }).ok).toBe(false);
    expect(buildRunReportRequest({ ...base, username: "a\u0001b" }).ok).toBe(false);
    expect(buildRunReportRequest({ ...base, reportPath: "/Shared Folders/x" }).ok).toBe(false);
  });
});

describe("helpers", () => {
  it("escapeXml covers the five special characters", () => {
    expect(escapeXml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&apos;");
  });

  it("basicAuthHeader encodes user:password as UTF-8 base64", () => {
    expect(basicAuthHeader("user", "pass")).toBe("Basic dXNlcjpwYXNz");
    expect(basicAuthHeader("us\u00e9r", "p\u00e4ss")).toBe(`Basic ${btoa("us\u00c3\u00a9r:p\u00c3\u00a4ss")}`);
  });
});
