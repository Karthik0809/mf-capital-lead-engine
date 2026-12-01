'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

export function useApi<T>(url: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    if (!url) return;
    setLoading(true);
    try {
      const r = await fetch(url, { cache: 'no-store' });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || r.statusText);
      setData(j);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, ...deps]);
  useEffect(() => {
    load();
  }, [load]);
  return { data, error, loading, reload: load, setData };
}

export async function post<T = unknown>(url: string, body: unknown = {}): Promise<T> {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j as T;
}

let toastSetter: ((s: string | null) => void) | null = null;
export function toast(msg: string) {
  toastSetter?.(msg);
}
export function Toaster() {
  const [msg, setMsg] = useState<string | null>(null);
  const t = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    toastSetter = (m) => {
      setMsg(m);
      clearTimeout(t.current);
      t.current = setTimeout(() => setMsg(null), 4200);
    };
    return () => {
      toastSetter = null;
    };
  }, []);
  return msg ? <div className="toast">{msg}</div> : null;
}

export const money = (n?: number | null) => (n == null || Number.isNaN(n) ? '—' : '$' + Math.round(n).toLocaleString('en-US'));
export const kmoney = (n?: number | null) => (n == null ? '—' : n >= 1000 ? `$${(n / 1000).toFixed(n >= 100000 ? 0 : 1)}k` : `$${n.toFixed(0)}`);
export const pct = (n?: number | null, d = 0) => (n == null ? '—' : `${(n * 100).toFixed(d)}%`);
export function ago(iso?: string) {
  if (!iso) return '—';
  const d = (Date.now() - new Date(iso).getTime()) / 1000;
  const fut = d < 0;
  const a = Math.abs(d);
  const s = a < 60 ? `${Math.round(a)}s` : a < 3600 ? `${Math.round(a / 60)}m` : a < 86400 ? `${Math.round(a / 3600)}h` : `${Math.round(a / 86400)}d`;
  return fut ? `in ${s}` : `${s} ago`;
}
export const dt = (iso?: string) =>
  iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' }) + ' ET' : '—';
export const title = (s?: string) => (s ?? '').toLowerCase().replace(/\b\w/g, (m) => m.toUpperCase());
export const label = (s?: string) => (s ?? '').replace(/_/g, ' ');

const STATUS_CLS: Record<string, string> = {
  hot: 'b-hot', HOT: 'b-hot', warm: 'b-warm', WARM: 'b-warm', cold: 'b-cold', COLD: 'b-cold', do_not_contact: 'b-bad', DO_NOT_CONTACT: 'b-bad',
  escalated: 'b-bad', in_outreach: 'b-teal', conversing: 'b-violet', scored: 'b-grey', skip_traced: 'b-blue', gated: 'b-warm', needs_review: 'b-warm',
  under_contract: 'b-ok', assigned: 'b-ok', closed: 'b-ok', new: 'b-grey', PENDING: 'b-grey', marketing: 'b-blue', pending_reed: 'b-warm', approved: 'b-ok',
  green: 'b-ok', yellow: 'b-warm', red: 'b-bad', ok: 'b-ok', failed: 'b-bad',
};
export function Badge({ v, children, cls }: { v?: string; children?: ReactNode; cls?: string }) {
  return <span className={`badge ${cls ?? STATUS_CLS[v ?? ''] ?? 'b-grey'}`}>{children ?? label(v)}</span>;
}

const LIST_CLS: Record<string, string> = { preforeclosure: 'b-hot', tax_delinquent: 'b-warm', code_violation: 'b-violet', probate: 'b-blue', eviction: 'b-cold', vacant: 'b-teal' };
const LIST_LBL: Record<string, string> = { preforeclosure: 'Pre-foreclosure', tax_delinquent: 'Tax delinquent', code_violation: 'Code violation', probate: 'Probate', eviction: 'Eviction', vacant: 'Spotted (D4D)' };
export function ListBadge({ t }: { t: string }) {
  return <span className={`badge ${LIST_CLS[t] ?? 'b-grey'}`}>{LIST_LBL[t] ?? label(t)}</span>;
}

