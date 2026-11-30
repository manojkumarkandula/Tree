import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, ApiError } from './lib/api';
import { FamilyGraph } from './lib/graph';
import { KinshipEngine } from './lib/kinship';
import { applyQueue, opRequest, store, type OpType, type QueuedOp } from './lib/offline';
import type { TreeData, User } from './lib/types';

type Theme = 'light' | 'dark' | 'system';
interface Toast { id: number; text: string; tone: 'info' | 'ok' | 'error' }

export type KinLang = 'te' | 'en';

interface Ctx {
  data: TreeData | null;
  graph: FamilyGraph;
  engine: KinshipEngine;
  loading: boolean;
  loadError: string | null;
  fromCache: boolean;
  lastSynced: string | null;
  online: boolean;
  /** device online AND server answered the last request */
  connected: boolean;
  user: User | null;
  authReady: boolean;
  canEdit: boolean;
  isAdmin: boolean;
  perspective: string | null;
  setPerspective: (id: string | null) => void;
  theme: Theme;
  setTheme: (t: Theme) => void;
  /** Relationship names: Telugu word + English, or English only. */
  kinLang: KinLang;
  setKinLang: (l: KinLang) => void;
  queue: QueuedOp[];
  syncing: boolean;
  refresh: () => Promise<void>;
  /** Saves a change locally and syncs it if possible. Resolves true when the server has confirmed it. */
  enqueue: (type: OpType, opts: { targetId?: string; body?: any; label: string }) => Promise<boolean>;
  flush: () => Promise<void>;
  resolveConflict: (qid: string, choice: 'mine' | 'theirs') => Promise<void>;
  retryOp: (qid: string) => Promise<void>;
  discardOp: (qid: string) => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  setUser: (u: User | null) => void;
  toast: (text: string, tone?: Toast['tone']) => void;
  toasts: Toast[];
}

const AppCtx = createContext<Ctx | null>(null);
export const useApp = () => {
  const c = useContext(AppCtx);
  if (!c) throw new Error('useApp outside provider');
  return c;
};

const EMPTY: TreeData = { persons: [], parentChild: [], unions: [], events: [], settings: { siteName: 'Family Heritage', tagline: 'Explore Your Family Heritage', hideLivingFromPublic: false, allowPublicView: true }, viewerRole: 'public', generatedAt: '' };
const lsGet = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k: string, v: string | null) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* ignore */ } };

