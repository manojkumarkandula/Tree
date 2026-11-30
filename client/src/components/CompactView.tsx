// Compact relationship view — a touch-friendly "family card" navigator, ideal on phones.
import { useEffect, useState } from 'react';
import { ArrowUpRight, Heart } from 'lucide-react';
import { useApp } from '../store';
import { formatDate, lifespan, shortName } from '../lib/graph';
import { Avatar } from './ui';

export function CompactView({ personId, onSelect }: { personId: string | null; onSelect: (id: string) => void }) {
  const { graph, engine, perspective } = useApp();
  const [focus, setFocus] = useState(personId);
  useEffect(() => setFocus(personId), [personId]);
  const p = focus ? graph.get(focus) : null;
  if (!p) return <div className="p-6 text-center text-muted text-sm">Select someone to explore.</div>;

  const rel = (id: string) => (perspective ? (id === perspective ? 'You' : engine.describe(perspective, id).display) : '');
  const parents = graph.parentsOf(p.id);
  const partners = graph.partnersOf(p.id);
  const siblings = graph.siblingsOf(p.id);
  const kids = graph.childrenOf(p.id);

  const Chip = ({ id, note }: { id: string; note?: string }) => {
    const x = graph.get(id)!;
    return (
      <button onClick={() => setFocus(id)} className="card flex items-center gap-2.5 p-2.5 pr-3 text-left min-w-0 w-full hover:border-accent transition active:scale-[0.98]">
        <Avatar person={x} size={38} />
        <div className="min-w-0">
          <div className="text-sm font-semibold truncate">{shortName(x)}</div>
          <div className="text-[11.5px] text-muted truncate">{[note, lifespan(x)].filter(Boolean).join(' · ')}</div>
          {perspective && <div className="text-[11px] font-semibold text-accent truncate">{rel(id)}</div>}
        </div>
      </button>
    );
  };
  const Row = ({ title, children, count }: { title: string; children: React.ReactNode; count: number }) =>
    count ? (
      <section>
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted mb-2">{title} <span className="opacity-60">({count})</span></h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">{children}</div>
      </section>
    ) : null;

  return (
    <div className="absolute inset-0 overflow-auto">
      <div className="max-w-2xl mx-auto p-4 pt-24 space-y-5 pb-32">
        <Row title="Parents" count={parents.length}>
          {parents.map((x) => <Chip key={x.id} id={x.id} note={x.type !== 'biological' ? x.type : undefined} />)}
        </Row>
        <div className="card p-4 flex items-center gap-4 border-accent/50 ring-1 ring-accent/20">
          <Avatar person={p} size={64} ring="var(--accent)" />
          <div className="min-w-0 flex-1">
            <div className="font-display text-xl font-semibold truncate">{shortName(p)}</div>
            <div className="text-sm text-muted">{lifespan(p)}</div>
            {perspective && <div className="text-sm font-semibold text-accent">{rel(p.id)}</div>}
          </div>
          <button className="btn-primary btn-sm" onClick={() => onSelect(p.id)}>Profile <ArrowUpRight size={14} /></button>
        </div>
        <Row title="Spouses & partners" count={partners.length}>
          {partners.map((x) => (
            <Chip key={x.union.id} id={x.id} note={`${x.union.status}${x.union.marriage_date ? ' ' + formatDate(x.union.marriage_date) : ''}`} />
          ))}
        </Row>
        <Row title="Siblings" count={siblings.length}>
          {siblings.map((s) => <Chip key={s.id} id={s.id} note={s.half ? 'half-sibling' : undefined} />)}
        </Row>
        <Row title="Children" count={kids.length}>
          {kids.map((x) => <Chip key={x.id} id={x.id} note={x.type !== 'biological' ? x.type : undefined} />)}
        </Row>
        {!parents.length && !partners.length && !siblings.length && !kids.length && (
          <div className="text-center text-sm text-muted flex items-center justify-center gap-2"><Heart size={14} /> No relatives recorded yet.</div>
        )}
      </div>
    </div>
  );
}
