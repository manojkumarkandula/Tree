import { useEffect, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { History, Copy, CalendarPlus, Undo2, Users, Plus, Download, Merge, RefreshCw, Trash2 } from 'lucide-react';
import { useApp } from '../store';
import { api, ApiError } from '../lib/api';
import { formatDate, lifespan, shortName } from '../lib/graph';
import { Avatar, Confirm, Empty, Field, PageHeader, PersonPicker, Stat } from '../components/ui';
import type { FamilyEvent } from '../lib/types';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'history', label: 'Change history' },
  { id: 'duplicates', label: 'Duplicates' },
  { id: 'events', label: 'Events' },
  { id: 'deleted', label: 'Deleted', admin: true },
];

export function AdminPage() {
  const { user, canEdit, isAdmin, authReady } = useApp();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'overview';
  if (!authReady) return null;
  if (!user) return <Navigate to="/login" replace />;
  if (!canEdit) return <Empty title="No editing permission">Ask an administrator to grant you the editor role.</Empty>;
  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-5 py-6">
      <PageHeader title="Admin dashboard" subtitle={`Signed in as ${user.email} · ${user.role}`}
        actions={<Link to="/edit/new" className="btn-primary btn-sm"><Plus size={15} /> Add person</Link>} />
      <div className="flex gap-1.5 overflow-x-auto scrollbar-none -mx-4 px-4 mb-5">
        {TABS.filter((t) => !t.admin || isAdmin).map((t) => (
          <button key={t.id} onClick={() => setParams({ tab: t.id })} className={`chip h-9 px-3.5 shrink-0 border ${tab === t.id ? 'bg-accent text-accent-ink border-accent' : 'bg-surface border-line'}`}>{t.label}</button>
        ))}
      </div>
      {tab === 'overview' && <Overview />}
      {tab === 'history' && <HistoryTab />}
      {tab === 'duplicates' && <Duplicates />}
      {tab === 'events' && <EventsTab />}
      {tab === 'deleted' && isAdmin && <Deleted />}
    </div>
  );
}

function Overview() {
  const { isAdmin, graph, queue } = useApp();
  const [s, setS] = useState<any>(null);
  useEffect(() => { if (isAdmin) api('/admin/stats').then(setS).catch(() => {}); }, [isAdmin]);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Stat label="People" value={graph.persons.size} />
        <Stat label="Pending sync" value={queue.length} />
        {s && <><Stat label="Users" value={s.users} /><Stat label="Changes logged" value={s.changes} /><Stat label="Photos" value={s.photos} /><Stat label="Deleted" value={s.deleted} /><Stat label="Demo people" value={s.demo} /><Stat label="Database" value={s.database === 'postgres' ? 'PostgreSQL' : 'Embedded'} /></>}
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <Link to="/edit/new" className="card p-4 hover:border-accent flex gap-3"><Plus className="text-accent" /> <div><b>Add a family member</b><div className="text-sm text-muted">Create a profile, then connect parents, spouses and children.</div></div></Link>
        <Link to="/admin?tab=duplicates" className="card p-4 hover:border-accent flex gap-3"><Copy className="text-accent" /> <div><b>Find duplicates</b><div className="text-sm text-muted">Review similar profiles and merge them safely.</div></div></Link>
        {isAdmin && <Link to="/admin/users" className="card p-4 hover:border-accent flex gap-3"><Users className="text-accent" /> <div><b>Users & permissions</b><div className="text-sm text-muted">Invite editors and administrators.</div></div></Link>}
        {isAdmin && <a href="/api/admin/export" className="card p-4 hover:border-accent flex gap-3"><Download className="text-accent" /> <div><b>Export backup</b><div className="text-sm text-muted">Download all family records as JSON.</div></div></a>}
      </div>
    </div>
  );
}

