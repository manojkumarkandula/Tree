import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ReactFlow, ReactFlowProvider, Background, Controls, MiniMap, Handle, Position, useReactFlow, useNodesInitialized,
  type Node, type Edge, type NodeProps,
} from '@xyflow/react';
import { ChevronDown, ChevronUp, Maximize2, Users, GitBranch, Network, LayoutGrid, Rows3 } from 'lucide-react';
import { useApp } from '../store';
import { layoutTree, visiblePeople, type ViewMode } from '../lib/layout';
import { lifespan, shortName } from '../lib/graph';
import { Avatar, genColor, PersonPicker } from './ui';
import { CompactView } from './CompactView';

type PersonData = { id: string; rel?: string; isYou: boolean; selected: boolean; gen: number; hasKids: boolean; collapsed: boolean; dim: boolean; mini: boolean; onToggle: (id: string) => void };
type PersonNodeT = Node<PersonData, 'person'>;

const PersonNode = memo(function PersonNode({ data }: NodeProps<PersonNodeT>) {
  const { graph } = useApp();
  const p = graph.get(data.id);
  if (!p) return null;
  if (data.mini) {
    return (
      <div className={`flex flex-col items-center w-[72px] transition-opacity ${data.dim ? 'opacity-35' : ''}`} title={shortName(p)}>
        <Handle type="target" position={Position.Top} />
        <Avatar person={p} size={44} ring={data.isYou ? 'var(--accent)' : data.selected ? 'var(--gold)' : genColor(data.gen)} />
        <div className="mt-1 text-[11px] font-medium leading-tight text-center line-clamp-2 text-ink">{p.first_name || p.nickname}</div>
        <Handle type="source" position={Position.Bottom} />
      </div>
    );
  }
  return (
    <div className={`group relative w-full h-full rounded-2xl border bg-surface shadow-card flex items-center gap-2.5 pl-3 pr-2 transition-all
      ${data.selected ? 'border-accent ring-2 ring-accent/30' : 'border-line'} ${data.isYou ? 'ring-2 ring-gold/70' : ''} ${data.dim ? 'opacity-35' : ''}
      ${p._pending ? 'border-dashed border-warn' : ''}`}>
      <Handle type="target" position={Position.Top} />
      <span className="absolute left-0 top-3 bottom-3 w-1 rounded-r-full" style={{ background: genColor(data.gen) }} />
      <Avatar person={p} size={40} />
      <div className="min-w-0 flex-1">
        <div className="text-[13.5px] font-semibold leading-tight truncate">{shortName(p)}</div>
        <div className="text-[11.5px] text-muted truncate">{lifespan(p) || ' '}{!p.is_living && ' †'}</div>
        {data.rel && (
          <div className={`mt-0.5 text-[10.5px] leading-tight font-semibold truncate ${data.isYou ? 'text-gold' : 'text-accent'}`}>{data.rel}</div>
        )}
      </div>
      {data.hasKids && (
        <button
          className="nodrag absolute -bottom-3 left-1/2 -translate-x-1/2 size-6 rounded-full bg-surface border border-line shadow grid place-items-center text-muted hover:text-ink"
          onClick={(e) => { e.stopPropagation(); data.onToggle(data.id); }}
          aria-label={data.collapsed ? 'Expand branch' : 'Collapse branch'} title={data.collapsed ? 'Expand branch' : 'Collapse branch'}>
          {data.collapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
        </button>
      )}
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
});

function UnionNode({ data }: NodeProps<Node<{ former: boolean }, 'union'>>) {
  return (
    <div className={`size-2.5 rounded-full ${data.former ? 'bg-muted/50' : 'bg-gold'}`}>
      <Handle type="target" position={Position.Top} />
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}

const nodeTypes = { person: PersonNode, union: UnionNode };

export const VIEW_MODES: { id: ViewMode | 'compact'; label: string; icon: typeof Users }[] = [
  { id: 'family', label: 'Family tree', icon: Network },
  { id: 'descendants', label: 'Descendants', icon: GitBranch },
  { id: 'ancestors', label: 'Ancestors', icon: Rows3 },
  { id: 'compact', label: 'Compact', icon: Users },
  { id: 'overview', label: 'Overview', icon: LayoutGrid },
];

interface Props {
  selectedId: string | null;
  onSelect: (id: string) => void;
  highlight?: string[];
  className?: string;
  initialMode?: ViewMode | 'compact';
  showToolbar?: boolean;
}

function Inner({ selectedId, onSelect, highlight, className = '', initialMode = 'family', showToolbar = true }: Props) {
  const { graph, engine, perspective } = useApp();
  const [mode, setMode] = useState<ViewMode | 'compact'>(initialMode);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [isMobile, setIsMobile] = useState(() => window.matchMedia('(max-width: 640px)').matches);
  const rf = useReactFlow();
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 640px)');
    const h = () => setIsMobile(mq.matches);
    mq.addEventListener('change', h);
    return () => mq.removeEventListener('change', h);
  }, []);

  const focus = selectedId ?? perspective ?? graph.persons.keys().next().value ?? null;
  const toggle = useCallback((id: string) => setCollapsed((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; }), []);
  const gens = useMemo(() => graph.generations(), [graph]);
  const mini = mode === 'overview';
  const layoutMode: ViewMode = mode === 'compact' ? 'family' : mode;
  const focusKey = layoutMode === 'descendants' || layoutMode === 'ancestors' ? focus : null;

  const { nodes, edges } = useMemo(() => {
    if (mode === 'compact') return { nodes: [], edges: [] };
    const ids = visiblePeople(graph, layoutMode, focusKey, collapsed);
    const size = mini ? { nodeW: 72, nodeH: 70 } : isMobile ? { nodeW: 184, nodeH: 68 } : { nodeW: 196, nodeH: 70 };
    const lay = layoutTree(graph, ids, { ...size, compact: mini || isMobile });
    const hl = new Set(highlight ?? []);
    const nodes: Node[] = lay.nodes.map((n) => n.kind === 'person'
      ? {
        id: n.id, type: 'person', position: { x: n.x, y: n.y }, width: n.w, height: n.h, draggable: false,
        data: {
          id: n.id, gen: gens.get(n.id) ?? 0, isYou: n.id === perspective, selected: n.id === selectedId,
          rel: perspective ? (n.id === perspective ? 'You' : engine.describe(perspective, n.id).label) : undefined,
          hasKids: graph.childrenOf(n.id).length > 0 && layoutMode !== 'ancestors', collapsed: collapsed.has(n.id),
          dim: hl.size > 0 && !hl.has(n.id), mini, onToggle: toggle,
        } satisfies PersonData,
      }
      : { id: n.id, type: 'union', position: { x: n.x, y: n.y }, width: n.w, height: n.h, draggable: false, selectable: false, data: { former: n.status === 'divorced' || n.status === 'annulled' || n.status === 'separated' } });
    const pathPairs = new Set<string>();
    for (let i = 1; i < (highlight?.length ?? 0); i++) pathPairs.add([highlight![i - 1], highlight![i]].sort().join('|'));
    const edges: Edge[] = lay.edges.map((e) => {
      const partnersOf = (uid: string) => lay.edges.filter((x) => x.target === uid && x.kind === 'partner').map((x) => x.source);
      let hot = false;
      if (pathPairs.size) {
        const a = e.source.startsWith('u:') ? partnersOf(e.source) : [e.source];
        const b = e.target.startsWith('u:') ? partnersOf(e.target) : [e.target];
        if (e.kind === 'child') hot = a.some((x) => pathPairs.has([x, e.target].sort().join('|')));
        else hot = b.some((y) => y !== e.source && pathPairs.has([e.source, y].sort().join('|')))
          || lay.edges.some((c) => c.source === e.target && c.kind === 'child' && pathPairs.has([e.source, c.target].sort().join('|')));
      }
      return {
        id: e.id, source: e.source, target: e.target, type: e.kind === 'partner' ? 'straight' : 'smoothstep',
        className: [e.kind === 'partner' ? 'partner' : '', e.former ? 'former' : '', e.adoptive ? 'adoptive' : '', hot ? 'highlight' : ''].join(' '),
        selectable: false, focusable: false,
        ...(e.kind === 'child' ? { pathOptions: { borderRadius: 12 } } : {}),
      } as Edge;
    });
    return { nodes, edges };
  }, [graph, engine, mode, layoutMode, focusKey, collapsed, perspective, selectedId, highlight, isMobile, gens, mini, toggle]);

  // Re-fit when the visible structure changes; centre on a newly selected person
  const structureKey = `${mode}|${focusKey}|${collapsed.size}|${nodes.length}|${isMobile}|${perspective}`;
  const initialized = useNodesInitialized();
  const position = useRef<() => void>(() => {});
  position.current = () => {
    // Phones: a whole family fitted to 375px is unreadable, so start centred on the focus person at a legible zoom.
    const anchor = nodes.find((n) => n.id === (selectedId ?? perspective)) ?? nodes.find((n) => n.id === focus);
    if (isMobile && !mini && nodes.length > 10 && anchor) {
      rf.setCenter(anchor.position.x + (anchor.width ?? 0) / 2, anchor.position.y + (anchor.height ?? 0) / 2 + 80, { zoom: 0.8, duration: 300 });
    } else rf.fitView({ padding: 0.15, duration: 300, maxZoom: 1 });
  };
  useEffect(() => {
    // React Flow may not be ready on the first frames; position again shortly after to be safe.
    const ts = [60, 320].map((ms) => setTimeout(() => position.current(), ms));
    return () => ts.forEach(clearTimeout);
  }, [structureKey, initialized]);
  useEffect(() => {
    if (!selectedId || mode === 'compact') return;
    const n = nodes.find((x) => x.id === selectedId);
    if (n) rf.setCenter(n.position.x + (n.width ?? 0) / 2, n.position.y + (n.height ?? 0) / 2 + (isMobile ? 120 : 0), { zoom: Math.max(rf.getZoom(), isMobile ? 0.85 : 1), duration: 400 });
  }, [selectedId]); // eslint-disable-line

  return (
    <div className={`relative flex flex-col ${className}`}>
      {showToolbar && (
        <div className="flex items-center gap-2 p-2 border-b border-line bg-surface/80 backdrop-blur overflow-x-auto scrollbar-none">
          {VIEW_MODES.map((m) => (
            <button key={m.id} onClick={() => setMode(m.id)}
              className={`chip shrink-0 h-9 px-3 text-[13px] border transition ${mode === m.id ? 'bg-accent text-accent-ink border-accent' : 'bg-surface border-line text-ink hover:bg-surface-2'}`}>
              <m.icon size={14} /> {m.label}
            </button>
          ))}
          {collapsed.size > 0 && mode !== 'compact' && (
            <button className="chip shrink-0 h-9 px-3 text-[13px] border border-line bg-surface" onClick={() => setCollapsed(new Set())}>
              <Maximize2 size={14} /> Expand all
            </button>
          )}
        </div>
      )}
      {(mode === 'descendants' || mode === 'ancestors') && !selectedId && (
        <div className="px-3 py-2 text-xs text-muted bg-surface-2 border-b border-line">
          Showing {mode} of <b className="text-ink">{shortName(graph.get(focus ?? ''))}</b>. Tap anyone to re-centre.
        </div>
      )}
      <div className="relative flex-1 min-h-0">
        {mode === 'compact' ? (
          <CompactView personId={focus} onSelect={onSelect} />
        ) : nodes.length === 0 ? (
          <div className="absolute inset-0 grid place-items-center text-muted text-sm p-6 text-center">No family members yet.</div>
        ) : (
          <ReactFlow
            nodes={nodes} edges={edges} nodeTypes={nodeTypes}
            onNodeClick={(_, n) => n.type === 'person' && onSelect(n.id)}
            nodesDraggable={false} nodesConnectable={false} elementsSelectable={false}
            minZoom={0.08} maxZoom={2.2}
            panOnScroll={!isMobile} zoomOnPinch preventScrolling proOptions={{ hideAttribution: true }}
            onlyRenderVisibleElements={nodes.length > 300}
          >
            <Background gap={22} size={1} color="var(--line)" />
            <Controls showInteractive={false} position="bottom-right" />
            {!isMobile && nodes.length > 20 && (
              <MiniMap pannable zoomable position="bottom-left" nodeColor={(n) => (n.type === 'person' ? genColor((n.data as PersonData).gen) : 'transparent')} nodeStrokeWidth={0} maskColor="rgb(0 0 0 / 0.06)" />
            )}
          </ReactFlow>
        )}
      </div>
    </div>
  );
}

export function TreeView(props: Props) {
  return <ReactFlowProvider><Inner {...props} /></ReactFlowProvider>;
}

export function TreeSearch({ onPick }: { onPick: (id: string) => void }) {
  const [v, setV] = useState<string | null>(null);
  return <PersonPicker value={v} onChange={(id) => { setV(null); if (id) onPick(id); }} placeholder="Find someone in the tree…" />;
}
