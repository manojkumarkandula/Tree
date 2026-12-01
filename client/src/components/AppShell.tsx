import { useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Network, Search, Route, Clock, BarChart3, Settings, Shield, LogIn, LogOut, Moon, Sun, Wifi, WifiOff, RefreshCw,
  CloudUpload, Menu, X, UserCircle2, Plus, Users,
} from 'lucide-react';
import { useApp } from '../store';
import { shortName } from '../lib/graph';
import { Avatar, Modal, PersonPicker, Toasts } from './ui';
import { UpdatePrompt } from './UpdatePrompt';

const mainNav = [
  { to: '/', label: 'Tree', icon: Network, end: true },
  { to: '/search', label: 'Search', icon: Search },
  { to: '/finder', label: 'Finder', icon: Route },
  { to: '/timeline', label: 'History', icon: Clock },
];

export function PerspectiveButton({ full, floating }: { full?: boolean; floating?: boolean }) {
  const { perspective, graph, setPerspective, toast } = useApp();
  const [open, setOpen] = useState(false);
  const me = perspective ? graph.get(perspective) : null;
  return (
    <>
      {floating ? (
        <button onClick={() => setOpen(true)} title={me ? `Viewing as ${shortName(me)}` : 'Who are you in this family?'} aria-label={me ? `Viewing as ${shortName(me)}. Change` : 'Choose who you are'}
          className={`glass h-12 rounded-full flex items-center gap-2 transition hover:scale-[1.03] ${me ? 'p-1 sm:pr-4' : 'pl-1.5 pr-4'}`}>
          {me ? <Avatar person={me} size={40} ring="var(--gold)" /> : <span className="grid place-items-center size-9 rounded-full bg-accent text-accent-ink"><UserCircle2 size={20} /></span>}
          <span className={`text-sm font-semibold max-w-[140px] truncate ${me ? 'hidden sm:block' : ''}`}>{me ? shortName(me) : 'Who are you?'}</span>
        </button>
      ) : (
      <button onClick={() => setOpen(true)}
        className={`flex items-center gap-2 rounded-full border transition min-w-0 ${full ? 'w-full p-2 pr-4 border-line bg-surface hover:border-accent' : 'h-10 pl-1 pr-3 border-line bg-surface hover:border-accent'}`}>
        {me ? <Avatar person={me} size={full ? 40 : 30} ring="var(--gold)" /> : <span className={`grid place-items-center rounded-full bg-accent-soft text-accent ${full ? 'size-10' : 'size-[30px]'}`}><UserCircle2 size={full ? 22 : 18} /></span>}
        <span className="min-w-0 text-left">
          <span className="block text-[11px] leading-none text-muted">{me ? 'Viewing as' : 'Who are you?'}</span>
          <span className="block text-sm font-semibold truncate leading-tight mt-0.5">{me ? shortName(me) : 'Choose yourself'}</span>
        </span>
      </button>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="Who are you in this family?">
        <p className="text-sm text-muted mb-4">Pick your own profile. The tree stays the same, but every relationship is then described from your point of view — “your grandmother”, “your cousin” and so on. This is saved on this device only.</p>
        <PersonPicker value={perspective} autoFocus onChange={(id) => {
          setPerspective(id); setOpen(false);
          if (id) toast(`Viewing the family as ${shortName(graph.get(id))}`, 'ok');
        }} placeholder="Search for your name…" inline />
        {perspective && <button className="btn-ghost w-full mt-3" onClick={() => { setPerspective(null); setOpen(false); }}>Clear perspective</button>}
      </Modal>
    </>
  );
}

export function StatusPill({ quiet }: { quiet?: boolean }) {
  const { connected: online, queue, syncing, fromCache } = useApp();
  const pending = queue.length;
  const problem = queue.some((q) => q.status === 'conflict' || q.status === 'failed' || q.status === 'auth');
  if (quiet && online && !pending && !problem && !syncing) return null;
  return (
    <Link to="/sync" title="Sync status" className={`chip border ${quiet ? 'h-12 px-4 rounded-full backdrop-blur-xl shadow-[0_6px_24px_-6px_rgb(0_0_0/0.18)] ' : 'h-8 '}${!online ? 'bg-warn/12 text-warn border-warn/30' : problem ? 'bg-danger/10 text-danger border-danger/30' : 'bg-surface border-line text-muted'}`}>
      {syncing ? <RefreshCw size={13} className="animate-spin" /> : online ? <Wifi size={13} /> : <WifiOff size={13} />}
      <span className="hidden sm:inline">{!online ? 'Offline' : syncing ? 'Syncing' : fromCache ? 'Cached' : 'Online'}</span>
      {pending > 0 && <span className="inline-flex items-center gap-0.5"><CloudUpload size={13} />{pending}</span>}
    </Link>
  );
}

export function AppShell({ children, bare, immersive }: { children: ReactNode; bare?: boolean; immersive?: boolean }) {
  const { data, user, isAdmin, setTheme } = useApp();
  const [menu, setMenu] = useState(false);
  const loc = useLocation();
  const siteName = data?.settings.siteName || 'Family Heritage';
  const dark = document.documentElement.classList.contains('dark');

  if (immersive) return <>{children}<Toasts /><UpdatePrompt /></>;

  return (
    <div className="min-h-dvh flex flex-col">
      <header className="sticky top-0 z-40 bg-bg/85 backdrop-blur-md border-b border-line pt-safe">
        <div className="mx-auto max-w-7xl h-14 px-3 sm:px-5 flex items-center gap-2">
          <Link to="/" className="flex items-center gap-2 min-w-0 mr-1">
            <img src="/favicon.svg" alt="" className="size-8 rounded-lg" />
            <span className="font-display font-semibold text-[17px] truncate hidden min-[380px]:block">{siteName}</span>
          </Link>
          <nav className="hidden md:flex items-center gap-1 ml-4">
            {[...mainNav, { to: '/stats', label: 'Statistics', icon: BarChart3, end: false }].map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end}
                className={({ isActive }) => `h-9 px-3 rounded-lg text-sm font-medium inline-flex items-center gap-1.5 ${isActive ? 'bg-accent-soft text-accent' : 'text-muted hover:text-ink hover:bg-surface-2'}`}>
                <n.icon size={16} />{n.label}
              </NavLink>
            ))}
          </nav>
          <div className="flex-1" />
          <StatusPill />
          <div className="hidden sm:block max-w-[220px]"><PerspectiveButton /></div>
          <button className="icon-btn hidden sm:inline-flex" onClick={() => setTheme(dark ? 'light' : 'dark')} aria-label="Toggle dark mode">
            {dark ? <Sun size={19} /> : <Moon size={19} />}
          </button>
          {!user && <Link to="/login" className="btn-outline btn-sm hidden md:inline-flex"><LogIn size={15} /> Sign in</Link>}
          <button className="icon-btn" onClick={() => setMenu(true)} aria-label="Open menu">{user ? <UserCircle2 size={21} /> : <Menu size={21} />}</button>
        </div>
      </header>

      {data?.persons.some((p) => p.is_demo) && !bare && (
        <div className="bg-gold/12 text-[12.5px] text-center py-1.5 px-3 border-b border-gold/20">
          Showing <b>demonstration data</b> (a fictional family).{isAdmin ? <> Replace it from <Link className="underline" to="/settings">Settings</Link>.</> : ' An administrator can replace it with your real family.'}
        </div>
      )}

      <main className={`flex-1 ${bare ? '' : 'pb-24 md:pb-10'}`} key={loc.pathname.split('/')[1]}>{children}</main>

      {!bare && (
        <footer className="hidden md:block border-t border-line text-xs text-muted py-6 text-center">
          {siteName} · A shared, interconnected family record · Works offline once loaded
        </footer>
      )}

      {/* Mobile bottom navigation */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-surface/95 backdrop-blur-md border-t border-line pb-safe">
        <div className="grid grid-cols-5 h-16">
          {mainNav.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end}
              className={({ isActive }) => `flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${isActive ? 'text-accent' : 'text-muted'}`}>
              {({ isActive }) => (<><span className={`grid place-items-center h-7 w-12 rounded-full transition ${isActive ? 'bg-accent-soft' : ''}`}><n.icon size={20} /></span>{n.label}</>)}
            </NavLink>
          ))}
          <button onClick={() => setMenu(true)} className="flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-muted">
            <span className="grid place-items-center h-7 w-12 rounded-full"><Menu size={20} /></span>More
          </button>
        </div>
      </nav>

      <MenuDrawer open={menu} onClose={() => setMenu(false)} />
      <Toasts />
      <UpdatePrompt />
    </div>
  );
}