export function Card({ title: t, sub, right, children, className, bodyClass }: { title?: ReactNode; sub?: ReactNode; right?: ReactNode; children?: ReactNode; className?: string; bodyClass?: string }) {
  return (
    <div className={`card ${className ?? ''}`}>
      {(t || right) && (
        <div className="card-h">
          <h3>
            {t}
            {sub && <span className="sub">{sub}</span>}
          </h3>
          {right}
        </div>
      )}
      <div className={bodyClass ?? 'card-b'}>{children}</div>
    </div>
  );
}

export function Stat({ lbl, val, hint, hero }: { lbl: string; val: ReactNode; hint?: ReactNode; hero?: boolean }) {
  return (
    <div className={`card stat ${hero ? 'hero' : ''}`}>
      <div className="lbl">{lbl}</div>
      <div className="val">{val}</div>
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
}

export function Ring({ value, size = 56, stroke = 6, color }: { value: number; size?: number; stroke?: number; color?: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const col = color ?? (value >= 75 ? 'var(--hot)' : value >= 50 ? 'var(--warm)' : 'var(--cold)');
  return (
    <div className="ring" style={{ width: size, height: size }}>
      <svg width={size} height={size}>
        <circle cx={size / 2} cy={size / 2} r={r} stroke="#efede8" strokeWidth={stroke} fill="none" />
        <circle cx={size / 2} cy={size / 2} r={r} stroke={col} strokeWidth={stroke} fill="none" strokeDasharray={`${(c * Math.min(100, value)) / 100} ${c}`} strokeLinecap="round" transform={`rotate(-90 ${size / 2} ${size / 2})`} style={{ transition: 'stroke-dasharray .6s' }} />
      </svg>
      <span className="v" style={{ fontSize: size * 0.3 }}>{Math.round(value)}</span>
    </div>
  );
}

export function Toggle({ on, onChange, disabled }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return <button className={`toggle ${on ? 'on' : ''}`} onClick={() => !disabled && onChange(!on)} aria-pressed={on} disabled={disabled} />;
}

export function PageHead({ title: t, sub, right, crumbs, icon }: { title: ReactNode; sub?: ReactNode; right?: ReactNode; crumbs?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="page-head">
      <div className="head-row">
        {icon && <div className="page-ico">{icon}</div>}
        <div>
          {crumbs && <div className="crumbs">{crumbs}</div>}
          <h1>{t}</h1>
          {sub && <p>{sub}</p>}
        </div>
      </div>
      {right && <div className="row">{right}</div>}
    </div>
  );
}

export function Loading({ h = 160 }: { h?: number }) {
  return <div className="skeleton" style={{ height: h }} />;
}

export function Checks({ checks }: { checks: { rule: string; pass: boolean; detail: string }[] }) {
  return (
    <div>
      {checks.map((c, i) => (
        <div key={i} className="check-row">
          <span className={c.pass ? 'pass' : 'fail'}>{c.pass ? '✓' : '✕'}</span>
          <div>
            <div className="b" style={{ fontSize: 12.5 }}>{c.rule}</div>
            <div className="muted small">{c.detail}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function MiniBars({ data, height = 120, fmt = (n: number) => String(n) }: { data: { k: string; v: number }[]; height?: number; fmt?: (n: number) => string }) {
  const max = Math.max(1, ...data.map((d) => d.v));
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, height: height + 34 }}>
      {data.map((d) => (
        <div key={d.k} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
          <div className="tiny muted mono">{d.v ? fmt(d.v) : ''}</div>
          <div style={{ width: '100%', height: Math.max(2, (d.v / max) * height), background: 'linear-gradient(180deg,#14b8a6,#0f766e)', borderRadius: 6 }} title={`${d.k}: ${fmt(d.v)}`} />
          <div className="tiny muted">{d.k}</div>
        </div>
      ))}
    </div>
  );
}
