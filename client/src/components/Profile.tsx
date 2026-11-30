import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  MapPin, Briefcase, Cake, Flower2, Globe2, Pencil, UserCheck, Route, Lock, Hash, Heart, CalendarDays, Copy, CloudOff,
} from 'lucide-react';
import { useApp } from '../store';
import { ageOf, formatDate, fullName, lifespan, shortName } from '../lib/graph';
import { Avatar } from './ui';
import { RelationshipPath } from './RelationshipPath';
import type { Person } from '../lib/types';

export function RelationBadge({ personId, large }: { personId: string; large?: boolean }) {
  const { engine, perspective, graph } = useApp();
  if (!perspective) return null;
  if (perspective === personId) return <span className={`chip bg-gold/15 text-gold ${large ? 'text-sm px-3 py-1.5' : ''}`}>This is you</span>;
  const r = engine.describe(perspective, personId);
  return (
    <span className={`chip ${r.kind === 'none' ? 'bg-surface-2 text-muted' : 'bg-accent-soft text-accent'} ${large ? 'text-sm px-3 py-1.5' : ''}`}>
      {r.kind === 'none' ? 'Not connected' : r.telugu ? (r.teluguNote ? `${r.telugu} (${r.teluguNote})` : r.teluguGeneral ? r.telugu : `${r.telugu} (your ${r.english})`) : `Your ${r.label.toLowerCase()}`}
      {large && <span className="font-normal opacity-70 hidden sm:inline">· as seen by {graph.get(perspective)?.first_name}</span>}
    </span>
  );
}

