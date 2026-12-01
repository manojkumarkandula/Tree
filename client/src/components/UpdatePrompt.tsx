import { useEffect } from 'react';
import { RefreshCw, WifiOff, X } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';

/**
 * Registers the service worker and keeps the app up to date: it checks for a new version on start, whenever
 * the app comes back into view, and every 10 minutes, and installs it straight away unless someone is in the
 * middle of editing (then a small notice offers to reload). Unsynced changes are kept on the device either way.
 */
export function UpdatePrompt() {
  const { needRefresh: [needRefresh, setNeedRefresh], offlineReady: [offlineReady, setOfflineReady], updateServiceWorker } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      if (!reg) return;
      const check = () => reg.update().catch(() => {});
      check();
      setInterval(check, 10 * 60 * 1000);
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
    },
  });
  // Apply updates automatically, except while a form is being edited
  useEffect(() => {
    if (!needRefresh) return;
    const apply = () => { if (!/^\/(edit|settings|setup)/.test(window.location.pathname)) updateServiceWorker(true); };
    apply();
    window.addEventListener('popstate', apply);
    const t = setInterval(apply, 5000);
    return () => { window.removeEventListener('popstate', apply); clearInterval(t); };
  }, [needRefresh, updateServiceWorker]);
  // The "ready offline" notice is informational only, so it fades away on its own.
  useEffect(() => {
    if (!offlineReady || needRefresh) return;
    const t = setTimeout(() => setOfflineReady(false), 4500);
    return () => clearTimeout(t);
  }, [offlineReady, needRefresh, setOfflineReady]);
  if (!needRefresh && !offlineReady) return null;
  return (
    <div className="fixed z-[65] left-1/2 -translate-x-1/2 bottom-[calc(80px+env(safe-area-inset-bottom))] max-w-[calc(100vw-24px)] glass rounded-full h-11 pl-4 pr-1.5 flex items-center gap-2 text-[13px] fade-in"
      role="status" title={needRefresh ? 'Unsynced changes are kept safely on this device.' : 'The family tree you have loaded is available without a connection.'}>
      {needRefresh ? <RefreshCw size={15} className="text-accent shrink-0" /> : <WifiOff size={15} className="text-accent shrink-0" />}
      <span className="truncate">{needRefresh ? 'New version available' : 'Ready to use offline'}</span>
      {needRefresh && <button className="h-8 px-3 rounded-full bg-accent text-accent-ink text-[12px] font-medium" onClick={() => updateServiceWorker(true)}>Reload</button>}
      <button className="size-8 grid place-items-center rounded-full text-muted hover:text-ink" aria-label="Dismiss" onClick={() => { setNeedRefresh(false); setOfflineReady(false); }}><X size={15} /></button>
    </div>
  );
}
