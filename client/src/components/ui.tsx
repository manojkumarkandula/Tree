import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Search, X, Lock } from 'lucide-react';
import { photoUrl } from '../lib/api';
import { fullName, lifespan, shortName } from '../lib/graph';
import type { Person } from '../lib/types';
import { useApp } from '../store';

const initials = (p: Person) => ((p.first_name?.[0] || p.nickname?.[0] || '') + (p.last_name?.[0] || '')).toUpperCase() || '?';
export const genderColor = (g?: string) => (g === 'male' ? 'var(--male)' : g === 'female' ? 'var(--female)' : g === 'other' ? 'var(--other)' : 'var(--muted)');
export const genColor = (n?: number) => `var(--gen-${(n ?? 0) % 8})`;

export function Avatar({ person, size = 40, ring }: { person: Person; size?: number; ring?: string }) {
  const [failed, setFailed] = useState(false);
  const src = photoUrl(person.photo_id);
  const style = { width: size, height: size, boxShadow: ring ? `0 0 0 2px var(--surface), 0 0 0 4px ${ring}` : undefined };
  if (person._access === 'private') {
    return <div className="shrink-0 rounded-full grid place-items-center bg-surface-2 text-muted" style={style}><Lock size={size * 0.4} /></div>;
  }
  if (src && !failed) {
    return <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} className={`shrink-0 rounded-full object-cover bg-surface-2 ${person.is_living ? '' : 'grayscale-[40%]'}`} style={style} />;
  }
  return (
    <div className="shrink-0 rounded-full grid place-items-center font-semibold text-white select-none"
      style={{ ...style, background: genderColor(person.gender), fontSize: size * 0.36, opacity: person.is_living ? 1 : 0.75 }}>
      {initials(person)}
    </div>
  );
}

export function Empty({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="text-center py-12 px-6">
      {icon && <div className="mx-auto mb-3 size-12 rounded-2xl bg-accent-soft text-accent grid place-items-center">{icon}</div>}
      <div className="font-medium">{title}</div>
      {children && <div className="text-sm text-muted mt-1 max-w-sm mx-auto">{children}</div>}
    </div>
  );
}

