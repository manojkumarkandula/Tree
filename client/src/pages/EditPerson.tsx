import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Camera, Save, Trash2, Plus, X, UserPlus, Link2, ArrowLeft, CloudOff } from 'lucide-react';
import { useApp } from '../store';
import { api, ApiError, prepareImage } from '../lib/api';
import { fullName, shortName } from '../lib/graph';
import { Avatar, Confirm, Field, PersonPicker } from '../components/ui';
import type { Person, ParentType, Union, UnionStatus } from '../lib/types';
import { LoadState } from './LoadState';

const blank = {
  first_name: '', middle_name: '', last_name: '', legal_name: '', nickname: '', alt_names: '', gender: 'unknown', birth_date: '', death_date: '',
  is_living: true, birth_place: '', current_location: '', nationality: '', occupation: '', biography: '', notes: '', branch: '', photo_id: null as string | null, privacy: 'public', birth_order: '' as string,
};
type Form = typeof blank;
const PC_TYPES: ParentType[] = ['biological', 'adoptive', 'step', 'foster', 'guardian'];
const STATUSES: UnionStatus[] = ['married', 'divorced', 'separated', 'widowed', 'partnership', 'engaged', 'annulled'];
const SIB_TYPES: ParentType[] = ['biological', 'adoptive'];
const DATE_RE = /^$|^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$/;

