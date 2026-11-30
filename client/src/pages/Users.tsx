import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { UserPlus, Trash2, KeyRound } from 'lucide-react';
import { useApp } from '../store';
import { api, ApiError } from '../lib/api';
import { Confirm, Field, Modal, PageHeader, PersonPicker } from '../components/ui';
import { shortName } from '../lib/graph';

interface Row { id: string; email: string; display_name: string; role: 'viewer' | 'editor' | 'admin'; is_active: boolean; person_id: string | null; created_at: string; last_login_at: string | null }
const ROLE_HELP = {
  viewer: 'Can see private details of the family. Cannot edit.',
  editor: 'Can add, edit and delete family information.',
  admin: 'Full control, including users, settings and restoring deleted records.',
};

export function UsersPage() {
  const { isAdmin, user, toast, graph, authReady } = useApp();
  const [rows, setRows] = useState<Row[]>([]);
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ email: '', display_name: '', password: '', role: 'editor' });
  const [err, setErr] = useState<string | null>(null);
  const [del, setDel] = useState<Row | null>(null);
  const [pw, setPw] = useState<{ row: Row; value: string } | null>(null);
  const load = () => api<Row[]>('/users').then(setRows).catch(() => {});
  useEffect(() => { if (isAdmin) load(); }, [isAdmin]);
  if (!authReady) return null;
  if (!user) return <Navigate to="/login" replace />;
  if (!isAdmin) return <div className="p-8 text-center text-muted">Administrator access required.</div>;

  const patch = async (id: string, body: any) => {
    try { await api(`/users/${id}`, { method: 'PATCH', body }); toast('User updated', 'ok'); load(); } catch (e) { toast((e as ApiError).message, 'error'); }
  };

  return (
    <div className="mx-auto max-w-4xl px-4 sm:px-5 py-6">
      <PageHeader title="Users & permissions" subtitle="Signing in never grants editing on its own — roles are assigned here."
        actions={<button className="btn-primary btn-sm" onClick={() => setAdding(true)}><UserPlus size={15} /> Add user</button>} />
      <div className="grid sm:grid-cols-3 gap-2 mb-5 text-xs">
        {Object.entries(ROLE_HELP).map(([r, h]) => <div key={r} className="rounded-xl bg-surface-2 p-3"><b className="capitalize text-sm">{r}</b><div className="text-muted mt-0.5">{h}</div></div>)}
      </div>
      <div className="space-y-2">
        {rows.map((r) => (
          <div key={r.id} className={`card p-4 ${r.is_active ? '' : 'opacity-60'}`}>
            <div className="flex flex-wrap items-center gap-3">
              <div className="min-w-0 flex-1">
                <div className="font-medium truncate">{r.display_name || r.email} {r.id === user.id && <span className="chip bg-accent-soft text-accent ml-1">you</span>}</div>
                <div className="text-xs text-muted truncate">{r.email} · last sign-in {r.last_login_at ? new Date(r.last_login_at).toLocaleDateString() : 'never'}</div>
              </div>
              <select className="input h-9 w-auto text-sm" value={r.role} disabled={r.id === user.id} onChange={(e) => patch(r.id, { role: e.target.value })} aria-label="Role">
                <option value="viewer">Viewer</option><option value="editor">Editor</option><option value="admin">Administrator</option>
              </select>
              <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={r.is_active} disabled={r.id === user.id} onChange={(e) => patch(r.id, { is_active: e.target.checked })} /> Active</label>
              <button className="icon-btn size-9" title="Set password" aria-label="Set password" onClick={() => setPw({ row: r, value: '' })}><KeyRound size={16} /></button>
              {r.id !== user.id && <button className="icon-btn size-9 text-danger" aria-label="Delete user" onClick={() => setDel(r)}><Trash2 size={16} /></button>}
            </div>
            <div className="mt-3 max-w-sm">
              <PersonPicker value={r.person_id} onChange={(v) => patch(r.id, { person_id: v })} placeholder="Link to their profile in the tree (optional)" />
              {r.person_id && <div className="text-xs text-muted mt-1">Linked to {shortName(graph.get(r.person_id))}</div>}
            </div>
          </div>
        ))}
      </div>

      <Modal open={adding} onClose={() => setAdding(false)} title="Add user"
        footer={<><button className="btn-ghost" onClick={() => setAdding(false)}>Cancel</button><button className="btn-primary" onClick={async () => {
          setErr(null);
          try { await api('/users', { body: f }); setAdding(false); setF({ email: '', display_name: '', password: '', role: 'editor' }); toast('User created — share the password securely', 'ok'); load(); }
          catch (e) { setErr((e as ApiError).message); }
        }}>Create</button></>}>
        <div className="space-y-3">
          <Field label="Name"><input className="input" value={f.display_name} onChange={(e) => setF({ ...f, display_name: e.target.value })} /></Field>
          <Field label="Email"><input className="input" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
          <Field label="Temporary password" hint="At least 10 characters with letters and numbers. Ask them to change it after signing in."><input className="input" type="text" autoComplete="off" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
          <Field label="Role"><select className="input" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}><option value="viewer">Viewer</option><option value="editor">Editor</option><option value="admin">Administrator</option></select></Field>
          {err && <div className="text-sm text-danger">{err}</div>}
        </div>
      </Modal>
      <Modal open={!!pw} onClose={() => setPw(null)} title={`Set password for ${pw?.row.email}`}
        footer={<><button className="btn-ghost" onClick={() => setPw(null)}>Cancel</button><button className="btn-primary" onClick={async () => { await patch(pw!.row.id, { password: pw!.value }); setPw(null); }}>Save</button></>}>
        <input className="input" type="text" autoComplete="off" value={pw?.value ?? ''} onChange={(e) => setPw((p) => p && { ...p, value: e.target.value })} aria-label="New password" />
        <p className="text-xs text-muted mt-2">They will be signed out of all devices.</p>
      </Modal>
      <Confirm open={!!del} onClose={() => setDel(null)} danger title="Delete user?" confirmLabel="Delete user"
        message={<>Remove <b>{del?.email}</b>'s account. Family records they created are kept.</>}
        onConfirm={async () => { try { await api(`/users/${del!.id}`, { method: 'DELETE' }); load(); } catch (e) { toast((e as ApiError).message, 'error'); } }} />
    </div>
  );
}