export function MenuDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user, canEdit, isAdmin, theme, setTheme, logout } = useApp();
  const nav = useNavigate();
  const dark = document.documentElement.classList.contains('dark');
  const links = [
    { to: '/', label: 'Family tree', icon: Network, show: true },
    { to: '/search', label: 'Search & filters', icon: Search, show: true },
    { to: '/finder', label: 'Relationship finder', icon: Route, show: true },
    { to: '/timeline', label: 'Family history', icon: Clock, show: true },
    { to: '/stats', label: 'Family statistics', icon: BarChart3, show: true },
    { to: '/sync', label: 'Offline & sync status', icon: CloudUpload, show: true },
    { to: '/settings', label: 'Settings', icon: Settings, show: true },
    { to: '/edit/new', label: 'Add family member', icon: Plus, show: canEdit },
    { to: '/admin', label: 'Admin dashboard', icon: Shield, show: canEdit },
    { to: '/admin/users', label: 'Users & permissions', icon: Users, show: isAdmin },
  ].filter((l) => l.show);
  if (!open) return null;
  return (
        <div className="fixed inset-0 z-50 bg-black/40 fade-in" onClick={() => onClose()}>
          <aside className="absolute right-0 top-0 bottom-0 w-[min(88vw,360px)] bg-bg border-l border-line p-4 overflow-auto pt-safe sheet-enter" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <span className="font-display text-lg font-semibold">Menu</span>
              <button className="icon-btn" onClick={() => onClose()} aria-label="Close menu"><X size={20} /></button>
            </div>
            <div className="mb-4"><PerspectiveButton full /></div>
            <div className="space-y-0.5">
              {links.map((l) => (
                <Link key={l.to} to={l.to} onClick={() => onClose()} className="flex items-center gap-3 h-12 px-3 rounded-xl hover:bg-surface-2 text-[15px]">
                  <l.icon size={19} className="text-muted" /> {l.label}
                </Link>
              ))}
              <button onClick={() => setTheme(dark ? 'light' : 'dark')} className="w-full flex items-center gap-3 h-12 px-3 rounded-xl hover:bg-surface-2 text-[15px]">
                {dark ? <Sun size={19} className="text-muted" /> : <Moon size={19} className="text-muted" />} {dark ? 'Light mode' : 'Dark mode'}
                <span className="ml-auto text-xs text-muted">{theme}</span>
              </button>
            </div>
            <div className="mt-6 pt-4 border-t border-line">
              {user ? (
                <>
                  <div className="text-sm px-3 mb-2"><div className="font-medium truncate">{user.display_name || user.email}</div><div className="text-xs text-muted">{user.email} · {user.role}</div></div>
                  <button className="w-full flex items-center gap-3 h-12 px-3 rounded-xl hover:bg-surface-2 text-[15px] text-danger" onClick={async () => { onClose(); await logout(); nav('/'); }}>
                    <LogOut size={19} /> Sign out
                  </button>
                </>
              ) : (
                <Link to="/login" onClick={() => onClose()} className="btn-primary w-full"><LogIn size={17} /> Sign in to edit</Link>
              )}
            </div>
            <div className="mt-6 px-3 text-[11px] text-muted" title={`Built ${new Date(__BUILD_TIME__).toLocaleString()}`}>
              Version {__APP_VERSION__} · {new Date(__BUILD_TIME__).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}
            </div>
          </aside>
        </div>
  );
}
