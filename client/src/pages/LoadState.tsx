import { WifiOff, Loader2 } from 'lucide-react';
import { useApp } from '../store';

export function LoadState() {
  const { loadError, refresh } = useApp();
  if (loadError) {
    return (
      <div className="max-w-md mx-auto text-center py-20 px-6">
        <div className="mx-auto mb-4 size-14 rounded-2xl bg-warn/15 text-warn grid place-items-center"><WifiOff /></div>
        <h2 className="font-display text-xl font-semibold">Family tree unavailable</h2>
        <p className="text-sm text-muted mt-2">{loadError}</p>
        <button className="btn-primary mt-5" onClick={() => refresh()}>Try again</button>
      </div>
    );
  }
  return <div className="py-24 grid place-items-center text-muted"><Loader2 className="animate-spin" /></div>;
}