export function Modal({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-[2px] fade-in" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className="w-full sm:max-w-lg max-h-[88dvh] overflow-auto bg-surface rounded-t-3xl sm:rounded-3xl shadow-card sheet-enter pb-safe" onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 bg-surface/95 backdrop-blur flex items-center justify-between px-5 pt-4 pb-2">
          <h2 className="font-display text-lg font-semibold">{title}</h2>
          <button className="icon-btn -mr-2" onClick={onClose} aria-label="Close"><X size={20} /></button>
        </div>
        <div className="px-5 pb-5">{children}</div>
        {footer && <div className="sticky bottom-0 bg-surface border-t border-line px-5 py-3 flex gap-2 justify-end">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function Confirm({ open, title, message, confirmLabel = 'Confirm', danger, onConfirm, onClose }: {
  open: boolean; title: string; message: ReactNode; confirmLabel?: string; danger?: boolean; onConfirm: () => void; onClose: () => void;
}) {
  return (
    <Modal open={open} onClose={onClose} title={title}
      footer={<><button className="btn-ghost" onClick={onClose}>Cancel</button><button className={danger ? 'btn-danger' : 'btn-primary'} onClick={() => { onConfirm(); onClose(); }}>{confirmLabel}</button></>}>
      <div className="text-sm text-muted leading-relaxed">{message}</div>
    </Modal>
  );
}

/** Searches people by any name, nickname, birth year, place or branch. */
export function matchPeople(persons: Person[], q: string) {
  const terms = q.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/\s+/).filter(Boolean);
  if (!terms.length) return persons;
  return persons.filter((p) => {
    if (p._access === 'private') return false;
    const hay = [p.first_name, p.middle_name, p.last_name, p.legal_name, p.nickname, p.alt_names, p.birth_date?.slice(0, 4), p.birth_place, p.current_location, p.branch]
      .join(' ').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    return terms.every((t) => hay.includes(t));
  });
}

export function PersonPicker({ value, onChange, placeholder = 'Search family members…', exclude, autoFocus, label, inline, bare }: {
  value: string | null; onChange: (id: string | null) => void; placeholder?: string; exclude?: string[]; autoFocus?: boolean; label?: string; inline?: boolean; bare?: boolean;
}) {
  const { data, graph } = useApp();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const selected = value ? graph.get(value) : null;
  const results = useMemo(() => matchPeople(data?.persons ?? [], q).filter((p) => !exclude?.includes(p.id)).slice(0, 30), [data, q, exclude]);
  useEffect(() => {
    const onDoc = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);
  return (
    <div ref={ref} className="relative">
      {label && <label className="label">{label}</label>}
      {selected && !open ? (
        <button type="button" onClick={() => setOpen(true)} className="input flex items-center gap-2.5 text-left">
          <Avatar person={selected} size={26} />
          <span className="truncate flex-1">{fullName(selected)}</span>
          <span role="button" aria-label="Clear" onClick={(e) => { e.stopPropagation(); onChange(null); }} className="text-muted hover:text-ink p-1"><X size={16} /></span>
        </button>
      ) : (
        <div className="relative">
          <Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
          <input className={bare ? 'w-full h-11 bg-transparent pl-9 pr-3 text-[15px] text-ink placeholder:text-muted outline-none' : 'input pl-9'} placeholder={placeholder} value={q} autoFocus={autoFocus || open}
            onFocus={() => setOpen(true)} onChange={(e) => { setQ(e.target.value); setOpen(true); }} aria-label={label || placeholder} />
        </div>
      )}
      {(open || (inline && !selected)) && (
        <div className={inline ? 'mt-2 max-h-[50dvh] overflow-auto -mx-1' : `absolute z-50 mt-1.5 ${bare ? '-left-11 -right-1 mt-3' : 'w-full'} max-h-72 overflow-auto card p-1 fade-in`}>
          {results.length === 0 && <div className="p-3 text-sm text-muted">No matches</div>}
          {results.map((p) => (
            <button type="button" key={p.id} onClick={() => { onChange(p.id); setOpen(false); setQ(''); }}
              className="w-full flex items-center gap-3 p-2 rounded-xl hover:bg-surface-2 text-left">
              <Avatar person={p} size={34} />
              <div className="min-w-0">
                <div className="text-[15px] font-medium truncate">{shortName(p)}</div>
                <div className="text-xs text-muted truncate">{[lifespan(p), p.current_location || p.birth_place].filter(Boolean).join(' · ')}</div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function Toasts() {
  const { toasts } = useApp();
  return (
    <div className="fixed z-[70] left-1/2 -translate-x-1/2 bottom-24 flex flex-col gap-2 w-[min(92vw,420px)] pointer-events-none" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`fade-in pointer-events-auto rounded-2xl px-4 py-3 text-sm shadow-card border ${
          t.tone === 'error' ? 'bg-danger text-white border-transparent' : t.tone === 'ok' ? 'bg-accent text-accent-ink border-transparent' : 'bg-surface text-ink border-line'}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="block text-xs text-muted mt-1">{hint}</span>}
    </label>
  );
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="card p-4">
      <div className="text-xs font-medium text-muted uppercase tracking-wide">{label}</div>
      <div className="mt-1 text-2xl font-semibold font-display tabular-nums">{value}</div>
      {sub && <div className="text-xs text-muted mt-0.5 truncate">{sub}</div>}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-3 mb-5">
      <div className="min-w-0">
        <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="text-sm text-muted mt-1">{subtitle}</p>}
      </div>
      {actions && <div className="flex gap-2 shrink-0">{actions}</div>}
    </div>
  );
}
