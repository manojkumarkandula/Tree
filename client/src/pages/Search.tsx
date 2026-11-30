import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search as SearchIcon, SlidersHorizontal } from 'lucide-react';
import { useApp } from '../store';
import { lifespan, shortName } from '../lib/graph';
import { Avatar, Empty, matchPeople, PageHeader, genColor } from '../components/ui';
import { LoadState } from './LoadState';

export function SearchPage() {
  const { data, graph, engine, perspective } = useApp();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const [status, setStatus] = useState<'all' | 'living' | 'deceased'>('all');
  const [gender, setGender] = useState('all');
  const [gen, setGen] = useState('all');
  const [branch, setBranch] = useState('all');
  const [place, setPlace] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const gens = useMemo(() => graph.generations(), [graph]);
  const branches = useMemo(() => [...new Set((data?.persons ?? []).map((p) => p.branch).filter(Boolean))].sort(), [data]);
  const maxGen = Math.max(0, ...gens.values());

  const results = useMemo(() => {
    let r = matchPeople(data?.persons ?? [], q);
    if (status !== 'all') r = r.filter((p) => (status === 'living' ? p.is_living : !p.is_living));
    if (gender !== 'all') r = r.filter((p) => p.gender === gender);
    if (gen !== 'all') r = r.filter((p) => gens.get(p.id) === Number(gen));
    if (branch !== 'all') r = r.filter((p) => p.branch === branch);
    if (place.trim()) { const t = place.toLowerCase(); r = r.filter((p) => `${p.birth_place} ${p.current_location}`.toLowerCase().includes(t)); }
    return r.sort((a, b) => (gens.get(a.id) ?? 0) - (gens.get(b.id) ?? 0) || shortName(a).localeCompare(shortName(b)));
  }, [data, q, status, gender, gen, branch, place, gens]);
  if (!data) return <LoadState />;
  const sel = 'input h-10 text-sm';

  return (
    <div className="mx-auto max-w-4xl px-4 sm:px-5 py-6">
      <PageHeader title="Search the family" subtitle="Names, nicknames, birth year, places or family branch." />
      <div className="flex gap-2">
        <div className="relative flex-1">
          <SearchIcon size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input autoFocus className="input pl-10 h-12 text-base" placeholder="e.g. Hale 1958, Seattle, “Tom”" value={q}
            onChange={(e) => setParams(e.target.value ? { q: e.target.value } : {}, { replace: true })} aria-label="Search" />
        </div>
        <button className={`icon-btn size-12 border ${showFilters ? 'border-accent text-accent' : 'border-line'}`} onClick={() => setShowFilters((s) => !s)} aria-label="Filters"><SlidersHorizontal size={19} /></button>
      </div>
      {showFilters && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mt-3 fade-in">
          <select className={sel} value={status} onChange={(e) => setStatus(e.target.value as any)} aria-label="Living status">
            <option value="all">Living & deceased</option><option value="living">Living</option><option value="deceased">Deceased</option>
          </select>
          <select className={sel} value={gender} onChange={(e) => setGender(e.target.value)} aria-label="Gender">
            <option value="all">Any gender</option><option value="male">Male</option><option value="female">Female</option><option value="other">Other</option><option value="unknown">Not recorded</option>
          </select>
          <select className={sel} value={gen} onChange={(e) => setGen(e.target.value)} aria-label="Generation">
            <option value="all">All generations</option>
            {Array.from({ length: maxGen + 1 }, (_, i) => <option key={i} value={i}>Generation {i + 1}</option>)}
          </select>
          <select className={sel} value={branch} onChange={(e) => setBranch(e.target.value)} aria-label="Family branch">
            <option value="all">All branches</option>{branches.map((b) => <option key={b}>{b}</option>)}
          </select>
          <input className={sel + ' col-span-2 sm:col-span-1'} placeholder="Location" value={place} onChange={(e) => setPlace(e.target.value)} aria-label="Location" />
        </div>
      )}
      <div className="text-xs text-muted mt-4 mb-2">{results.length} {results.length === 1 ? 'person' : 'people'}</div>
      {results.length === 0 ? <Empty icon={<SearchIcon size={20} />} title="No one matches">Try a different spelling, a nickname or fewer filters.</Empty> : (
        <ul className="grid sm:grid-cols-2 gap-2">
          {results.map((p) => (
            <li key={p.id}>
              <Link to={`/?focus=${p.id}`} className="card flex items-center gap-3 p-3 hover:border-accent transition">
                <Avatar person={p} size={46} />
                <div className="min-w-0 flex-1">
                  <div className="font-semibold truncate">{shortName(p)} {p.nickname && <span className="font-normal text-muted">“{p.nickname}”</span>}</div>
                  <div className="text-xs text-muted truncate">{[lifespan(p), p.current_location || p.birth_place].filter(Boolean).join(' · ')}</div>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className="text-[11px] font-medium" style={{ color: genColor(gens.get(p.id)) }}>Gen {(gens.get(p.id) ?? 0) + 1}</span>
                    {perspective && <span className="text-[11px] font-semibold text-accent truncate">{p.id === perspective ? 'You' : engine.describe(perspective, p.id).display}</span>}
                  </div>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
