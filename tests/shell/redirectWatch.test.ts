import { describe, expect, it } from "vitest";
import { createRedirectWatch, MARK_HEADER } from "../../src/shell/redirectWatch";

const REPORT = "https://tenant.example.com/xmlpserver/Custom/Report.xdo";
function make() {
  let n = 0;
  const watch = createRedirectWatch(() => `m${String((n += 1))}`);
  const redirect = (id: number, to: string): void => { watch.received({ id, method: "POST", url: REPORT, statusCode: 302, responseHeaders: { Location: [to] } }); };
  return { watch, redirect };
}

describe("redirect watch", () => {
  it("keeps two requests to the same address apart, in any order of the answers", () => {
    const { watch, redirect } = make();
    const first = watch.track();
    const second = watch.track();
    watch.beforeSend({ id: 1, requestHeaders: first.headers });
    watch.beforeSend({ id: 2, requestHeaders: second.headers });
    redirect(2, "/xmlpserver/viewer/oom.jsp");
    expect(first.target()).toBeUndefined();
    redirect(1, "/xmlpserver/deny.jsp");
    expect(first.target()).toBe("https://tenant.example.com/xmlpserver/deny.jsp");
    expect(second.target()).toBe("https://tenant.example.com/xmlpserver/viewer/oom.jsp");
  });
  it("leaves nothing of a stopped request for the next one", () => {
    const { watch, redirect } = make();
    const stopped = watch.track();
    watch.beforeSend({ id: 1, requestHeaders: stopped.headers });
    stopped.done();
    redirect(1, "/xmlpserver/viewer/oom.jsp");
    const next = watch.track();
    watch.beforeSend({ id: 2, requestHeaders: next.headers });
    expect([stopped.target(), next.target()]).toEqual([undefined, undefined]);
  });
  it("takes the mark off before the request leaves, and changes nothing else", () => {
    const { watch } = make();
    const { headers } = watch.track();
    expect(watch.beforeSend({ id: 1, requestHeaders: { Cookie: "c", ...headers } })).toEqual({ Cookie: "c" });
    expect(watch.beforeSend({ id: 1, requestHeaders: { [MARK_HEADER.toLowerCase()]: "x", A: "b" } })).toEqual({ A: "b" });
    expect(watch.beforeSend({ id: 1, requestHeaders: { A: "b" } })).toBeNull();
  });
  it("ignores a mark that it did not give", () => {
    const { watch, redirect } = make();
    const request = watch.track();
    watch.beforeSend({ id: 9, requestHeaders: { [MARK_HEADER]: "made-up" } });
    redirect(9, "/xmlpserver/deny.jsp");
    expect(request.target()).toBeUndefined();
  });
});
