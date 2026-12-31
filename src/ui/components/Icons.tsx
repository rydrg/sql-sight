/** Small line icons drawn inline, so the page loads nothing from outside. */
const BASE = { width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

export function CodeIcon() {
  return (
    <svg {...BASE}>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="m10 9-3 3 3 3M14 9l3 3-3 3" />
    </svg>
  );
}

export function DatabaseIcon() {
  return (
    <svg {...BASE}>
      <ellipse cx="12" cy="6" rx="8" ry="3" />
      <path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" />
    </svg>
  );
}

export function GearIcon() {
  return (
    <svg {...BASE}>
      <path d="M11.83 4.60L12.98 2.45L14.75 2.80L14.99 5.23L17.11 6.65L19.44 5.94L20.45 7.44L18.90 9.33L19.40 11.83L21.55 12.98L21.20 14.75L18.77 14.99L17.35 17.11L18.06 19.44L16.56 20.45L14.67 18.90L12.17 19.40L11.02 21.55L9.25 21.20L9.01 18.77L6.89 17.35L4.56 18.06L3.55 16.56L5.10 14.67L4.60 12.17L2.45 11.02L2.80 9.25L5.23 9.01L6.65 6.89L5.94 4.56L7.44 3.55L9.33 5.10Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

/** The app mark: a square with query lines. */
export function AppMark({ size = 26 }: { readonly size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
      <rect x="2" y="2" width="24" height="24" rx="6" fill="#1f2d4f" stroke="#7aa2ff" strokeWidth="1.5" />
      <path d="M8 9h12" stroke="#7aa2ff" strokeWidth="2" strokeLinecap="round" />
      <path d="M8 14h12" stroke="#5ee0b0" strokeWidth="2" strokeLinecap="round" />
      <path d="M8 19h8" stroke="#ffb454" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function Chevron({ open }: { readonly open: boolean }) {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ transform: open ? "rotate(90deg)" : "none" }}>
      <path d="m4 2 4 4-4 4" />
    </svg>
  );
}

export function CollapseIcon({ open }: { readonly open: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 3v10" />
      <path d={open ? "M13 8H6m3-3L6 8l3 3" : "M5 8h7M9 5l3 3-3 3"} />
    </svg>
  );
}

/** A small padlock, for things that are never sent or changed. */
export function LockIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </svg>
  );
}

/** A large quiet icon for an empty page. */
export function EmptyIcon({ kind }: { readonly kind: "server" | "table" }) {
  return (
    <svg className="empty-icon" width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {kind === "server" ? (
        <>
          <rect x="3" y="4" width="18" height="6" rx="2" />
          <rect x="3" y="14" width="18" height="6" rx="2" />
          <path d="M7 7h.01M7 17h.01" />
        </>
      ) : (
        <>
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <path d="M3 10h18M9 10v9" />
        </>
      )}
    </svg>
  );
}
