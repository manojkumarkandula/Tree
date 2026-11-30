import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Baby, Heart, HeartCrack, Flower2, Plane, Star, GraduationCap, Briefcase, Home as HomeIcon, CircleDot, Plus } from 'lucide-react';
import { useApp } from '../store';
import { formatDate, shortName } from '../lib/graph';
import { PageHeader, Empty } from '../components/ui';
import { LoadState } from './LoadState';

type Kind = 'birth' | 'death' | 'marriage' | 'divorce' | 'migration' | 'milestone' | 'education' | 'career' | 'residence' | 'other';
interface Item { id: string; date: string; kind: Kind; title: string; place?: string; people: string[]; description?: string }
const ICON: Record<Kind, typeof Baby> = { birth: Baby, death: Flower2, marriage: Heart, divorce: HeartCrack, migration: Plane, milestone: Star, education: GraduationCap, career: Briefcase, residence: HomeIcon, other: CircleDot };
const FILTERS: { id: string; label: string; kinds: Kind[] }[] = [
  { id: 'all', label: 'All', kinds: [] },
  { id: 'births', label: 'Births', kinds: ['birth'] },
  { id: 'marriages', label: 'Marriages', kinds: ['marriage', 'divorce'] },
  { id: 'deaths', label: 'Deaths', kinds: ['death'] },
  { id: 'migrations', label: 'Migrations', kinds: ['migration', 'residence'] },
  { id: 'milestones', label: 'Milestones', kinds: ['milestone', 'education', 'career', 'other'] },
];

export function TimelinePage() {
  const { data, graph, canEdit, perspective, engine } = useApp();
  const [filter, setFilter] = useState('all');
  const items = useMemo(() => {
    const out: Item[] = [];
    for (const p of graph.persons.values()) {
      if (p._access === 'private') continue;
      if (p.birth_date) out.push({ id: 'b' + p.id, date: p.birth_date, kind: 'birth', title: `${shortName(p)} was born`, place: p.birth_place, people: [p.id] });
      if (p.death_date) out.push({ id: 'd' + p.id, date: p.death_date, kind: 'death', title: `${shortName(p)} passed away`, people: [p.id] });
    }
    const seen = new Set<string>();
    for (const id of graph.persons.keys()) for (const { union: u } of graph.partnersOf(id)) {
      if (seen.has(u.id)) continue; seen.add(u.id);
      const names = `${shortName(graph.get(u.partner1_id))} & ${shortName(graph.get(u.partner2_id))}`;
      if (u.marriage_date) out.push({ id: 'm' + u.id, date: u.marriage_date, kind: 'marriage', title: `${names} married`, place: u.marriage_place, people: [u.partner1_id, u.partner2_id] });
      if (u.end_date && (u.status === 'divorced' || u.status === 'separated' || u.status === 'annulled')) out.push({ id: 'x' + u.id, date: u.end_date, kind: 'divorce', title: `${names} ${u.status === 'separated' ? 'separated' : 'divorced'}`, people: [u.partner1_id, u.partner2_id] });
    }
    for (const e of graph.events) if (e.event_date) out.push({ id: 'e' + e.id, date: e.event_date, kind: e.type, title: e.title, place: e.place, description: e.description, people: e.person_id ? [e.person_id] : [] });
    return out.sort((a, b) => a.date.localeCompare(b.date));
  }, [graph]);
  if (!data) return <LoadState />;
  const kinds = FILTERS.find((f) => f.id === filter)!.kinds;
  const shown = kinds.length ? items.filter((i) => kinds.includes(i.kind)) : items;
  const decades = new Map<string, Item[]>();
  for (const i of shown) { const d = i.date.slice(0, 3) + '0s'; decades.set(d, [...(decades.get(d) ?? []), i]); }

  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-5 py-6">
      <PageHeader title="Family history" subtitle="Births, marriages, migrations and milestones in chronological order."
        actions={canEdit ? <Link to="/admin?tab=events" className="btn-outline btn-sm"><Plus size={15} /> Event</Link> : undefined} />
      <div className="flex gap-2 overflow-x-auto scrollbar-none -mx-4 px-4 pb-2 mb-4">
        {FILTERS.map((f) => (
          <button key={f.id} onClick={() => setFilter(f.id)} className={`chip h-9 px-3.5 shrink-0 border ${filter === f.id ? 'bg-accent text-accent-ink border-accent' : 'bg-surface border-line'}`}>{f.label}</button>
        ))}
      </div>
      {!shown.length && <Empty title="No dated events yet">Add birth dates, marriages or family events to build the timeline.</Empty>}
      {[...decades].map(([decade, list]) => (
        <section key={decade} className="mb-6">
          <h2 className="sticky top-14 z-10 bg-bg/90 backdrop-blur py-2 font-display text-xl font-semibold text-gold">{decade}</h2>
          <ol className="relative border-l-2 border-line ml-3">
            {list.map((i) => {
              const Icon = ICON[i.kind];
              return (
                <li key={i.id} className="ml-6 pb-5 relative">
                  <span className="absolute -left-[38px] top-0 size-8 rounded-full bg-surface border border-line grid place-items-center text-accent"><Icon size={15} /></span>
                  <div className="text-xs text-muted tabular-nums">{formatDate(i.date)}{i.place && ` · ${i.place}`}</div>
                  <div className="font-medium">{i.title}</div>
                  {i.description && <div className="text-sm text-muted mt-0.5">{i.description}</div>}
                  {i.people.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                      {i.people.map((pid) => (
                        <Link key={pid} to={`/?focus=${pid}`} className="chip bg-surface-2 hover:bg-accent-soft">
                          {shortName(graph.get(pid))}{perspective && pid !== perspective && <span className="text-accent">· {engine.describe(perspective, pid).display}</span>}
                        </Link>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}
