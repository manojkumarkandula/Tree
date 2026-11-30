import { useRegisterSW } from 'virtual:pwa-register/react';

/** Registers the service worker and offers a reload when a new version is available. */
export function UpdatePrompt() {
  const { needRefresh: [needRefresh, setNeedRefresh], offlineReady: [offlineReady, setOfflineReady], updateServiceWorker } = useRegisterSW({
    onRegisteredSW(_url, reg) { if (reg) setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000); },
  });
  if (!needRefresh && !offlineReady) return null;
  return (
    <div className="fixed z-[65] left-3 right-3 sm:left-auto sm:right-5 bottom-24 sm:bottom-5 sm:w-96 card p-4 fade-in">
      <div className="text-sm font-medium">{needRefresh ? 'A new version is available.' : 'Ready to work offline.'}</div>
      <div className="text-xs text-muted mt-0.5">{needRefresh ? 'Reload to update. Unsynced changes are kept safely on this device.' : 'The family tree you have loaded is now available without a connection.'}</div>
      <div className="flex gap-2 justify-end mt-3">
        <button className="btn-ghost btn-sm" onClick={() => { setNeedRefresh(false); setOfflineReady(false); }}>Dismiss</button>
        {needRefresh && <button className="btn-primary btn-sm" onClick={() => updateServiceWorker(true)}>Reload</button>}
      </div>
    </div>
  );
}
