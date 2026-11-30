// Landing page: the family tree fills the screen; everything else floats above it.
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Menu } from 'lucide-react';
import { useApp } from '../store';
import { TreeView } from '../components/TreeView';
import { ProfileSheet } from '../components/ProfileSheet';
import { MenuDrawer, PerspectiveButton, StatusPill } from '../components/AppShell';
import { PersonPicker } from '../components/ui';
import { LoadState } from './LoadState';

export function Home() {
  const { data, isAdmin } = useApp();
  const [params, setParams] = useSearchParams();
  const selected = params.get('focus');
  const setSelected = (id: string | null) => setParams(id ? { focus: id } : {}, { replace: true });
  const [menu, setMenu] = useState(false);
  const [q, setQ] = useState<string | null>(null);
  if (!data) return <div className="min-h-dvh grid place-items-center"><LoadState /></div>;
  const siteName = data.settings.siteName || 'Family Heritage';
  const demo = data.persons.some((p) => p.is_demo);

  return (
    <div className="fixed inset-0 overflow-hidden bg-bg">
      <h1 className="sr-only">{siteName}</h1>
      <div className="absolute inset-0"><TreeView immersive selectedId={selected} onSelect={setSelected} className="h-full" /></div>

      {/* Floating top bar */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 pt-safe">
        <div className="flex items-start gap-2 p-3 sm:p-4">
          <div className="relative z-10 pointer-events-auto glass h-12 rounded-full flex items-center pl-1.5 pr-1 min-w-0 flex-1 sm:flex-none sm:w-[340px]">
            <img src="/favicon.svg" alt="" title={siteName} className="size-9 rounded-full shrink-0" />
            <div className="flex-1 min-w-0">
              <PersonPicker bare value={q} onChange={(id) => { setQ(null); if (id) setSelected(id); }} placeholder="Search the family" />
            </div>
          </div>
          <div className="flex-1 hidden sm:block" />
          <div className="pointer-events-auto flex items-center gap-2 shrink-0">
            <StatusPill quiet />
            <PerspectiveButton floating />
            <button className="glass size-12 rounded-full grid place-items-center text-ink transition hover:scale-[1.03]" onClick={() => setMenu(true)} aria-label="Open menu">
              <Menu size={20} />
            </button>
          </div>
        </div>
        {demo && (
          <div className="px-3 sm:px-4 -mt-1">
            <span className="pointer-events-auto glass chip h-7 px-3 text-[11px] text-muted">
              Demo family · fictional people{isAdmin && <> · <Link to="/settings" className="underline hover:text-ink">replace</Link></>}
            </span>
          </div>
        )}
      </div>

      <MenuDrawer open={menu} onClose={() => setMenu(false)} />
      <ProfileSheet id={selected} onClose={() => setSelected(null)} onNavigate={setSelected} />
    </div>
  );
}