export function EditPersonPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const { data, graph, canEdit, enqueue, toast, connected: online, user, authReady } = useApp();
  const nav = useNavigate();
  const isNew = id === 'new';
  const existing = !isNew && id ? graph.get(id) : undefined;
  const linkAs = params.get('as') as 'parent' | 'child' | 'spouse' | 'sibling' | null;
  const linkOf = params.get('of');
  const [form, setForm] = useState<Form>(blank);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [uploading, setUploading] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const [linkType, setLinkType] = useState<ParentType>('biological');
  const linkSiblings = useLinkSiblings();

  useEffect(() => {
    if (existing) {
      const f: any = { ...blank };
      for (const k of Object.keys(blank)) f[k] = (existing as any)[k] ?? (blank as any)[k];
      f.birth_date = existing.birth_date ?? ''; f.death_date = existing.death_date ?? '';
      f.birth_order = existing.birth_order ? String(existing.birth_order) : '';
      setForm(f);
    } else if (isNew && linkOf && graph.get(linkOf)) {
      const of = graph.get(linkOf)!;
      setForm({ ...blank, last_name: linkAs === 'spouse' ? '' : of.last_name, branch: of.branch });
    }
  }, [existing?.id, existing?.version, isNew]); // eslint-disable-line

  if (!authReady) return null;
  if (!user) return <Navigate to="/login" replace />;
  if (!canEdit) return <div className="max-w-md mx-auto p-8 text-center text-sm text-muted">Your account does not have editing permission. An administrator can grant you the editor role.</div>;
  if (!data) return <LoadState />;
  if (!isNew && !existing) return <div className="p-8 text-center text-muted">Person not found.</div>;

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const validate = () => {
    const e: Record<string, string> = {};
    if (!form.first_name.trim() && !form.last_name.trim() && !form.nickname.trim()) e.first_name = 'Enter at least a first name, surname or nickname.';
    if (!DATE_RE.test(form.birth_date)) e.birth_date = 'Use YYYY, YYYY-MM or YYYY-MM-DD';
    if (!DATE_RE.test(form.death_date)) e.death_date = 'Use YYYY, YYYY-MM or YYYY-MM-DD';
    if (form.birth_date && form.death_date && form.death_date < form.birth_date) e.death_date = 'Death date is before birth date.';
    setErrors(e);
    return !Object.keys(e).length;
  };

  const save = async () => {
    if (!validate()) return;
    const body: any = { ...form, birth_date: form.birth_date || null, death_date: form.death_date || null, birth_order: form.birth_order ? Number(form.birth_order) : null, is_living: form.death_date ? false : form.is_living };
    if (isNew) {
      const newId = crypto.randomUUID();
      body.id = newId;
      if (linkAs && linkOf && linkAs !== 'sibling') body.link = { as: linkAs, personId: linkOf, type: linkAs === 'spouse' ? undefined : linkType };
      await enqueue('person.create', { body, label: `Add ${body.first_name || body.last_name}` });
      if (linkAs === 'sibling' && linkOf) await linkSiblings(linkOf, newId, linkType);
      nav(`/person/${newId}`, { replace: true });
    } else {
      body.version = existing!.version;
      if (await enqueue('person.update', { targetId: existing!.id, body, label: `Edit ${shortName(existing)}` })) toast('Profile saved', 'ok');
      nav(`/person/${existing!.id}`);
    }
  };

  const upload = async (file?: File) => {
    if (!file) return;
    if (!online) { toast('Photo uploads need an internet connection.', 'error'); return; }
    setUploading(true);
    try {
      const blob = await prepareImage(file);
      const r = await api<{ id: string }>('/photos', { method: 'POST', raw: blob, contentType: 'image/jpeg' });
      set('photo_id', r.id);
      toast('Photo uploaded — remember to save', 'ok');
    } catch (e) { toast((e as ApiError).message || 'Upload failed', 'error'); } finally { setUploading(false); }
  };

  const preview: Person = { ...(existing ?? ({} as Person)), ...(form as any), id: existing?.id ?? 'new', _access: 'full' };
  const of = linkOf ? graph.get(linkOf) : null;

  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-5 py-5">
      <button className="btn-ghost btn-sm -ml-2 mb-2" onClick={() => nav(-1)}><ArrowLeft size={16} /> Back</button>
      <h1 className="font-display text-2xl sm:text-3xl font-semibold">{isNew ? 'Add family member' : `Edit ${fullName(existing)}`}</h1>
      {isNew && of && linkAs && (
        <div className="mt-3 rounded-xl bg-accent-soft p-3 text-sm flex flex-wrap items-center gap-2">
          <Link2 size={16} className="text-accent" /> Will be added as <b>{linkAs}</b> of <b>{shortName(of)}</b>
          {linkAs !== 'spouse' && (
            <select className="input h-9 w-auto text-sm ml-auto" value={linkType} onChange={(e) => setLinkType(e.target.value as ParentType)} aria-label="Relationship type">
              {(linkAs === 'sibling' ? SIB_TYPES : PC_TYPES).map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          )}
          {linkAs === 'sibling' && <SiblingNote personId={of.id} />}
        </div>
      )}
      {!online && <div className="mt-3 rounded-xl bg-warn/12 text-warn p-3 text-sm flex gap-2"><CloudOff size={16} /> You are offline. Changes are saved on this device and synchronised later.</div>}

      <div className="card p-5 mt-4 space-y-5">
        <div className="flex items-center gap-4">
          <Avatar person={preview} size={72} />
          <label className={`btn-outline btn-sm cursor-pointer ${uploading ? 'opacity-50' : ''}`}>
            <Camera size={15} /> {uploading ? 'Uploading…' : form.photo_id ? 'Change photo' : 'Add photo'}
            <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
          </label>
          {form.photo_id && <button className="btn-ghost btn-sm" onClick={() => set('photo_id', null)}>Remove</button>}
        </div>

        <div className="grid sm:grid-cols-3 gap-3">
          <Field label="First name"><input className="input" value={form.first_name} onChange={(e) => set('first_name', e.target.value)} /></Field>
          <Field label="Middle name"><input className="input" value={form.middle_name} onChange={(e) => set('middle_name', e.target.value)} /></Field>
          <Field label="Last name / surname"><input className="input" value={form.last_name} onChange={(e) => set('last_name', e.target.value)} /></Field>
        </div>
        {errors.first_name && <div className="text-sm text-danger -mt-3">{errors.first_name}</div>}
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Complete legal name"><input className="input" value={form.legal_name} onChange={(e) => set('legal_name', e.target.value)} /></Field>
          <Field label="Nickname"><input className="input" value={form.nickname} onChange={(e) => set('nickname', e.target.value)} /></Field>
        </div>
        <Field label="Alternative names" hint="Maiden names, spellings, names in other languages"><input className="input" value={form.alt_names} onChange={(e) => set('alt_names', e.target.value)} /></Field>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Field label="Gender">
            <select className="input" value={form.gender} onChange={(e) => set('gender', e.target.value)}>
              <option value="male">Male</option><option value="female">Female</option><option value="other">Other</option><option value="unknown">Prefer not to say</option>
            </select>
          </Field>
          <Field label="Status">
            <select className="input" value={form.death_date || !form.is_living ? 'deceased' : 'living'} onChange={(e) => set('is_living', e.target.value === 'living')}>
              <option value="living">Living</option><option value="deceased">Deceased</option>
            </select>
          </Field>
          <Field label="Date of birth" hint={errors.birth_date}><input className={`input ${errors.birth_date ? 'border-danger' : ''}`} placeholder="YYYY-MM-DD" inputMode="numeric" value={form.birth_date} onChange={(e) => set('birth_date', e.target.value)} /></Field>
          <Field label="Date of death" hint={errors.death_date}><input className={`input ${errors.death_date ? 'border-danger' : ''}`} placeholder="YYYY or blank" inputMode="numeric" value={form.death_date} onChange={(e) => set('death_date', e.target.value)} /></Field>
        </div>
        <p className="text-xs text-muted -mt-3">Partial dates are fine: “1932” or “1932-04”. Leave blank if unknown.</p>
        <BirthOrderField value={form.birth_order} onChange={(v) => set('birth_order', v)} selfId={existing?.id ?? null} linkAs={linkAs} linkOf={linkOf} />
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label="Place of birth"><input className="input" value={form.birth_place} onChange={(e) => set('birth_place', e.target.value)} /></Field>
          <Field label="Current location"><input className="input" value={form.current_location} onChange={(e) => set('current_location', e.target.value)} /></Field>
          <Field label="Nationality"><input className="input" value={form.nationality} onChange={(e) => set('nationality', e.target.value)} /></Field>
          <Field label="Occupation"><input className="input" value={form.occupation} onChange={(e) => set('occupation', e.target.value)} /></Field>
          <Field label="Family branch" hint="Used for search filters, e.g. a surname line"><input className="input" value={form.branch} onChange={(e) => set('branch', e.target.value)} /></Field>
          <Field label="Privacy for public visitors">
            <select className="input" value={form.privacy} onChange={(e) => set('privacy', e.target.value)}>
              <option value="public">Public — full profile</option>
              <option value="limited">Limited — name and birth year only</option>
              <option value="private">Private — hidden from public</option>
            </select>
          </Field>
        </div>
        <Field label="Biography / personal history"><textarea className="input" rows={5} value={form.biography} onChange={(e) => set('biography', e.target.value)} /></Field>
        <Field label="Additional notes" hint="Only visible to signed-in family members"><textarea className="input" rows={3} value={form.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
      </div>

      <div className="sticky bottom-20 md:bottom-4 mt-4 flex gap-2 justify-end card p-2">
        {!isNew && <button className="btn-ghost text-danger mr-auto" onClick={() => setConfirmDel(true)}><Trash2 size={16} /> Delete</button>}
        <button className="btn-ghost" onClick={() => nav(-1)}>Cancel</button>
        <button className="btn-primary" onClick={save}><Save size={16} /> {isNew ? 'Add person' : 'Save changes'}</button>
      </div>

      {existing && <RelationshipsEditor person={existing} />}

      <Confirm open={confirmDel} onClose={() => setConfirmDel(false)} danger confirmLabel="Delete person" title={`Delete ${shortName(existing)}?`}
        message={<>This removes <b>{shortName(existing)}</b> from the tree. Other people and their relationships are not affected, and an administrator can restore this profile from the admin dashboard.</>}
        onConfirm={async () => { await enqueue('person.delete', { targetId: existing!.id, label: `Delete ${shortName(existing)}` }); nav('/'); }} />
    </div>
  );
}