export function AppProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<TreeData | null>(null);
  const [queue, setQueue] = useState<QueuedOp[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [user, setUserState] = useState<User | null>(null);
  const [perspective, setPerspectiveState] = useState<string | null>(() => lsGet('fh.perspective'));
  const [theme, setThemeState] = useState<Theme>(() => (lsGet('fh.theme') as Theme) || 'system');
  const [kinLang, setKinLangState] = useState<KinLang>(() => (lsGet('fh.kinLang') as KinLang) || 'te');
  const [syncing, setSyncing] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [reachable, setReachable] = useState(true);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const flushing = useRef(false);

  const toast = useCallback((text: string, tone: Toast['tone'] = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3800);
  }, []);

  const setUser = useCallback((u: User | null) => { setUserState(u); store.setUser(u); }, []);

  const refresh = useCallback(async () => {
    try {
      const d = await api<TreeData>('/tree');
      setSnapshot(d); setFromCache(false); setLoadError(null); setReachable(true);
      await store.setSnapshot(d);
    } catch (e) {
      const err = e as ApiError;
      if (err.isNetwork) setReachable(false);
      const cached = await store.getSnapshot();
      if (cached) { setSnapshot((s) => s ?? cached); setFromCache(true); }
      if (!cached) setLoadError(err.isNetwork ? 'You are offline and no family data has been downloaded on this device yet.' : err.message);
    } finally { setLoading(false); }
  }, []);

  // Boot: show cached data instantly, then revalidate from the network
  useEffect(() => {
    (async () => {
      const [cached, q, cachedUser] = await Promise.all([store.getSnapshot(), store.queue(), store.getUser()]);
      if (cached) { setSnapshot(cached); setFromCache(true); setLoading(false); }
      setQueue(q.map((o) => (o.status === 'syncing' ? { ...o, status: 'pending' } : o)));
      if (cachedUser) setUserState(cachedUser);
      try {
        const me = await api<{ user: User | null }>('/auth/me');
        setUser(me.user);
      } catch (e) { if (!(e as ApiError).isNetwork) setUser(null); }
      setAuthReady(true);
      await refresh();
    })();
  }, [refresh, setUser]);

  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);

  useEffect(() => {
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.classList.toggle('dark', dark);
    };
    apply();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);

  const setTheme = (t: Theme) => { setThemeState(t); lsSet('fh.theme', t); };
  const setKinLang = (l: KinLang) => { setKinLangState(l); lsSet('fh.kinLang', l); };
  const setPerspective = (id: string | null) => { setPerspectiveState(id); lsSet('fh.perspective', id); };

  // ---------- sync queue ----------
  const updateOp = async (op: QueuedOp) => { await store.putOp(op); setQueue((q) => q.map((x) => (x.qid === op.qid ? op : x))); };

  const flush = useCallback(async () => {
    if (flushing.current || !navigator.onLine) return;
    flushing.current = true; setSyncing(true);
    let synced = 0, changed = false;
    try {
      const ops = await store.queue();
      for (const op of ops) {
        if (op.status === 'conflict' || op.status === 'failed') continue;
        const working = { ...op, status: 'syncing' as const, attempts: op.attempts + 1 };
        await updateOp(working);
        try {
          const req = opRequest(op);
          await api(req.path, { method: req.method, body: req.body });
          await store.removeOp(op.qid); synced++; changed = true; setReachable(true);
          setQueue((q) => q.filter((x) => x.qid !== op.qid));
        } catch (e) {
          const err = e as ApiError;
          if (err.isNetwork) { setReachable(false); await updateOp({ ...op, status: 'pending' }); break; }
          if (err.status === 401 || err.status === 403) { await updateOp({ ...op, status: 'auth', error: err.message }); break; }
          // Replayed create that already reached the server (response was lost) → treat as done
          if (err.status === 409 && err.code === 'duplicate' && op.type.endsWith('.create')) {
            await store.removeOp(op.qid); setQueue((q) => q.filter((x) => x.qid !== op.qid)); changed = true; continue;
          }
          if (err.status === 409 && err.code === 'conflict') { await updateOp({ ...op, status: 'conflict', error: err.message, serverCurrent: err.data?.current }); changed = true; continue; }
          await updateOp({ ...op, status: 'failed', error: err.message }); changed = true;
        }
      }
    } finally {
      flushing.current = false; setSyncing(false);
    }
    if (synced) toast(`${synced} change${synced > 1 ? 's' : ''} synchronised`, 'ok');
    const left = await store.queue();
    if (left.some((o) => o.status === 'conflict' || o.status === 'failed')) toast('Some changes need your attention — see Sync status', 'error');
    if (changed) await refresh();
  }, [refresh, toast]);

  useEffect(() => { if (online) { flush(); refresh(); } }, [online, flush, refresh]);
  // While the server is unreachable (but the device reports online), retry quietly every 30 s
  useEffect(() => {
    if (reachable || !online) return;
    const t = setInterval(async () => { await refresh(); await flush(); }, 30_000);
    return () => clearInterval(t);
  }, [reachable, online, refresh, flush]);
  useEffect(() => { if (user && online && queue.some((o) => o.status === 'auth')) {
    (async () => { for (const o of queue.filter((x) => x.status === 'auth')) await updateOp({ ...o, status: 'pending' }); flush(); })();
  } }, [user]); // eslint-disable-line react-hooks/exhaustive-deps

  const enqueue: Ctx['enqueue'] = async (type, { targetId, body, label }) => {
    const current = await store.queue();
    // Coalesce repeated offline edits of the same record so optimistic version checks stay valid
    const mergeable = (type === 'person.update' || type === 'union.update' || type === 'event.update')
      ? current.find((o) => o.type === type && o.targetId === targetId && o.status === 'pending') : undefined;
    const createdLocally = type.endsWith('.update') ? current.find((o) => o.type === type.replace('.update', '.create') && o.body?.id === targetId && o.status === 'pending') : undefined;
    let op: QueuedOp;
    if (createdLocally) {
      op = { ...createdLocally, body: { ...createdLocally.body, ...stripVersion(body) } };
    } else if (mergeable) {
      op = { ...mergeable, body: { ...mergeable.body, ...body, version: mergeable.body?.version ?? body?.version }, label };
    } else {
      op = { qid: crypto.randomUUID(), type, targetId, body, label, createdAt: new Date().toISOString(), status: 'pending', attempts: 0 };
    }
    await store.putOp(op);
    setQueue(await store.queue());
    if (navigator.onLine) await flush();
    const still = (await store.queue()).find((o) => o.qid === op.qid);
    if (still && (still.status === 'pending' || still.status === 'syncing')) toast('Saved on this device — it will sync when the connection returns', 'info');
    return !still;
  };

  const resolveConflict = async (qid: string, choice: 'mine' | 'theirs') => {
    const op = queue.find((o) => o.qid === qid);
    if (!op) return;
    if (choice === 'theirs') { await store.removeOp(qid); setQueue((q) => q.filter((x) => x.qid !== qid)); await refresh(); toast('Kept the server version'); return; }
    await updateOp({ ...op, status: 'pending', body: { ...op.body, force: true }, error: undefined });
    await flush();
  };
  const retryOp = async (qid: string) => {
    const op = queue.find((o) => o.qid === qid);
    if (op) { await updateOp({ ...op, status: 'pending', error: undefined }); await flush(); }
  };
  const discardOp = async (qid: string) => { await store.removeOp(qid); setQueue((q) => q.filter((x) => x.qid !== qid)); };

  const login = async (email: string, password: string) => {
    const r = await api<{ user: User }>('/auth/login', { body: { email, password } });
    setUser(r.user);
    await refresh();
  };
  const logout = async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    setUser(null);
    await store.clearSnapshot(); // cached data may include family-only details
    await refresh();
  };

  const data = useMemo(() => (snapshot ? applyQueue(snapshot, queue) : null), [snapshot, queue]);
  const graph = useMemo(() => new FamilyGraph(data ?? EMPTY), [data]);
  const engine = useMemo(() => new KinshipEngine(graph, { telugu: kinLang === 'te' }), [graph, kinLang]);
  const validPerspective = perspective && graph.get(perspective) ? perspective : null;

  const value: Ctx = {
    data, graph, engine, loading, loadError, fromCache, lastSynced: snapshot?.generatedAt ?? null, online, connected: online && reachable, user, authReady,
    canEdit: user?.role === 'editor' || user?.role === 'admin', isAdmin: user?.role === 'admin',
    perspective: validPerspective, setPerspective, theme, setTheme, kinLang, setKinLang, queue, syncing, refresh, enqueue, flush,
    resolveConflict, retryOp, discardOp, login, logout, setUser, toast, toasts,
  };
  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}

function stripVersion(b: any) { if (!b) return b; const { version, force, ...rest } = b; return rest; }