function HistoryTab() {
  const [rows, setRows] = useState<any[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => api('/history?limit=200').then(setRows).catch((e) => setErr((e as ApiError).message));
  useEffect(() => { load(); }, []);
  if (err) return <Empty title="Could not load history">{err}</Empty>;
  if (!rows) return <div className="text-muted text-sm">Loading…</div>;
  const describe = (r: any) => {
    const v = r.after ?? r.before;
    if (r.entity === 'person') return [v?.first_name, v?.last_name].filter(Boolean).join(' ') || r.entity_id.slice(0, 8);
    return r.entity_id.slice(0, 8);
  };
  return (
    <div className="card divide-y divide-line">
      <div className="flex justify-between items-center p-3"><span className="text-sm font-medium flex items-center gap-2"><History size={16} /> Latest {rows.length} changes</span><button className="icon-btn size-9" onClick={load} aria-label="Reload"><RefreshCw size={15} /></button></div>
      {rows.map((r) => (
        <details key={r.id} className="p-3 text-sm group">
          <summary className="cursor-pointer list-none flex flex-wrap gap-x-2 items-baseline">
            <span className={`chip ${r.action.startsWith('delete') ? 'bg-danger/10 text-danger' : r.action.startsWith('create') ? 'bg-ok/10 text-ok' : 'bg-surface-2'}`}>{r.action}</span>
            <span className="font-medium">{r.entity}</span><span>{describe(r)}</span>
            <span className="text-xs text-muted ml-auto">{r.user_email} · {new Date(r.created_at).toLocaleString()}</span>
          </summary>
          <pre className="mt-2 text-[11px] bg-surface-2 rounded-lg p-2 overflow-auto max-h-64">{JSON.stringify({ before: r.before, after: r.after }, null, 2)}</pre>
        </details>
      ))}
    </div>
  );
}

function Duplicates() {
  const { graph, refresh, toast } = useApp();
  const [pairs, setPairs] = useState<any[] | null>(null);
  const [manual, setManual] = useState<{ keep: string | null; remove: string | null }>({ keep: null, remove: null });
  const [confirm, setConfirm] = useState<null | { keep: string; remove: string }>(null);
  const load = () => api('/duplicates').then(setPairs).catch(() => setPairs([]));
  useEffect(() => { load(); }, []);
  const merge = async (keepId: string, removeId: string) => {
    try {
      const r = await api('/persons/merge', { body: { keepId, removeId } });
      toast(`Merged. ${r.filledFields.length} empty fields filled${r.skipped ? `, ${r.skipped} duplicate links dropped` : ''}.`, 'ok');
      await refresh(); load(); setManual({ keep: null, remove: null });
    } catch (e) { toast((e as ApiError).message, 'error'); }
  };
  const P = ({ id }: { id: string }) => { const p = graph.get(id); return p ? <div className="flex items-center gap-2 min-w-0"><Avatar person={p} size={32} /><div className="min-w-0"><div className="text-sm font-medium truncate">{shortName(p)}</div><div className="text-xs text-muted">{lifespan(p)} · {p.birth_place || '—'}</div></div></div> : null; };
  return (
    <div className="space-y-4">
      <div className="card p-4 space-y-3">
        <div className="font-semibold flex items-center gap-2"><Merge size={17} /> Merge two profiles</div>
        <p className="text-sm text-muted">All relationships move to the profile you keep. Empty fields are filled from the other profile. The merged profile is archived, not destroyed.</p>
        <div className="grid sm:grid-cols-2 gap-3">
          <PersonPicker label="Keep" value={manual.keep} onChange={(v) => setManual((m) => ({ ...m, keep: v }))} />
          <PersonPicker label="Merge into it (will be archived)" value={manual.remove} onChange={(v) => setManual((m) => ({ ...m, remove: v }))} exclude={manual.keep ? [manual.keep] : []} />
        </div>
        <button className="btn-primary btn-sm" disabled={!manual.keep || !manual.remove} onClick={() => setConfirm({ keep: manual.keep!, remove: manual.remove! })}>Review merge</button>
      </div>
      <h3 className="font-semibold">Suggested duplicates</h3>
      {!pairs ? <div className="text-sm text-muted">Scanning…</div> : pairs.length === 0 ? <Empty title="No likely duplicates found" /> : pairs.map((d) => (
        <div key={d.a.id + d.b.id} className="card p-3 grid sm:grid-cols-[1fr_1fr_auto] gap-3 items-center">
          <P id={d.a.id} /><P id={d.b.id} />
          <div className="flex items-center gap-2"><span className="chip bg-warn/15 text-warn">{d.score}% match</span>
            <button className="btn-outline btn-sm" onClick={() => setConfirm({ keep: d.a.id, remove: d.b.id })}>Merge</button></div>
        </div>
      ))}
      <Confirm open={!!confirm} onClose={() => setConfirm(null)} title="Merge profiles?" confirmLabel="Merge"
        message={confirm && <>Keep <b>{shortName(graph.get(confirm.keep))}</b> and merge <b>{shortName(graph.get(confirm.remove))}</b> into it. Relationships are moved; any that would duplicate or create a cycle are skipped. This is recorded in the change history.</>}
        onConfirm={() => confirm && merge(confirm.keep, confirm.remove)} />
    </div>
  );
}

function EventsTab() {
  const { graph, enqueue } = useApp();
  const empty = { title: '', type: 'milestone', event_date: '', place: '', description: '', person_id: null as string | null };
  const [f, setF] = useState(empty);
  const [del, setDel] = useState<FamilyEvent | null>(null);
  const events = [...graph.events].sort((a, b) => (b.event_date ?? '').localeCompare(a.event_date ?? ''));
  return (
    <div className="space-y-4">
      <form className="card p-4 grid sm:grid-cols-2 gap-3" onSubmit={async (e) => {
        e.preventDefault();
        if (!f.title.trim()) return;
        await enqueue('event.create', { body: { ...f, id: crypto.randomUUID(), event_date: f.event_date || null }, label: `Add event ${f.title}` });
        setF(empty);
      }}>
        <div className="sm:col-span-2 font-semibold flex items-center gap-2"><CalendarPlus size={17} /> Add a family event</div>
        <Field label="Title"><input className="input" required value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label="Type"><select className="input" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>
          {['migration', 'milestone', 'education', 'career', 'residence', 'other'].map((t) => <option key={t}>{t}</option>)}</select></Field>
        <Field label="Date"><input className="input" placeholder="YYYY-MM-DD" value={f.event_date} onChange={(e) => setF({ ...f, event_date: e.target.value })} /></Field>
        <Field label="Place"><input className="input" value={f.place} onChange={(e) => setF({ ...f, place: e.target.value })} /></Field>
        <div className="sm:col-span-2"><PersonPicker label="Person (optional)" value={f.person_id} onChange={(v) => setF({ ...f, person_id: v })} /></div>
        <div className="sm:col-span-2"><Field label="Description"><textarea className="input" rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field></div>
        <div className="sm:col-span-2 flex justify-end"><button className="btn-primary btn-sm"><Plus size={15} /> Add event</button></div>
      </form>
      <div className="card divide-y divide-line">
        {events.length === 0 && <Empty title="No custom events yet" />}
        {events.map((e) => (
          <div key={e.id} className="p-3 flex items-center gap-3 text-sm">
            <span className="text-muted w-24 shrink-0 tabular-nums">{formatDate(e.event_date) || '—'}</span>
            <div className="flex-1 min-w-0"><b>{e.title}</b> <span className="text-muted">· {e.type}{e.person_id ? ` · ${shortName(graph.get(e.person_id))}` : ''}</span></div>
            <button className="icon-btn size-9 text-muted" aria-label="Delete event" onClick={() => setDel(e)}><Trash2 size={15} /></button>
          </div>
        ))}
      </div>
      <Confirm open={!!del} onClose={() => setDel(null)} danger title="Delete event?" confirmLabel="Delete" message={del && <>Delete “{del.title}”?</>}
        onConfirm={() => del && enqueue('event.delete', { targetId: del.id, label: `Delete event ${del.title}` })} />
    </div>
  );
}

function Deleted() {
  const { refresh, toast } = useApp();
  const [rows, setRows] = useState<any[] | null>(null);
  const load = () => api('/persons-deleted').then(setRows).catch(() => setRows([]));
  useEffect(() => { load(); }, []);
  if (!rows) return <div className="text-sm text-muted">Loading…</div>;
  if (!rows.length) return <Empty title="Nothing has been deleted" />;
  return (
    <div className="card divide-y divide-line">
      {rows.map((r) => (
        <div key={r.id} className="p-3 flex items-center gap-3 text-sm">
          <div className="flex-1"><b>{r.first_name} {r.last_name}</b> <span className="text-muted">· {r.merged_into ? 'merged' : 'deleted'} {new Date(r.deleted_at).toLocaleDateString()}</span></div>
          <button className="btn-outline btn-sm" onClick={async () => { await api(`/persons/${r.id}/restore`, { method: 'POST' }); toast('Restored', 'ok'); await refresh(); load(); }}><Undo2 size={14} /> Restore</button>
        </div>
      ))}
    </div>
  );
}
