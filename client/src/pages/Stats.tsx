import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../store';
import type { FamilyGraph } from '../lib/graph';
import { ageOf, lifespan, shortName } from '../lib/graph';
import { Avatar, PageHeader, Stat, genColor } from '../components/ui';
import { LoadState } from './LoadState';
import type { Person } from '../lib/types';

export function computeStats(g: FamilyGraph) {
  const ps = [...g.persons.values()].filter((p) => p._access !== 'private');
  const all = [...g.persons.values()];
  const gens = g.generations();
  const genCount = all.length ? Math.max(...all.map((p) => gens.get(p.id) ?? 0)) + 1 : 0;
  const unions = new Set<string>();
  for (const id of g.persons.keys()) for (const u of g.partnersOf(id)) unions.add(u.union.id);
  const childLinks = new Set<string>();
  for (const id of g.persons.keys()) for (const c of g.childrenOf(id)) childLinks.add(c.id);
  const withBirth = ps.filter((p) => p.birth_date).sort((a, b) => a.birth_date!.localeCompare(b.birth_date!));
  const longest = ps.map((p) => ({ p, age: !p.is_living ? ageOf(p) : null })).filter((x) => x.age !== null).sort((a, b) => b.age! - a.age!)[0];
  const oldestLiving = withBirth.find((p) => p.is_living);
  const byGen = Array.from({ length: genCount }, (_, i) => all.filter((p) => (gens.get(p.id) ?? 0) === i).length);
  const places = new Map<string, number>();
  for (const p of ps) { const k = (p.current_location || '').split(',').slice(-1)[0].trim(); if (k) places.set(k, (places.get(k) ?? 0) + 1); }
  const surnames = new Map<string, number>();
  for (const p of ps) if (p.last_name) surnames.set(p.last_name, (surnames.get(p.last_name) ?? 0) + 1);
  return {
    total: all.length,
    living: all.filter((p) => p.is_living).length,
    deceased: all.filter((p) => !p.is_living).length,
    generations: genCount,
    marriages: unions.size,
    children: childLinks.size,
    oldest: withBirth[0] as Person | undefined,
    youngest: withBirth[withBirth.length - 1] as Person | undefined,
    oldestLiving, longest, byGen,
    gender: { male: all.filter((p) => p.gender === 'male').length, female: all.filter((p) => p.gender === 'female').length, other: all.filter((p) => p.gender === 'other' || p.gender === 'unknown').length },
    places: [...places].sort((a, b) => b[1] - a[1]).slice(0, 6),
    surnames: [...surnames].sort((a, b) => b[1] - a[1]).slice(0, 6),
    newestGen: all.filter((p) => (gens.get(p.id) ?? 0) === genCount - 1),
  };
}

export function StatsPage() {
  const { data, graph } = useApp();
  const s = useMemo(() => computeStats(graph), [graph]);
  if (!data) return <LoadState />;
  const maxGen = Math.max(1, ...s.byGen);
  const PersonRow = ({ p, note }: { p?: Person; note?: string }) => p ? (
    <Link to={`/?focus=${p.id}`} className="flex items-center gap-3 p-2 -mx-2 rounded-xl hover:bg-surface-2">
      <Avatar person={p} size={36} /><div className="min-w-0"><div className="text-sm font-medium truncate">{shortName(p)}</div><div className="text-xs text-muted">{note ?? lifespan(p)}</div></div>
    </Link>
  ) : <div className="text-sm text-muted">Not enough data</div>;

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-5 py-6">
      <PageHeader title="Family statistics" subtitle="Calculated only from the information recorded in the tree." />
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Stat label="Members" value={s.total} />
        <Stat label="Living" value={s.living} />
        <Stat label="Deceased" value={s.deceased} />
        <Stat label="Generations" value={s.generations} />
        <Stat label="Marriages" value={s.marriages} />
        <Stat label="Children recorded" value={s.children} />
        <Stat label="Earliest birth" value={s.oldest?.birth_date?.slice(0, 4) ?? '—'} sub={s.oldest && shortName(s.oldest)} />
        <Stat label="Latest birth" value={s.youngest?.birth_date?.slice(0, 4) ?? '—'} sub={s.youngest && shortName(s.youngest)} />
      </div>
      <div className="grid md:grid-cols-2 gap-4 mt-4">
        <div className="card p-5">
          <h2 className="font-semibold mb-3">People per generation</h2>
          <div className="space-y-2">
            {s.byGen.map((n, i) => (
              <div key={i} className="flex items-center gap-3 text-sm">
                <span className="w-24 text-muted">Generation {i + 1}</span>
                <div className="flex-1 h-6 bg-surface-2 rounded-lg overflow-hidden">
                  <div className="h-full rounded-lg" style={{ width: `${(n / maxGen) * 100}%`, background: genColor(i) }} />
                </div>
                <span className="w-8 text-right tabular-nums">{n}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="card p-5 space-y-4">
          <div><h3 className="text-xs uppercase tracking-wider text-muted font-semibold mb-1">Oldest recorded member</h3><PersonRow p={s.oldest} /></div>
          <div><h3 className="text-xs uppercase tracking-wider text-muted font-semibold mb-1">Oldest living member</h3><PersonRow p={s.oldestLiving} note={s.oldestLiving ? `${ageOf(s.oldestLiving)} years` : undefined} /></div>
          {s.longest && <div><h3 className="text-xs uppercase tracking-wider text-muted font-semibold mb-1">Longest recorded life</h3><PersonRow p={s.longest.p} note={`${s.longest.age} years`} /></div>}
          <div>
            <h3 className="text-xs uppercase tracking-wider text-muted font-semibold mb-1">Most recent generation ({s.newestGen.length})</h3>
            <div className="flex -space-x-2">{s.newestGen.slice(0, 12).map((p) => <Link key={p.id} to={`/?focus=${p.id}`} title={shortName(p)}><Avatar person={p} size={34} ring="var(--surface)" /></Link>)}</div>
          </div>
        </div>
        {s.surnames.length > 0 && (
          <div className="card p-5"><h2 className="font-semibold mb-3">Family names</h2>
            <div className="flex flex-wrap gap-2">{s.surnames.map(([n, c]) => <span key={n} className="chip bg-surface-2">{n} <b>{c}</b></span>)}</div>
          </div>
        )}
        {s.places.length > 0 && (
          <div className="card p-5"><h2 className="font-semibold mb-3">Where the family lives</h2>
            <div className="flex flex-wrap gap-2">{s.places.map(([n, c]) => <span key={n} className="chip bg-surface-2">{n} <b>{c}</b></span>)}</div>
          </div>
        )}
        <div className="card p-5"><h2 className="font-semibold mb-3">Gender</h2>
          <div className="flex gap-2 flex-wrap text-sm">
            <span className="chip bg-male/15 text-male">Male {s.gender.male}</span>
            <span className="chip bg-female/15 text-female">Female {s.gender.female}</span>
            <span className="chip bg-surface-2">Other / unrecorded {s.gender.other}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
