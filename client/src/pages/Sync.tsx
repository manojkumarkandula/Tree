import { Link } from 'react-router-dom';
import { Wifi, WifiOff, RefreshCw, CheckCircle2, AlertTriangle, CloudUpload, Lock, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useApp } from '../store';
import { Confirm, PageHeader } from '../components/ui';

export function SyncPage() {
  const { connected: online, queue, syncing, flush, refresh, lastSynced, fromCache, resolveConflict, retryOp, discardOp, data } = useApp();
  const [discard, setDiscard] = useState<string | null>(null);
  const statusInfo = {
    pending: { label: 'Waiting to sync', cls: 'bg-surface-2 text-muted', icon: CloudUpload },
    syncing: { label: 'Syncing…', cls: 'bg-accent-soft text-accent', icon: RefreshCw },
    conflict: { label: 'Conflict', cls: 'bg-warn/15 text-warn', icon: AlertTriangle },
    failed: { label: 'Rejected by server', cls: 'bg-danger/10 text-danger', icon: AlertTriangle },
    auth: { label: 'Sign-in required', cls: 'bg-warn/15 text-warn', icon: Lock },
  } as const;

  return (
    <div className="mx-auto max-w-2xl px-4 sm:px-5 py-6 space-y-4">
      <PageHeader title="Offline & sync" subtitle="Changes are saved on this device first, then synchronised with the server." />
      <div className="card p-5 flex items-center gap-4">
        <div className={`size-12 rounded-2xl grid place-items-center ${online ? 'bg-ok/12 text-ok' : 'bg-warn/15 text-warn'}`}>{online ? <Wifi /> : <WifiOff />}</div>
        <div className="flex-1 min-w-0">
          <div className="font-semibold">{online ? 'Online' : 'Offline or server unreachable'}</div>
          <div className="text-sm text-muted">
            {lastSynced ? <>Family data from {new Date(lastSynced).toLocaleString()}{fromCache ? ' (cached copy)' : ''}</> : 'No data downloaded yet'}
            {data && <> · {data.persons.length} people available offline</>}
          </div>
        </div>
        <button className="btn-outline btn-sm" disabled={syncing} onClick={async () => { await flush(); await refresh(); }}><RefreshCw size={15} className={syncing ? 'animate-spin' : ''} /> Sync now</button>
      </div>

      {queue.length === 0 ? (
        <div className="card p-6 text-center"><CheckCircle2 className="mx-auto text-ok mb-2" /><div className="font-medium">Everything is synchronised</div><div className="text-sm text-muted">No local changes are waiting.</div></div>
      ) : (
        <div className="space-y-2">
          <div className="text-sm text-muted">{queue.length} local change{queue.length > 1 ? 's' : ''} — shown with a dashed outline in the tree until confirmed by the server.</div>
          {queue.map((op) => {
            const s = statusInfo[op.status];
            return (
              <div key={op.qid} className="card p-4">
                <div className="flex items-start gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="font-medium">{op.label}</div>
                    <div className="text-xs text-muted">{op.type} · saved {new Date(op.createdAt).toLocaleString()}{op.attempts ? ` · ${op.attempts} attempt${op.attempts > 1 ? 's' : ''}` : ''}</div>
                  </div>
                  <span className={`chip ${s.cls}`}><s.icon size={12} className={op.status === 'syncing' ? 'animate-spin' : ''} /> {s.label}</span>
                </div>
                {op.error && <div className="text-sm mt-2">{op.error}</div>}
                {op.status === 'conflict' && (
                  <div className="mt-3 rounded-xl bg-surface-2 p-3 text-sm space-y-2">
                    <p>Someone else updated this record after you started editing. Choose which version to keep — nothing is discarded until you decide.</p>
                    {op.serverCurrent && (
                      <details><summary className="cursor-pointer text-accent">Compare versions</summary>
                        <div className="grid sm:grid-cols-2 gap-2 mt-2 text-xs">
                          <div><b>Server</b><pre className="bg-surface rounded p-2 overflow-auto max-h-48">{JSON.stringify(diff(op.serverCurrent, op.body), null, 1)}</pre></div>
                          <div><b>Yours</b><pre className="bg-surface rounded p-2 overflow-auto max-h-48">{JSON.stringify(pick(op.body, Object.keys(diff(op.serverCurrent, op.body))), null, 1)}</pre></div>
                        </div>
                      </details>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <button className="btn-primary btn-sm" onClick={() => resolveConflict(op.qid, 'mine')}>Keep mine (overwrite)</button>
                      <button className="btn-outline btn-sm" onClick={() => resolveConflict(op.qid, 'theirs')}>Keep server version</button>
                    </div>
                  </div>
                )}
                {op.status === 'auth' && <div className="mt-2 text-sm">Your session expired. <Link to="/login" className="text-accent font-medium">Sign in</Link> and the change will be sent automatically.</div>}
                {op.status === 'failed' && (
                  <div className="mt-3 flex gap-2">
                    <button className="btn-outline btn-sm" onClick={() => retryOp(op.qid)}>Retry</button>
                    <button className="btn-ghost btn-sm text-danger" onClick={() => setDiscard(op.qid)}><Trash2 size={14} /> Discard</button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      <Confirm open={!!discard} onClose={() => setDiscard(null)} danger title="Discard this change?" confirmLabel="Discard"
        message="This local change will be deleted from this device and never sent to the server." onConfirm={() => discard && discardOp(discard)} />
    </div>
  );
}

function diff(server: any, mine: any) {
  const out: Record<string, any> = {};
  for (const k of Object.keys(mine ?? {})) if (!['version', 'force'].includes(k) && server && JSON.stringify(server[k]) !== JSON.stringify(mine[k])) out[k] = server[k];
  return out;
}
function pick(o: any, keys: string[]) { return Object.fromEntries(keys.map((k) => [k, o?.[k]])); }
