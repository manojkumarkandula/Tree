import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Expand, X } from 'lucide-react';
import { useApp } from '../store';
import { ProfileContent } from './Profile';

/** Bottom sheet on phones, floating side panel on tablets/desktop. */
export function ProfileSheet({ id, onClose, onNavigate }: { id: string | null; onClose: () => void; onNavigate: (id: string) => void }) {
  const { graph } = useApp();
  const ref = useRef<HTMLDivElement>(null);
  const p = id ? graph.get(id) : null;
  useEffect(() => { ref.current?.scrollTo({ top: 0 }); }, [id]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  if (!p) return null;
  return (
    <>
      <div className="md:hidden fixed inset-0 z-40 bg-black/25" onClick={onClose} />
      <aside
        className="fixed z-50 inset-x-0 bottom-0 max-h-[82dvh] rounded-t-3xl md:inset-auto md:right-4 md:top-[72px] md:bottom-4 md:w-[430px] md:max-h-none md:rounded-3xl
                   bg-surface border border-line shadow-card flex flex-col sheet-enter"
        aria-label="Profile">
        <div className="flex items-center gap-1 px-3 pt-2 pb-1 shrink-0">
          <div className="md:hidden mx-auto absolute left-1/2 -translate-x-1/2 top-2 h-1.5 w-10 rounded-full bg-line" />
          <div className="flex-1" />
          <Link to={`/person/${p.id}`} className="icon-btn" aria-label="Open full profile" title="Open full profile"><Expand size={18} /></Link>
          <button className="icon-btn" onClick={onClose} aria-label="Close profile"><X size={20} /></button>
        </div>
        <div ref={ref} className="overflow-auto px-5 pb-8 pb-safe">
          <ProfileContent person={p} onNavigate={onNavigate} />
        </div>
      </aside>
    </>
  );
}
