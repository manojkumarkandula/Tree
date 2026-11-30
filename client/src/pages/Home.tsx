import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Expand, Route, Clock, Sparkles } from 'lucide-react';
import { useApp } from '../store';
import { TreeView, TreeSearch } from '../components/TreeView';
import { ProfileSheet } from '../components/ProfileSheet';
import { PerspectiveButton } from '../components/AppShell';
import { PersonPicker, Stat } from '../components/ui';
import { computeStats } from './Stats';
import { formatDate, shortName } from '../lib/graph';
import { LoadState } from './LoadState';

export function Home() {
  const { data, graph, perspective } = useApp();
  const [params, setParams] = useSearchParams();
  const selected = params.get('focus');
  const setSelected = (id: string | null) => setParams(id ? { focus: id } : {}, { replace: true });
  const nav = useNavigate();
  const [a, setA] = useState<string | null>(null);
  const [b, setB] = useState<string | null>(null);
  const stats = useMemo(() => computeStats(graph), [graph]);
  if (!data) return <LoadState />;
  const recent = [...graph.events].filter((e) => e.event_date).sort((x, y) => (y.event_date ?? '').localeCompare(x.event_date ?? '')).slice(0, 4);
  const me = perspective ? graph.get(perspective) : null;

  return (
    <div className="mx-auto max-w-7xl px-3 sm:px-5">
      <section className="pt-5 sm:pt-8 pb-4 sm:pb-6">
        <h1 className="font-display text-[28px] leading-[1.1] sm:text-5xl font-semibold tracking-tight">
          {data.settings.tagline || 'Explore Your Family Heritage'}
        </h1>
        <p className="text-muted mt-2 text-[15px] max-w-2xl">
          {graph.persons.size} people across {stats.generations} generations, all connected in one shared family tree.
          {me ? <> Relationships are shown from <b className="text-ink">{shortName(me)}</b>’s point of view.</> : ' Tell us who you are to see how everyone is related to you.'}
        </p>
        <div className="mt-4 grid gap-2.5 sm:grid-cols-[1fr_auto] max-w-3xl">
          <TreeSearch onPick={(id) => setSelected(id)} />
          <div className="sm:hidden"><PerspectiveButton full /></div>
          <div className="hidden sm:block"><PerspectiveButton /></div>
        </div>
      </section>

      <section className="card overflow-hidden">
        <TreeView selectedId={selected} onSelect={setSelected} className="h-[64dvh] min-h-[420px] sm:h-[620px]" />
      </section>
      <div className="flex justify-end mt-2">
        <Link to="/tree" className="text-sm text-muted hover:text-ink inline-flex items-center gap-1.5"><Expand size={14} /> Open full-screen tree</Link>
      </div>

      <section className="mt-8 grid gap-4 lg:grid-cols-3">
        <div className="card p-5 lg:col-span-2">
          <div className="flex items-center gap-2 mb-1"><Route size={18} className="text-accent" /><h2 className="section-title">Smart Relationship Finder</h2></div>
          <p className="text-sm text-muted mb-4">Pick any two people to discover exactly how they are related, their common ancestors and the path between them.</p>
          <div className="grid sm:grid-cols-2 gap-3">
            <PersonPicker value={a ?? perspective} onChange={setA} placeholder="First person…" />
            <PersonPicker value={b} onChange={setB} placeholder="Second person…" />
          </div>
          <button className="btn-primary mt-3 w-full sm:w-auto" disabled={!(a ?? perspective) || !b}
            onClick={() => nav(`/finder?a=${a ?? perspective}&b=${b}`)}>
            Find relationship <ArrowRight size={16} />
          </button>
        </div>
        <div className="grid grid-cols-2 gap-3 content-start">
          <Stat label="Members" value={stats.total} sub={`${stats.living} living`} />
          <Stat label="Generations" value={stats.generations} />
          <Stat label="Marriages" value={stats.marriages} />
          <Stat label="Oldest record" value={stats.oldest ? stats.oldest.birth_date!.slice(0, 4) : '—'} sub={stats.oldest ? shortName(stats.oldest) : undefined} />
          <Link to="/stats" className="col-span-2 text-sm text-accent font-medium inline-flex items-center gap-1">All statistics <ArrowRight size={14} /></Link>
        </div>
      </section>

      <section className="mt-6 card p-5">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2"><Clock size={18} className="text-accent" /><h2 className="section-title">Family history</h2></div>
          <Link to="/timeline" className="text-sm text-accent font-medium inline-flex items-center gap-1">Timeline <ArrowRight size={14} /></Link>
        </div>
        {recent.length ? (
          <ul className="divide-y divide-line">
            {recent.map((e) => (
              <li key={e.id} className="py-2.5 flex gap-3 text-sm">
                <span className="text-muted tabular-nums w-20 shrink-0">{formatDate(e.event_date)}</span>
                <span><b>{e.title}</b>{e.person_id && <span className="text-muted"> · {shortName(graph.get(e.person_id))}</span>}</span>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted flex items-center gap-2"><Sparkles size={14} /> Births, marriages and milestones will appear here.</p>}
      </section>

      <ProfileSheet id={selected} onClose={() => setSelected(null)} onNavigate={setSelected} />
    </div>
  );
}

export function FullTree() {
  const { data } = useApp();
  const [params, setParams] = useSearchParams();
  const selected = params.get('focus');
  const setSelected = (id: string | null) => setParams(id ? { focus: id } : {}, { replace: true });
  if (!data) return <LoadState />;
  return (
    <div className="relative">
      <div className="absolute z-10 top-14 left-2 right-2 sm:left-3 sm:right-auto sm:w-80"><TreeSearch onPick={setSelected} /></div>
      <TreeView selectedId={selected} onSelect={setSelected} className="h-[calc(100dvh-56px-64px-env(safe-area-inset-bottom))] md:h-[calc(100dvh-56px)]" />
      <ProfileSheet id={selected} onClose={() => setSelected(null)} onNavigate={setSelected} />
    </div>
  );
}
