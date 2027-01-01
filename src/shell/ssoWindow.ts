/**
 * The browser sign-in window. It shows the organisation's own login pages, so it is
 * treated as remote content: its own in-memory session, no preload and no bridge to the
 * app, sandbox on, no pop-ups, no downloads, no permissions, and navigation only over https
 * (the tenant sends the person on to the identity provider; the host shown is in the title).
 */

import { randomUUID } from "node:crypto";
import { BrowserWindow, session } from "electron";
import { buildEndpointUrl } from "../core/bip/request";
import { addressShape, NO_DIAGNOSTICS } from "../core/diagnostics/log";
import type { DiagnosticSink } from "../core/diagnostics/log";
import { isAfterSignIn, isFrameAllowed, judgeSignInUrl, tenantHost } from "../core/sso/hosts";
import { createRedirectWatch } from "./redirectWatch";
import type { TrackedRequest } from "./redirectWatch";
import type { SignInOutcome, SignInTarget } from "./ssoSessions";

/** The BI Publisher home page: it asks for a login, and the person lands on it again after signing in. */
function startUrl(tenantUrl: string): string | null {
  const endpoint = buildEndpointUrl(tenantUrl);
  return endpoint.ok ? `${new URL(endpoint.url).origin}/xmlpserver/` : null;
}

const LOAD_FAILED = "The sign-in page did not open. Check the tenant address and the network.";

/**
 * Notes where the redirects of a sign-in session's requests point, so that "access denied" can be told
 * from "sign in again". Only queries count, not the pages of the sign-in window, whose addresses can carry codes.
 */
export function watchRedirects(partition: string): () => TrackedRequest {
  const watch = createRedirectWatch(randomUUID);
  const { webRequest } = session.fromPartition(partition);
  webRequest.onBeforeSendHeaders((details, proceed) => {
    const requestHeaders = watch.beforeSend(details);
    proceed(requestHeaders === null ? {} : { requestHeaders });
  });
  // Not onBeforeRedirect: that can come after the request has already failed. The request waits for this one.
  webRequest.onHeadersReceived((details, proceed) => {
    watch.received(details);
    proceed({});
  });
  return () => watch.track();
}

/** Every cookie, cache entry, permission and remembered login of a sign-in session is thrown away. */
export async function clearSignInSession(partition: string): Promise<void> {
  const ses = session.fromPartition(partition);
  await ses.clearStorageData();
  await ses.clearCache();
  await ses.clearAuthCache();
  ses.webRequest.onBeforeSendHeaders(null);
  ses.webRequest.onHeadersReceived(null);
}

