import { Link } from 'react-router-dom';
import { useApp } from '../store';
import type { PathStep } from '../lib/kinship';
import { shortName } from '../lib/graph';
import { Avatar } from './ui';

/** Visual stepper of a relationship path: Person A → father → … → Person B */
export function RelationshipPath({ path, commonAncestors = [], compact }: { path: PathStep[]; commonAncestors?: string[]; compact?: boolean }) {
  const { graph } = useApp();
  if (!path.length) return null;
  const ca = new Set(commonAncestors);
  return (
    <ol className="relative">
      {path.map((s, i) => {
        const p = graph.get(s.personId);
        if (!p) return null;
        const last = i === path.length - 1;
        return (
          <li key={s.personId + i} className="relative flex gap-3">
            <div className="flex flex-col items-center">
              <Avatar person={p} size={compact ? 32 : 40} ring={i === 0 || last ? 'var(--accent)' : ca.has(p.id) ? 'var(--gold)' : undefined} />
              {!last && <div className="w-0.5 flex-1 min-h-6 bg-line my-1" />}
            </div>
            <div className={`min-w-0 ${last ? '' : 'pb-3'}`}>
              {s.rel && (
                <div className="text-[11px] uppercase tracking-wider font-semibold text-accent">
                  {s.edge === 'up' ? '↑ ' : s.edge === 'down' ? '↓ ' : s.edge === 'spouse' ? '⚭ ' : '↔ '}{s.rel}
                </div>
              )}
              <Link to={`/person/${p.id}`} className="font-medium hover:underline truncate block">{shortName(p)}</Link>
              {ca.has(p.id) && <div className="text-[11px] text-gold font-medium">Common ancestor</div>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function PathInline({ path }: { path: PathStep[] }) {
  const { graph } = useApp();
  return (
    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm">
      {path.map((s, i) => (
        <span key={i} className="inline-flex items-center gap-1.5">
          {i > 0 && <span className="text-muted">→ <span className="text-accent font-medium">{s.rel}</span> →</span>}
          {(i === 0 || i === path.length - 1) && <span className="font-medium">{shortName(graph.get(s.personId))}</span>}
          {i > 0 && i < path.length - 1 && <span>{shortName(graph.get(s.personId))}</span>}
        </span>
      ))}
    </div>
  );
}