export function ProfileContent({ person, onNavigate }: { person: Person; onNavigate?: (id: string) => void }) {
  const { graph, engine, perspective, setPerspective, canEdit, user, toast } = useApp();
  const nav = useNavigate();
  const [showPath, setShowPath] = useState(false);
  const go = (id: string) => (onNavigate ? onNavigate(id) : nav(`/person/${id}`));
  const p = person;
  const rel = perspective && perspective !== p.id ? engine.describe(perspective, p.id) : null;

  const fam = useMemo(() => {
    const ids = (xs: { id: string }[]) => [...new Set(xs.map((x) => x.id))];
    const parents = graph.parentsOf(p.id);
    const kin = graph.kinParents(p.id).map((x) => x.id);
    const stepParents = kin.flatMap((pid) => graph.partnersOf(pid).map((s) => s.id)).filter((s) => !parents.some((x) => x.id === s));
    const grandparents = ids(kin.flatMap((x) => graph.kinParents(x)));
    const children = graph.childrenOf(p.id);
    const grandchildren = ids(children.flatMap((c) => graph.childrenOf(c.id)));
    const siblings = graph.siblingsOf(p.id);
    const unclesAunts = ids(kin.flatMap((x) => graph.siblingsOf(x)));
    const nephews = ids(siblings.flatMap((s) => graph.kinChildren(s.id)));
    const cousins = ids(unclesAunts.flatMap((u) => graph.kinChildren(u))).filter((c) => c !== p.id);
    return { parents, stepParents: [...new Set(stepParents)], grandparents, children, grandchildren, siblings, unclesAunts, nephews, cousins };
  }, [graph, p.id]);
  const partners = graph.partnersOf(p.id);
  const events = graph.events.filter((e) => e.person_id === p.id);
  const age = ageOf(p);
  const limited = p._access === 'limited' || p._access === 'private';

  const PersonLink = ({ id, note }: { id: string; note?: string }) => {
    const x = graph.get(id);
    if (!x) return null;
    return (
      <button onClick={() => go(id)} className="flex items-center gap-2.5 w-full p-2 -mx-2 rounded-xl hover:bg-surface-2 text-left">
        <Avatar person={x} size={34} />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium truncate">{shortName(x)}</div>
          <div className="text-xs text-muted truncate">{[note, lifespan(x)].filter(Boolean).join(' · ')}</div>
        </div>
        {perspective && <span title={id === perspective ? undefined : engine.describe(perspective, id).display} className="text-[11px] font-semibold text-accent text-right max-w-[45%] truncate">{id === perspective ? 'You' : engine.describe(perspective, id).display}</span>}
      </button>
    );
  };
  const Group = ({ title, items }: { title: string; items: { id: string; note?: string }[] }) =>
    items.length ? (
      <div>
        <h4 className="text-[11px] font-semibold uppercase tracking-wider text-muted mb-1">{title}</h4>
        {items.map((x) => <PersonLink key={x.id} id={x.id} note={x.note} />)}
      </div>
    ) : null;

  const facts: [typeof Cake, string, string][] = ([
    [Cake, 'Born', [formatDate(p.birth_date), p.birth_place].filter(Boolean).join(' · ')],
    [Flower2, 'Died', !p.is_living ? [formatDate(p.death_date) || 'Date unknown', age !== null ? `aged ${age}` : ''].filter(Boolean).join(' · ') : ''],
    [CalendarDays, 'Age', p.is_living && age !== null ? `${age} years` : ''],
    [MapPin, 'Lives in', p.current_location],
    [Briefcase, 'Occupation', p.occupation],
    [Globe2, 'Nationality', p.nationality],
  ] as [typeof Cake, string, string][]).filter((f) => f[2]);

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-4">
        <Avatar person={p} size={76} />
        <div className="min-w-0 flex-1 pt-1">
          <h2 className="font-display text-2xl font-semibold leading-tight">{fullName(p)}</h2>
          {p.nickname && <div className="text-sm text-muted">“{p.nickname}”</div>}
          <div className="text-sm text-muted mt-0.5">{lifespan(p)} {p.is_living ? '' : '· Deceased'}</div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <RelationBadge personId={p.id} large />
            {p._pending && <span className="chip bg-warn/15 text-warn"><CloudOff size={12} /> Saved locally</span>}
            {p.privacy !== 'public' && <span className="chip bg-surface-2 text-muted"><Lock size={11} /> {p.privacy}</span>}
            {p.is_demo && <span className="chip bg-surface-2 text-muted">Demo data</span>}
          </div>
        </div>
      </div>

      {limited && (
        <div className="rounded-xl bg-surface-2 p-3 text-sm text-muted flex gap-2"><Lock size={16} className="shrink-0 mt-0.5" /> Some details are private. Signed-in family members can see the full profile.</div>
      )}

      <div className="flex flex-wrap gap-2">
        {perspective !== p.id && (
          <button className="btn-outline btn-sm" onClick={() => { setPerspective(p.id); toast(`Now viewing the family as ${shortName(p)}`, 'ok'); }}>
            <UserCheck size={15} /> This is me
          </button>
        )}
        {rel && rel.path.length > 1 && (
          <button className={`btn-sm ${showPath ? 'btn-primary' : 'btn-outline'}`} onClick={() => setShowPath((s) => !s)}><Route size={15} /> {showPath ? 'Hide path' : 'Show path'}</button>
        )}
        {perspective && perspective !== p.id && (
          <Link className="btn-outline btn-sm" to={`/finder?a=${perspective}&b=${p.id}`}>Relationship details</Link>
        )}
        {canEdit && <Link className="btn-outline btn-sm" to={`/edit/${p.id}`}><Pencil size={15} /> Edit</Link>}
      </div>

      {rel && showPath && (
        <div className="card p-4 fade-in">
          <div className="text-sm mb-3"><b>{shortName(p)}</b> is {shortName(graph.get(perspective!))}'s {rel.telugu ? <><b className="text-accent">{rel.telugu}</b><span className="text-muted"> ({rel.teluguNote ? `${rel.teluguNote}: ${rel.english}` : rel.english})</span></> : <><b className="text-accent">{rel.label.toLowerCase()}</b>{rel.chain && rel.chain.toLowerCase() !== rel.label.toLowerCase() ? <span className="text-muted"> ({rel.chain})</span> : null}</>}.</div>
          <RelationshipPath path={rel.path} commonAncestors={rel.commonAncestors} compact />
          {rel.notes.length > 0 && <ul className="mt-3 text-xs text-muted space-y-1">{rel.notes.map((n) => <li key={n}>• {n}</li>)}</ul>}
        </div>
      )}
      {!perspective && (
        <div className="rounded-xl bg-accent-soft text-sm p-3">
          <b className="text-accent">Tip:</b> Tap <b>This is me</b> on your own profile and every relationship will be described from your point of view.
        </div>
      )}

      {facts.length > 0 && (
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3">
          {facts.map(([Icon, k, v]) => (
            <div key={k} className="flex gap-2.5">
              <Icon size={17} className="text-muted shrink-0 mt-0.5" />
              <div className="min-w-0"><dt className="text-[11px] uppercase tracking-wider text-muted font-medium">{k}</dt><dd className="text-sm">{v}</dd></div>
            </div>
          ))}
        </dl>
      )}

      {(p.legal_name || p.alt_names) && (
        <div className="text-sm space-y-1">
          {p.legal_name && <div><span className="text-muted">Legal name:</span> {p.legal_name}</div>}
          {p.alt_names && <div><span className="text-muted">Also known as:</span> {p.alt_names}</div>}
        </div>
      )}

      {p.biography && (
        <section>
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted mb-1">Biography</h3>
          <p className="text-[15px] leading-relaxed whitespace-pre-line">{p.biography}</p>
        </section>
      )}

      {partners.length > 0 && (
        <section>
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted mb-2">Marriages & partnerships</h3>
          <div className="space-y-2">
            {partners.map(({ id, union: u }) => (
              <div key={u.id} className="rounded-xl border border-line p-3">
                <PersonLink id={id} note={u.status} />
                <div className="text-xs text-muted mt-1 flex flex-wrap gap-x-3 gap-y-1 pl-1">
                  <span className="inline-flex items-center gap-1"><Heart size={12} /> {u.marriage_date ? formatDate(u.marriage_date) : 'Date unknown'}</span>
                  {u.marriage_place && <span className="inline-flex items-center gap-1"><MapPin size={12} />{u.marriage_place}</span>}
                  {u.end_date && <span>Ended {formatDate(u.end_date)}</span>}
                  {u.notes && <span className="w-full">{u.notes}</span>}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
        <Group title="Parents" items={fam.parents.map((x) => ({ id: x.id, note: x.type === 'biological' ? undefined : x.type }))} />
        <Group title="Step-parents" items={fam.stepParents.map((id) => ({ id }))} />
        <Group title="Siblings" items={fam.siblings.map((s) => ({ id: s.id, note: s.half ? 'half-sibling' : undefined }))} />
        <Group title="Children" items={fam.children.map((x) => ({ id: x.id, note: x.type === 'biological' ? undefined : x.type }))} />
        <Group title="Grandparents" items={fam.grandparents.map((id) => ({ id }))} />
        <Group title="Grandchildren" items={fam.grandchildren.map((id) => ({ id }))} />
        <Group title="Uncles & aunts" items={fam.unclesAunts.map((id) => ({ id }))} />
        <Group title="Nephews & nieces" items={fam.nephews.map((id) => ({ id }))} />
        <Group title="First cousins" items={fam.cousins.map((id) => ({ id }))} />
      </section>

      {events.length > 0 && (
        <section>
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted mb-2">Life events</h3>
          <ul className="space-y-2">
            {events.map((e) => (
              <li key={e.id} className="text-sm"><span className="text-muted tabular-nums">{formatDate(e.event_date) || '—'}</span> · <b>{e.title}</b>{e.place && <span className="text-muted"> · {e.place}</span>}</li>
            ))}
          </ul>
        </section>
      )}

      {user && p.notes && (
        <section>
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted mb-1">Notes (family only)</h3>
          <p className="text-sm whitespace-pre-line">{p.notes}</p>
        </section>
      )}

      <button className="text-xs text-muted inline-flex items-center gap-1.5 hover:text-ink" onClick={() => { navigator.clipboard?.writeText(p.id); toast('Person ID copied'); }}>
        <Hash size={12} /> ID {p.id.slice(0, 8)}… <Copy size={11} />
      </button>
    </div>
  );
}