export function createSignInOpener(
  getParent: () => BrowserWindow | null,
  log: DiagnosticSink = NO_DIAGNOSTICS,
): (target: SignInTarget, partition: string, resumed: boolean) => Promise<SignInOutcome> {
  return (target, partition, resumed) =>
    new Promise<SignInOutcome>((resolve) => {
      const start = startUrl(target.tenantUrl);
      const tenant = tenantHost(target.tenantUrl);
      if (start === null || tenant === null) {
        resolve({ ok: false, kind: "failed", message: "The tenant address is not correct." });
        return;
      }
      log("signin.open", { tenantHost: tenant, start: addressShape(start), resumed });
      const ses = session.fromPartition(partition);
      ses.setPermissionRequestHandler((_contents, _permission, callback) => {
        callback(false);
      });
      ses.setPermissionCheckHandler(() => false);
      const refuseDownload = (event: { preventDefault(): void }): void => {
        event.preventDefault();
      };
      ses.on("will-download", refuseDownload);

      const parent = getParent();
      const win = new BrowserWindow({
        width: 920,
        height: 760,
        title: "Sign in",
        ...(parent === null ? {} : { parent, modal: true }),
        autoHideMenuBar: true,
        webPreferences: {
          partition,
          contextIsolation: true,
          sandbox: true,
          nodeIntegration: false,
          webSecurity: true,
          allowRunningInsecureContent: false,
          spellcheck: false,
          devTools: false,
          // No preload: the remote page gets no bridge to SQL Sight.
        },
      });

      // Signed in once the identity provider has sent the person back to BI Publisher on the tenant.
      let leftTenant = false;
      let finished = false;
      /** The page on the screen. */
      let shown = "";
      const finish = (outcome: SignInOutcome): void => {
        if (finished) return;
        finished = true;
        log("signin.finish", outcome.ok ? { ok: true, leftTenant } : { ok: false, kind: outcome.kind, message: outcome.message, leftTenant });
        resolve(outcome);
        if (!win.isDestroyed()) win.close();
      };
      const hopOf = (url: string): { readonly address: string; readonly sameAsTenant: boolean } => {
        try {
          return { address: addressShape(url), sameAsTenant: new URL(url).hostname.toLowerCase() === tenant };
        } catch {
          return { address: "unreadable", sameAsTenant: false };
        }
      };
      const guard = (event: { preventDefault(): void }, url: string, kind: string): void => {
        const verdict = judgeSignInUrl(url, target.tenantUrl);
        log(`signin.${kind}`, { ...hopOf(url), allowed: verdict.allowed });
        if (!verdict.allowed) {
          event.preventDefault();
          finish({
            ok: false,
            kind: "blocked",
            message:
              verdict.refusedHost === null
                ? "The sign-in page tried to open an address that is not allowed."
                : `The sign-in tried to go to ${verdict.refusedHost}, which is not a secure (https) address on the usual port, so it was stopped.`,
          });
          return;
        }
        if (!hopOf(url).sameAsTenant) leftTenant = true;
      };
      win.webContents.on("will-navigate", (event, url) => {
        guard(event, url, "navigate");
      });
      // A frame inside the page is not the sign-in itself: a bad address there is stopped, and the sign-in goes on.
      const guardFrame = (event: { preventDefault(): void }, url: string): void => {
        if (isFrameAllowed(url, target.tenantUrl)) return;
        log("signin.frame-refused", hopOf(url));
        event.preventDefault();
      };
      win.webContents.on("will-redirect", (event) => {
        if (event.isMainFrame) guard(event, event.url, "redirect");
        else guardFrame(event, event.url);
      });
      win.webContents.on("will-frame-navigate", (event) => {
        // "will-navigate" has the page itself.
        if (!event.isMainFrame) guardFrame(event, event.url);
      });
      // A certificate the system does not trust is refused (TLS checking is never turned off); the log says it happened.
      win.webContents.on("certificate-error", (_event, url, error) => {
        log("signin.certificate-error", { ...hopOf(url), error });
      });
      win.on("page-title-updated", (event) => {
        event.preventDefault();
      });
      win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
      win.webContents.on("will-attach-webview", (event) => {
        event.preventDefault();
      });
      win.webContents.on("did-navigate", (_event, url) => {
        try {
          const u = new URL(url);
          shown = url;
          log("signin.loaded", { ...hopOf(url), leftTenant });
          win.setTitle(`Sign in - ${u.hostname}`);
          // A resumed session can still be good: then BI Publisher opens with no login page in between.
          if (isAfterSignIn(url, tenant) && (leftTenant || resumed) && u.pathname.startsWith("/xmlpserver")) finish({ ok: true });
        } catch {
          // An unreadable address is ignored; the guard has already judged it.
        }
      });
      win.webContents.on("did-fail-load", (_event, code, text, url, isMainFrame) => {
        log("signin.load-failed", { code, description: text, isMainFrame, ...hopOf(url) });
        // -3 means a navigation was replaced by another one (a redirect), which is normal.
        if (isMainFrame && code !== -3) finish({ ok: false, kind: "failed", message: LOAD_FAILED });
      });
      // Closing the window by hand means "I am done" on a page of the tenant, and "never mind" on a login page.
      win.on("closed", () => {
        ses.off("will-download", refuseDownload);
        finish(isAfterSignIn(shown, tenant) ? { ok: true } : { ok: false, kind: "cancelled", message: "The sign-in window was closed before the sign-in ended." });
      });
      void win.loadURL(start).catch(() => undefined);
    });
}
