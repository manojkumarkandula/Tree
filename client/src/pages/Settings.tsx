import { useEffect, useState } from 'react';
import { Monitor, Moon, Sun, Database, Trash2, KeyRound } from 'lucide-react';
import { useApp } from '../store';
import { api, ApiError } from '../lib/api';
import { store } from '../lib/offline';
import { shortName } from '../lib/graph';
import { Confirm, Field, PageHeader } from '../components/ui';
import { PerspectiveButton } from '../components/AppShell';
import type { Settings } from '../lib/types';

export function SettingsPage() {
  const { theme, setTheme, kinLang, setKinLang, perspective, graph, isAdmin, user, data, refresh, toast, queue } = useApp();
  const [s, setS] = useState<Settings | null>(null);
  const [confirm, setConfirm] = useState<null | 'clear' | 'cache'>(null);
  const [pw, setPw] = useState({ current: '', next: '' });
  useEffect(() => { if (data) setS(data.settings); }, [data]);
  const hasDemo = data?.persons.some((p) => p.is_demo);

  return (
    <div className="mx-auto max-w-2xl px-4 sm:px-5 py-6 space-y-5">
      <PageHeader title="Settings" />
      <section className="card p-5 space-y-4">
        <h2 className="font-semibold">On this device</h2>
        <div>
          <div className="label">Appearance</div>
          <div className="grid grid-cols-3 gap-2">
            {([['light', Sun, 'Light'], ['dark', Moon, 'Dark'], ['system', Monitor, 'System']] as const).map(([v, Icon, l]) => (
              <button key={v} onClick={() => setTheme(v)} className={`btn-outline ${theme === v ? 'border-accent text-accent' : ''}`}><Icon size={16} />{l}</button>
            ))}
          </div>
        </div>
        <div>
          <div className="label">Relationship names</div>
          <div className="grid grid-cols-2 gap-2">
            {([['te', 'Telugu + English'], ['en', 'English only']] as const).map(([v, l]) => (
              <button key={v} onClick={() => setKinLang(v)} className={`btn-outline ${kinLang === v ? 'border-accent text-accent' : ''}`}>{l}</button>
            ))}
          </div>
          <p className="text-xs text-muted mt-1.5">{kinLang === 'te' ? 'For example: Babai (father’s younger brother).' : 'For example: Paternal uncle.'}</p>
        </div>
        <div>
          <div className="label">Your perspective</div>
          <PerspectiveButton full />
          <p className="text-xs text-muted mt-1.5">{perspective ? `Relationships are described from ${shortName(graph.get(perspective))}'s point of view.` : 'Not set.'}</p>
        </div>
        <div>
          <div className="label">Offline data</div>
          <button className="btn-outline btn-sm" onClick={() => setConfirm('cache')}><Database size={15} /> Clear downloaded family data</button>
          <p className="text-xs text-muted mt-1.5">Removes the cached copy of the tree from this device. Pending changes ({queue.length}) are kept.</p>
        </div>
      </section>

      {user && (
        <section className="card p-5 space-y-3">
          <h2 className="font-semibold flex items-center gap-2"><KeyRound size={17} /> Change password</h2>
          <input className="input" type="password" placeholder="Current password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} aria-label="Current password" />
          <input className="input" type="password" placeholder="New password (10+ characters, letters and numbers)" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} aria-label="New password" />
          <button className="btn-primary btn-sm" disabled={!pw.current || !pw.next} onClick={async () => {
            try { await api('/auth/change-password', { body: pw }); setPw({ current: '', next: '' }); toast('Password changed. Other devices were signed out.', 'ok'); }
            catch (e) { toast((e as ApiError).message, 'error'); }
          }}>Update password</button>
        </section>
      )}

      {isAdmin && s && (
        <section className="card p-5 space-y-4">
          <h2 className="font-semibold">Application (administrator)</h2>
          <Field label="Site name"><input className="input" value={s.siteName} onChange={(e) => setS({ ...s, siteName: e.target.value })} /></Field>
          <Field label="Homepage heading"><input className="input" value={s.tagline} onChange={(e) => setS({ ...s, tagline: e.target.value })} /></Field>
          <label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1" checked={s.allowPublicView} onChange={(e) => setS({ ...s, allowPublicView: e.target.checked })} />
            <span><b>Public viewing</b><br /><span className="text-muted">Anyone with the link can explore the tree without signing in.</span></span></label>
          <label className="flex items-start gap-3 text-sm"><input type="checkbox" className="mt-1" checked={s.hideLivingFromPublic} onChange={(e) => setS({ ...s, hideLivingFromPublic: e.target.checked })} />
            <span><b>Protect living people</b><br /><span className="text-muted">Public visitors only see names and birth years of living people.</span></span></label>
          <button className="btn-primary btn-sm" onClick={async () => { try { await api('/settings', { method: 'PUT', body: s }); await refresh(); toast('Settings saved', 'ok'); } catch (e) { toast((e as ApiError).message, 'error'); } }}>Save settings</button>

          {hasDemo && (
            <div className="pt-4 border-t border-line space-y-2">
              <div className="label">Demonstration data</div>
              <button className="btn-outline btn-sm text-danger" onClick={() => setConfirm('clear')}><Trash2 size={15} /> Remove demo family</button>
              <p className="text-xs text-muted">Demo records are flagged separately — removing them never touches your real family data.</p>
            </div>
          )}
        </section>
      )}

      <Confirm open={confirm === 'clear'} onClose={() => setConfirm(null)} danger title="Remove demonstration data?" confirmLabel="Remove demo data"
        message="All people, relationships and events marked as demo data will be permanently deleted. Records you added yourself are kept."
        onConfirm={async () => { const r = await api('/admin/demo/clear', { method: 'POST' }); toast(`Removed ${r.removed} demo people`, 'ok'); refresh(); }} />
      <Confirm open={confirm === 'cache'} onClose={() => setConfirm(null)} title="Clear offline data?" confirmLabel="Clear"
        message="The tree will be downloaded again next time you are online."
        onConfirm={async () => { await store.clearSnapshot(); toast('Offline copy cleared'); refresh(); }} />
    </div>
  );
}
