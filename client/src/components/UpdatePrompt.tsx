import { useEffect } from 'react';
import { RefreshCw, WifiOff, X } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';

/** Registers the service worker; shows a small notice when the app is offline-ready or an update is available. */
export function UpdatePrompt() {
  const { needRefresh: [needRefresh, setNeedRefresh], offlineReady: [offlineReady, setOfflineReady], updateServiceWorker } = useRegisterSW({
    onRegisteredSW(_url, reg) { if (reg) setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000); },
  });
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
