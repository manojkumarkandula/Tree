import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeftRight, Route, Users, Info } from 'lucide-react';
import { useApp } from '../store';
import { shortName } from '../lib/graph';
import { Avatar, PageHeader, PersonPicker } from '../components/ui';
import { RelationshipPath, PathInline } from '../components/RelationshipPath';
import { TreeView } from '../components/TreeView';
import { LoadState } from './LoadState';

export function FinderPage() {
  const { data, graph, engine, perspective } = useApp();
  const [params, setParams] = useSearchParams();
  const a = params.get('a') ?? perspective;
  const b = params.get('b');
  const set = (k: 'a' | 'b', v: string | null) => {
    const n = new URLSearchParams(params);
    if (v) n.set(k, v); else n.delete(k);
    if (k === 'a' && !v && perspective) n.set('a', '');
    setParams(n, { replace: true });
  };
  const result = useMemo(() => (a && b && graph.get(a) && graph.get(b) ? engine.describe(a, b) : null), [a, b, engine, graph]);
  const reverse = useMemo(() => (a && b && graph.get(a) && graph.get(b) ? engine.describe(b, a) : null), [a, b, engine, graph]);
  if (!data) return <LoadState />;
  const A = a ? graph.get(a) : null, B = b ? graph.get(b) : null;

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-5 py-6">
      <PageHeader title="Smart Relationship Finder" subtitle="Choose any two family members to see exactly how they are connected." />
      <div className="card p-4 sm:p-5">
        <div className="grid sm:grid-cols-[1fr_auto_1fr] gap-3 items-end">
          <PersonPicker label="Person A" value={a || null} onChange={(v) => set('a', v)} placeholder="Choose a person…" />
          <button className="icon-btn mx-auto border border-line" aria-label="Swap" onClick={() => { const n = new URLSearchParams(); if (b) n.set('a', b); if (a) n.set('b', a); setParams(n, { replace: true }); }}>
            <ArrowLeftRight size={18} />
          </button>
          <PersonPicker label="Person B" value={b} onChange={(v) => set('b', v)} placeholder="Choose a person…" />
        </div>
        {perspective && a !== perspective && <button className="text-xs text-accent mt-2" onClick={() => set('a', perspective)}>Use me ({shortName(graph.get(perspective))}) as Person A</button>}
      </div>

      {!result && (
        <div className="text-center text-muted text-sm py-12">
          <Route className="mx-auto mb-2 opacity-60" /> Select two people to calculate their relationship.
        </div>
      )}

      {result && A && B && (
        <div className="mt-5 grid lg:grid-cols-[1.1fr_1fr] gap-4 fade-in">
          <div className="space-y-4">
            <div className="card p-5">
              <div className="flex items-center gap-3 mb-4">
                <Avatar person={B} size={52} />
                <div className="min-w-0">
                  <div className="text-sm text-muted">{shortName(B)} is {shortName(A)}’s</div>
                  <div className="font-display text-2xl sm:text-3xl font-semibold text-accent leading-tight">{result.kind === 'none' ? 'Not connected' : result.telugu ?? result.label}</div>
                  {result.telugu && <div className="text-sm text-muted mt-0.5">{result.teluguNote && <span className="text-ink">{result.teluguNote} · </span>}{shortName(A)}’s {result.english}</div>}
                </div>
              </div>
              {reverse && reverse.kind !== 'none' && result.kind !== 'self' && (
                <div className="text-sm rounded-xl bg-surface-2 p-3">Reverse: <b>{shortName(A)}</b> is {shortName(B)}’s <b className="text-accent">{reverse.telugu ? reverse.display : reverse.label.toLowerCase()}</b>.</div>
              )}
              {result.chain && result.kind !== 'connected' && !result.telugu && result.chain.toLowerCase() !== result.label.toLowerCase() && (
                <div className="text-sm mt-3"><span className="text-muted">In plain words:</span> {shortName(A)}’s {result.chain}.</div>
              )}
              {result.notes.length > 0 && (
                <ul className="mt-3 space-y-1.5 text-sm">{result.notes.map((n) => <li key={n} className="flex gap-2"><Info size={15} className="text-muted mt-0.5 shrink-0" />{n}</li>)}</ul>
              )}
              {result.kind === 'none' && <p className="text-sm text-muted mt-2">There is no recorded chain of parents, children or marriages linking these two people. Nothing is guessed — add the missing relationships to connect them.</p>}
            </div>

            {result.commonAncestors.length > 0 && (
              <div className="card p-5">
                <h3 className="font-semibold mb-2 flex items-center gap-2"><Users size={17} className="text-gold" /> Common ancestors</h3>
                <div className="flex flex-wrap gap-2">
                  {result.commonAncestors.map((id) => (
                    <Link key={id} to={`/person/${id}`} className="flex items-center gap-2 rounded-xl border border-line p-2 pr-3 hover:border-gold">
                      <Avatar person={graph.get(id)!} size={30} ring="var(--gold)" /><span className="text-sm font-medium">{shortName(graph.get(id))}</span>
                    </Link>
                  ))}
                </div>
              </div>
            )}

            {result.path.length > 1 && (
              <div className="card p-5">
                <h3 className="font-semibold mb-3">Relationship path</h3>
                <RelationshipPath path={result.path} commonAncestors={result.commonAncestors} />
                {result.alternatives.length > 0 && (
                  <div className="mt-4 pt-4 border-t border-line">
                    <h4 className="text-xs uppercase tracking-wider font-semibold text-muted mb-2">Other valid paths</h4>
                    <div className="space-y-2">{result.alternatives.map((p, i) => <PathInline key={i} path={p} />)}</div>
                  </div>
                )}
              </div>
            )}
          </div>
          {result.path.length > 1 && (
            <div className="card overflow-hidden lg:sticky lg:top-20 self-start">
              <div className="px-4 pt-3 text-sm font-semibold">Connection in the tree</div>
              <TreeView selectedId={null} onSelect={() => {}} highlight={result.path.map((s) => s.personId)} showToolbar={false} className="h-[380px] sm:h-[480px]" />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