function RelationshipsEditor({ person }: { person: Person }) {
  const { graph, enqueue, toast } = useApp();
  const [adding, setAdding] = useState<null | 'parent' | 'child' | 'spouse' | 'sibling'>(null);
  const linkSiblings = useLinkSiblings();
  const [pick, setPick] = useState<string | null>(null);
  const [type, setType] = useState<ParentType>('biological');
  const [confirm, setConfirm] = useState<null | { label: string; run: () => void }>(null);
  const parents = graph.parentsOf(person.id);
  const children = graph.childrenOf(person.id);
  const partners = graph.partnersOf(person.id);
  const siblings = graph.siblingsOf(person.id);
  const exclude = useMemo(() => [person.id, ...parents.map((p) => p.id), ...children.map((c) => c.id), ...(adding === 'spouse' ? partners.map((p) => p.id) : []), ...(adding === 'sibling' ? siblings.map((s) => s.id) : [])], [person.id, parents, children, partners, siblings, adding]);

  const connect = async () => {
    if (!pick || !adding) return;
    if (adding === 'sibling') {
      if (graph.ancestorIds(person.id).has(pick) || graph.descendantIds(person.id).has(pick)) return toast('An ancestor or descendant cannot be added as a sibling.', 'error');
      await linkSiblings(person.id, pick, type);
    } else if (adding === 'spouse') {
      if (graph.ancestorIds(person.id).has(pick) || graph.descendantIds(person.id).has(pick)) return toast('An ancestor or descendant cannot be added as a spouse.', 'error');
      await enqueue('union.create', { body: { id: crypto.randomUUID(), partner1_id: person.id, partner2_id: pick, status: 'married' }, label: `Marriage: ${shortName(person)} & ${shortName(graph.get(pick))}` });
    } else {
      const parent = adding === 'parent' ? pick : person.id;
      const child = adding === 'parent' ? person.id : pick;
      if (graph.ancestorIds(parent).has(child)) return toast('That would make someone their own ancestor — not allowed.', 'error');
      if (graph.kinParents(child).length >= 2 && type === 'biological' && adding === 'parent') toast('Note: this person already has two recorded parents.', 'info');
      await enqueue('pc.create', { body: { id: crypto.randomUUID(), parent_id: parent, child_id: child, type }, label: `Link ${shortName(graph.get(parent))} → ${shortName(graph.get(child))}` });
    }
    setAdding(null); setPick(null); setType('biological');
  };

  const Row = ({ id, children: right }: { id: string; children: React.ReactNode }) => {
    const x = graph.get(id);
    if (!x) return null;
    return (
      <div className="flex items-center gap-2.5 py-2">
        <Avatar person={x} size={34} />
        <Link to={`/person/${id}`} className="text-sm font-medium flex-1 min-w-0 truncate hover:underline">{shortName(x)}</Link>
        {right}
      </div>
    );
  };

  return (
    <div className="card p-5 mt-6 space-y-6">
      <h2 className="font-display text-xl font-semibold">Relationships</h2>
      <p className="text-sm text-muted -mt-4">Relationships are stored once and shown from both sides automatically.</p>

      <section>
        <div className="flex items-center justify-between"><h3 className="font-semibold">Parents</h3>
          <div className="flex gap-1">
            <button className="btn-ghost btn-sm" onClick={() => setAdding('parent')}><Link2 size={14} /> Existing</button>
            <Link className="btn-ghost btn-sm" to={`/edit/new?as=parent&of=${person.id}`}><UserPlus size={14} /> New</Link>
          </div></div>
        {parents.length === 0 && <p className="text-sm text-muted py-1">No parents recorded (unknown parents are fine).</p>}
        {parents.map((p) => (
          <Row key={p.edgeId} id={p.id}>
            <select className="input h-9 w-auto text-xs" value={p.type} aria-label="Parent type" onChange={(e) => enqueue('pc.update', { targetId: p.edgeId, body: { type: e.target.value }, label: 'Change parent type' })}>
              {PC_TYPES.map((t) => <option key={t}>{t}</option>)}
            </select>
            <button className="icon-btn size-9 text-muted" aria-label="Remove link" onClick={() => setConfirm({ label: `Remove ${shortName(graph.get(p.id))} as a parent of ${shortName(person)}?`, run: () => enqueue('pc.delete', { targetId: p.edgeId, label: 'Remove parent link' }) })}><X size={16} /></button>
          </Row>
        ))}
      </section>

      <section>
        <div className="flex items-center justify-between"><h3 className="font-semibold">Spouses & partners</h3>
          <div className="flex gap-1">
            <button className="btn-ghost btn-sm" onClick={() => setAdding('spouse')}><Link2 size={14} /> Existing</button>
            <Link className="btn-ghost btn-sm" to={`/edit/new?as=spouse&of=${person.id}`}><UserPlus size={14} /> New</Link>
          </div></div>
        {partners.length === 0 && <p className="text-sm text-muted py-1">No marriages recorded.</p>}
        {partners.map(({ id, union }) => <UnionEditor key={union.id} union={union} otherId={id} onRemove={() => setConfirm({ label: `Delete this marriage record between ${shortName(person)} and ${shortName(graph.get(id))}? Both people remain in the tree.`, run: () => enqueue('union.delete', { targetId: union.id, label: 'Delete marriage record' }) })} />)}
      </section>

      <section>
        <div className="flex items-center justify-between"><h3 className="font-semibold">Brothers & sisters</h3>
          <div className="flex gap-1">
            <button className="btn-ghost btn-sm" onClick={() => setAdding('sibling')}><Link2 size={14} /> Existing</button>
            <Link className="btn-ghost btn-sm" to={`/edit/new?as=sibling&of=${person.id}`}><UserPlus size={14} /> New</Link>
          </div></div>
        {siblings.length === 0 && <p className="text-sm text-muted py-1">No siblings recorded.</p>}
        {siblings.map((s) => (
          <Row key={s.id} id={s.id}><span className="text-xs text-muted">{[orderLabel(graph.get(s.id)?.birth_order), s.half ? 'half-sibling' : 'sibling'].filter(Boolean).join(' · ')}</span></Row>
        ))}
        {siblings.length > 0 && <p className="text-xs text-muted pt-1">Listed eldest first. Set each person's “Child number” above to fix the order when birth dates are unknown. Siblings are connected through their shared parents. To unlink one, remove the parent link on their profile.</p>}
      </section>

      <section>
        <div className="flex items-center justify-between"><h3 className="font-semibold">Children</h3>
          <div className="flex gap-1">
            <button className="btn-ghost btn-sm" onClick={() => setAdding('child')}><Link2 size={14} /> Existing</button>
            <Link className="btn-ghost btn-sm" to={`/edit/new?as=child&of=${person.id}`}><UserPlus size={14} /> New</Link>
          </div></div>
        {children.length === 0 && <p className="text-sm text-muted py-1">No children recorded.</p>}
        {children.map((c) => (
          <Row key={c.edgeId} id={c.id}>
            <span className="text-xs text-muted">{c.type}</span>
            <button className="icon-btn size-9 text-muted" aria-label="Remove link" onClick={() => setConfirm({ label: `Remove ${shortName(graph.get(c.id))} as a child of ${shortName(person)}?`, run: () => enqueue('pc.delete', { targetId: c.edgeId, label: 'Remove child link' }) })}><X size={16} /></button>
          </Row>
        ))}
      </section>

      {adding && (
        <div className="rounded-2xl border border-accent/40 bg-accent-soft/40 p-4 space-y-3 fade-in">
          <div className="text-sm font-medium">Connect an existing person as {adding === 'spouse' ? 'a spouse/partner' : `a ${adding}`} of {shortName(person)}</div>
          <PersonPicker value={pick} onChange={setPick} exclude={exclude} autoFocus />
          {adding !== 'spouse' && (
            <select className="input" value={type} onChange={(e) => setType(e.target.value as ParentType)} aria-label="Relationship type">
              {(adding === 'sibling' ? SIB_TYPES : PC_TYPES).map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          )}
          {adding === 'sibling' && <SiblingNote personId={person.id} otherId={pick} />}
          <div className="flex gap-2 justify-end">
            <button className="btn-ghost btn-sm" onClick={() => { setAdding(null); setPick(null); }}>Cancel</button>
            <button className="btn-primary btn-sm" disabled={!pick} onClick={connect}><Plus size={15} /> Connect</button>
          </div>
        </div>
      )}
      <Confirm open={!!confirm} onClose={() => setConfirm(null)} danger title="Remove relationship" confirmLabel="Remove" message={confirm?.label} onConfirm={() => confirm?.run()} />
    </div>
  );
}

function UnionEditor({ union, otherId, onRemove }: { union: Union; otherId: string; onRemove: () => void }) {
  const { graph, enqueue, toast } = useApp();
  const [u, setU] = useState({ status: union.status, marriage_date: union.marriage_date ?? '', marriage_place: union.marriage_place, end_date: union.end_date ?? '', notes: union.notes });
  const [open, setOpen] = useState(false);
  const other = graph.get(otherId);
  const save = async () => {
    if (!DATE_RE.test(u.marriage_date) || !DATE_RE.test(u.end_date)) return toast('Dates must be YYYY, YYYY-MM or YYYY-MM-DD', 'error');
    await enqueue('union.update', { targetId: union.id, body: { ...u, marriage_date: u.marriage_date || null, end_date: u.end_date || null, version: union.version }, label: 'Edit marriage' });
    setOpen(false);
  };
  return (
    <div className="rounded-xl border border-line my-2">
      <button className="w-full flex items-center gap-2.5 p-2.5 text-left" onClick={() => setOpen((o) => !o)}>
        {other && <Avatar person={other} size={34} />}
        <div className="flex-1 min-w-0"><div className="text-sm font-medium truncate">{shortName(other)}</div><div className="text-xs text-muted">{union.status}{union.marriage_date ? ` · ${union.marriage_date}` : ''}</div></div>
        <span className="text-xs text-accent">{open ? 'Close' : 'Edit'}</span>
      </button>
      {open && (
        <div className="p-3 pt-0 grid grid-cols-2 gap-2">
          <select className="input col-span-2" value={u.status} onChange={(e) => setU({ ...u, status: e.target.value as UnionStatus })} aria-label="Marriage status">
            {STATUSES.map((s) => <option key={s}>{s}</option>)}
          </select>
          <input className="input" placeholder="Marriage date" value={u.marriage_date} onChange={(e) => setU({ ...u, marriage_date: e.target.value })} aria-label="Marriage date" />
          <input className="input" placeholder="Divorce / end date" value={u.end_date} onChange={(e) => setU({ ...u, end_date: e.target.value })} aria-label="End date" />
          <input className="input col-span-2" placeholder="Marriage location" value={u.marriage_place} onChange={(e) => setU({ ...u, marriage_place: e.target.value })} aria-label="Marriage location" />
          <textarea className="input col-span-2" rows={2} placeholder="Additional information" value={u.notes} onChange={(e) => setU({ ...u, notes: e.target.value })} aria-label="Notes" />
          <div className="col-span-2 flex justify-between">
            <button className="btn-ghost btn-sm text-danger" onClick={onRemove}><Trash2 size={14} /> Delete record</button>
            <button className="btn-primary btn-sm" onClick={save}><Save size={14} /> Save</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** How `b` becomes a sibling of `a`: which parents each needs, or a placeholder parent when neither has any recorded. */
function siblingPlan(graph: ReturnType<typeof useApp>['graph'], a: string, b: string | null) {
  const pa = graph.kinParents(a).map((p) => p.id);
  const pb = b ? graph.kinParents(b).map((p) => p.id) : [];
  if (pa.length) return { shared: pa, toA: [] as string[], toB: pa.filter((x) => !pb.includes(x)), placeholder: false };
  if (pb.length) return { shared: pb, toA: pb, toB: [] as string[], placeholder: false };
  return { shared: [] as string[], toA: [] as string[], toB: [] as string[], placeholder: true };
}

/** Siblings are stored through shared parents: link both people to the same parents, adding an "Unknown parent" if none are recorded. */
function useLinkSiblings() {
  const { graph, enqueue } = useApp();
  return async (a: string, b: string, type: ParentType) => {
    const plan = siblingPlan(graph, a, b);
    const link = (parent: string, child: string) => enqueue('pc.create', { body: { id: crypto.randomUUID(), parent_id: parent, child_id: child, type }, label: `Link ${shortName(graph.get(parent)) || 'parent'} → ${shortName(graph.get(child)) || 'child'}` });
    if (plan.placeholder) {
      const pid = crypto.randomUUID();
      const of = graph.get(a);
      await enqueue('person.create', { body: { id: pid, nickname: 'Unknown parent', last_name: of?.last_name ?? '', branch: of?.branch ?? '', gender: 'unknown', privacy: 'public' }, label: 'Add unknown parent' });
      await link(pid, a);
      await link(pid, b);
      return;
    }
    for (const p of plan.toA) await link(p, a);
    for (const p of plan.toB) await link(p, b);
  };
}

function SiblingNote({ personId, otherId = null }: { personId: string; otherId?: string | null }) {
  const { graph } = useApp();
  const plan = siblingPlan(graph, personId, otherId);
  const names = plan.shared.map((id) => shortName(graph.get(id))).join(' & ');
  return (
    <p className="w-full text-xs text-muted">
      {plan.placeholder
        ? <>No parents are recorded yet, so an <b>Unknown parent</b> will be added to connect them. You can name that person later.</>
        : <>They will share parents: <b>{names}</b>.</>}
    </p>
  );
}

const nth = (n: number) => n + (n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th');
const orderLabel = (n?: number | null) => (n ? `${nth(n)} child` : '');

/** "Which child of their parents is this person?" — 1st (eldest), 2nd… Shows which numbers siblings already use. */
function BirthOrderField({ value, onChange, selfId, linkAs, linkOf }: { value: string; onChange: (v: string) => void; selfId: string | null; linkAs: string | null; linkOf: string | null }) {
  const { graph } = useApp();
  // the brothers and sisters this person has (or will have once saved)
  let sibs: string[] = [];
  if (selfId) sibs = graph.siblingsOf(selfId).map((s) => s.id);
  else if (linkOf && linkAs === 'sibling') sibs = [linkOf, ...graph.siblingsOf(linkOf).map((s) => s.id)];
  else if (linkOf && linkAs === 'child') sibs = graph.kinChildren(linkOf).map((c) => c.id);
  const taken = new Map<number, string[]>();
  for (const id of sibs) {
    const n = graph.get(id)?.birth_order;
    if (n) taken.set(n, [...(taken.get(n) ?? []), graph.get(id)!.first_name || shortName(graph.get(id))]);
  }
  const max = Math.max(12, sibs.length + 2, ...taken.keys());
  const clash = value ? taken.get(Number(value)) : undefined;
  const ordered = graph.sortByAge(sibs.map((id) => ({ id })));
  return (
    <div className="grid sm:grid-cols-2 gap-3 items-start">
      <Field label="Child number" hint={clash ? `${clash.join(', ')} is also set as ${nth(Number(value))}` : 'Which child of their parents — 1st is the eldest'}>
        <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">Not known</option>
          {Array.from({ length: max }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>{nth(n)}{n === 1 ? ' (eldest)' : ''}{taken.has(n) ? ` — ${taken.get(n)!.join(', ')}` : ''}</option>
          ))}
        </select>
      </Field>
      {ordered.length > 0 && (
        <div className="text-xs text-muted sm:pt-7">
          <span className="font-medium text-ink">Siblings, eldest first: </span>
          {ordered.map((s) => { const p = graph.get(s.id); return `${p?.first_name || shortName(p)}${p?.birth_order ? ` (${nth(p.birth_order)})` : ''}`; }).join(', ')}
        </div>
      )}
    </div>
  );
}
