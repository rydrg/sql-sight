import { describe, expect, it } from "vitest";
import { isAfterSignIn, judgeSignInUrl, queryRedirect, tenantHost, sameServer } from "../../../src/core/sso/hosts";

describe("tenantHost", () => {
  it("is the lower-case host of an https address", () => {
    expect(tenantHost("https://Tenant.Example.com/path")).toBe("tenant.example.com");
  });
  it("is null for other addresses", () => {
    expect(tenantHost("http://tenant.example.com")).toBeNull();
    expect(tenantHost("nonsense")).toBeNull();
  });
});

describe("judgeSignInUrl", () => {
  it("allows the tenant and the identity provider it redirects to, over https", () => {
    expect(judgeSignInUrl("https://tenant.example.com/xmlpserver/").allowed).toBe(true);
    expect(judgeSignInUrl("https://login.example.com/oauth2/v1/authorize?x=1").allowed).toBe(true);
  });
  it.each([
    ["http", "http://tenant.example.com/"],
    ["a file address", "file:///C:/Windows/win.ini"],
    ["a script address", "javascript:alert(1)"],
    ["a data address", "data:text/html,hi"],
    ["a user name in the address", "https://user:pw@tenant.example.com/"],
    ["another port", "https://tenant.example.com:8443/"],
    ["garbage", "not a url"],
    ["an empty address", ""],
  ])("refuses %s", (_label, url) => {
    expect(judgeSignInUrl(url).allowed).toBe(false);
  });
  it("names the host it refused, and nothing when the address is unreadable", () => {
    expect(judgeSignInUrl("http://plain.example.net/")).toEqual({ allowed: false, refusedHost: "plain.example.net" });
    expect(judgeSignInUrl("garbage")).toEqual({ allowed: false, refusedHost: null });
  });
});

describe("sameServer", () => {
  it("ignores the path, letter case, spaces and the default port", () => {
    expect(sameServer("https://tenant.example.com", " https://TENANT.example.com:443/xmlpserver ")).toBe(true);
  });
  it.each(["https://other.example.com", "https://tenant.example.com:8443", "http://tenant.example.com", "https://tenant.example.com.evil.example", "", "not an address"])("tells %j apart", (other) => {
    expect(sameServer("https://tenant.example.com", other)).toBe(false);
  });
  it("never matches two unreadable addresses", () => {
    expect(sameServer("x", "x")).toBe(false);
  });
});

describe("a page after signing in", () => {
  it.each([
    ["https://tenant.example.com/xmlpserver/servlet/home", true],
    ["https://TENANT.example.com/fscmUI/faces/FuseWelcome", true],
    ["https://tenant.example.com/xmlpserver/login.jsp", false],
    ["https://tenant.example.com/oam/server/sign-in", false],
    ["https://tenant.example.com/cloudgate/v1/oauth2/callback", false],
    ["https://idp.example.com/home", false],
    ["", false],
  ])("%s: %s", (url, wanted) => {
    expect(isAfterSignIn(url, "tenant.example.com")).toBe(wanted);
  });
});

describe("queryRedirect", () => {
  const URL_OF_QUERY = "https://tenant.example.com/xmlpserver/services/rest/v1/reports/x/run";
  const answer = { method: "POST", url: URL_OF_QUERY, statusCode: 302, responseHeaders: { Location: ["https://login.example.com/oauth2"] } };
  it("is where the redirect of a query points, with any case of the header name", () => {
    expect(queryRedirect(answer)).toBe("https://login.example.com/oauth2");
    expect(queryRedirect({ ...answer, responseHeaders: { location: ["/xmlpserver/login.jsp"] } })).toBe("https://tenant.example.com/xmlpserver/login.jsp");
  });
  it.each([
    ["a page of the sign-in window", { method: "GET" }],
    ["an address outside BI Publisher", { url: "https://login.example.com/oauth2/token" }],
    ["an answer that is no redirect", { statusCode: 200 }],
    ["an error", { statusCode: 400 }],
    ["a redirect with no address", { responseHeaders: {} }],
    ["an answer with no headers", { responseHeaders: undefined }],
    ["an address that cannot be read", { responseHeaders: { Location: ["https://"] } }],
  ])("is null for %s", (_name, over) => {
    expect(queryRedirect({ ...answer, ...over })).toBeNull();
  });
});
