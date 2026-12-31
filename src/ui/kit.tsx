// Small shared pieces: avatars, icons, buttons, bottom sheet, router.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { GuestRow } from '../lib/types';
import { colorOf } from './dishView';

// ---------- Router (pathname only; Cloudflare Pages serves index.html for every path) ----------

export function navigate(path: string, replace = false) {
  if (replace) history.replaceState(null, '', path);
  else history.pushState(null, '', path);
  window.dispatchEvent(new Event('ott:navigate'));
}

export function usePath() {
  const [path, setPath] = useState(() => window.location.pathname + window.location.search);
  useEffect(() => {
    const on = () => setPath(window.location.pathname + window.location.search);
    window.addEventListener('popstate', on);
    window.addEventListener('ott:navigate', on);
    return () => { window.removeEventListener('popstate', on); window.removeEventListener('ott:navigate', on); };
  }, []);
  return path;
}

// ---------- Avatars ----------

export function Avatar({ guest, size = 22, ring = '#fff', overlap = false }: { guest: Pick<GuestRow, 'initials' | 'join_order'>; size?: number; ring?: string; overlap?: boolean }) {
  const c = colorOf(guest);
  return (
    <span
      className="avatar"
      aria-hidden="true"
      style={{ width: size, height: size, background: c.bg, color: c.fg, borderColor: ring, fontSize: Math.round(size * (guest.initials.length > 2 ? 0.34 : 0.42)), marginLeft: overlap ? -5 : 0 }}
    >
      {guest.initials}
    </span>
  );
}

export function AvatarStack({ guests, size = 22, ring = '#fff', max = 4 }: { guests: GuestRow[]; size?: number; ring?: string; max?: number }) {
  const shown = guests.slice(0, max);
  return (
    <span className="avatar-stack">
      {shown.map((g, i) => <Avatar key={g.id} guest={g} size={size} ring={ring} overlap={i > 0} />)}
      {guests.length > max && <span className="avatar more" style={{ width: size, height: size, borderColor: ring, marginLeft: -5 }}>+{guests.length - max}</span>}
    </span>
  );
}

// ---------- Icons (stroke, decorative) ----------

const PATHS: Record<string, ReactNode> = {
  plus: <path d="M12 5v14M5 12h14" />,
  x: <path d="M6 6l12 12M18 6L6 18" />,
  back: <path d="M15 5l-7 7 7 7" />,
  copy: <><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h8" /></>,
  share: <path d="M12 3v12M7 8l5-5 5 5M5 14v6h14v-6" />,
  pencil: <path d="M4 20h4L19 9l-4-4L4 16z" />,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  check: <path d="M5 12.5l4.5 4.5L19 7" />,
  receipt: <><path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z" /><path d="M9 8h6M9 12h6" /></>,
  crown: <path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z" />,
  lock: <><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>,
  minus: <path d="M5 12h14" />,
  alert: <><circle cx="12" cy="12" r="9" /><path d="M12 7v6M12 16.5v.5" /></>,
};

export function Icon({ name, size = 18 }: { name: keyof typeof PATHS; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      {PATHS[name]}
    </svg>
  );
}

// ---------- Bottom sheet ----------

export function Sheet({ onClose, children, label }: { onClose: () => void; children: ReactNode; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  // Runs once: focus the first control, Escape closes, focus returns on close.
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('input, button:not(.backdrop)')?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); prev?.focus(); };
  }, []);
  return (
    <div className="sheet-layer">
      <button className="backdrop" aria-label="Close" tabIndex={-1} onClick={onClose} />
      <div className="sheet" role="dialog" aria-modal="true" aria-label={label} ref={ref}>
        <span className="handle" aria-hidden="true" />
        {children}
      </div>
    </div>
  );
}

// ---------- Toast ----------

export function useToast() {
  const [t, setT] = useState<{ msg: string; action?: { label: string; onClick: () => void } } | null>(null);
  useEffect(() => {
    if (!t) return;
    const timer = setTimeout(() => setT(null), t.action ? 5000 : 2600);
    return () => clearTimeout(timer);
  }, [t]);
  const node = t ? (
    <div className="toast" role="status">
      <span>{t.msg}</span>
      {t.action && <button className="toast-action" onClick={() => { t.action!.onClick(); setT(null); }}>{t.action.label}</button>}
    </div>
  ) : null;
  return { show: (msg: string | null, action?: { label: string; onClick: () => void }) => setT(msg ? { msg, action } : null), node };
}

/** Our own messages pass through; database and network errors become plain copy (the original goes to the console). */
export const errorText = (e: unknown) => {
  const msg = e instanceof Error ? e.message : '';
  const ours = /^(This table|The list|Add the receipt|Someone still|Pick |Add a crown|Everyone needs|You can only|Only the card-holder|Sign in first|Not at this table)/;
  if (ours.test(msg)) return msg;
  if (msg) console.error(msg);
  if (/fetch|network|Failed to/i.test(msg)) return 'Can’t reach the table. Check your connection and try again.';
  return 'Something went wrong on our side. Try again in a moment.';
};
