import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LogIn, ShieldCheck } from 'lucide-react';
import { useApp } from '../store';
import { api, ApiError } from '../lib/api';
import type { User } from '../lib/types';

export function LoginPage() {
  const { login, user, online } = useApp();
  const nav = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  useEffect(() => { api<{ needsSetup: boolean }>('/auth/setup-status').then((r) => setNeedsSetup(r.needsSetup)).catch(() => {}); }, []);

  if (user) {
    return (
      <div className="max-w-sm mx-auto px-4 py-16 text-center">
        <ShieldCheck className="mx-auto text-accent mb-3" size={32} />
        <p>You are signed in as <b>{user.email}</b> ({user.role}).</p>
        {user.role === 'viewer' && <p className="text-sm text-muted mt-2">Your account can view the full family details. Ask an administrator for the editor role to make changes.</p>}
        <Link to="/" className="btn-primary mt-5">Go to the family tree</Link>
      </div>
    );
  }
  return (
    <div className="max-w-sm mx-auto px-4 py-10 sm:py-16">
      <div className="text-center mb-6">
        <img src="/favicon.svg" alt="" className="size-14 mx-auto rounded-2xl mb-3" />
        <h1 className="font-display text-2xl font-semibold">Sign in</h1>
        <p className="text-sm text-muted mt-1">Browsing the tree never needs an account. Sign in to add or edit family information.</p>
      </div>
      <form className="card p-5 space-y-4" onSubmit={async (e) => {
        e.preventDefault(); setErr(null); setBusy(true);
        try { await login(email, password); nav('/'); } catch (x) { setErr((x as ApiError).message); } finally { setBusy(false); }
      }}>
        <label className="block"><span className="label">Email</span><input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label className="block"><span className="label">Password</span><input className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        {err && <div className="text-sm text-danger">{err}</div>}
        {!online && <div className="text-sm text-warn">Signing in needs an internet connection.</div>}
        <button className="btn-primary w-full" disabled={busy || !online}><LogIn size={17} /> {busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
      {needsSetup && <p className="text-center text-sm mt-4">First time here? <Link className="text-accent font-medium" to="/setup">Create the administrator account</Link></p>}
    </div>
  );
}

export function SetupPage() {
  const { setUser, refresh } = useApp();
  const nav = useNavigate();
  const [status, setStatus] = useState<{ needsSetup: boolean; tokenRequired: boolean } | null>(null);
  const [f, setF] = useState({ email: '', password: '', display_name: '', setup_token: '' });
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api('/auth/setup-status').then(setStatus).catch(() => setStatus(null)); }, []);
  if (status && !status.needsSetup) return <div className="max-w-sm mx-auto px-4 py-16 text-center"><p>Setup is complete.</p><Link to="/login" className="btn-primary mt-4">Sign in</Link></div>;
  return (
    <div className="max-w-sm mx-auto px-4 py-10">
      <h1 className="font-display text-2xl font-semibold text-center">Initial setup</h1>
      <p className="text-sm text-muted text-center mt-1 mb-6">Create the first administrator. This page only works while no accounts exist.</p>
      <form className="card p-5 space-y-4" onSubmit={async (e) => {
        e.preventDefault(); setErr(null);
        try { const r = await api<{ user: User }>('/auth/setup', { body: f }); setUser(r.user); await refresh(); nav('/admin'); }
        catch (x) { setErr((x as ApiError).message); }
      }}>
        <label className="block"><span className="label">Your name</span><input className="input" value={f.display_name} onChange={(e) => setF({ ...f, display_name: e.target.value })} /></label>
        <label className="block"><span className="label">Email</span><input className="input" type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
        <label className="block"><span className="label">Password</span><input className="input" type="password" autoComplete="new-password" required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
          <span className="text-xs text-muted">At least 10 characters with letters and numbers.</span></label>
        {status?.tokenRequired && <label className="block"><span className="label">Setup token</span><input className="input" required value={f.setup_token} onChange={(e) => setF({ ...f, setup_token: e.target.value })} />
          <span className="text-xs text-muted">The SETUP_TOKEN value from the server environment.</span></label>}
        {err && <div className="text-sm text-danger">{err}</div>}
        <button className="btn-primary w-full">Create administrator</button>
      </form>
    </div>
  );
}
