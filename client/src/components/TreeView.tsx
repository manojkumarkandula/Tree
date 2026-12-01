import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ReactFlow, ReactFlowProvider, Background, Controls, MiniMap, Handle, Position, useReactFlow, useNodesInitialized, BaseEdge, SelectionMode,
  type Node, type Edge, type NodeProps, type EdgeProps, type NodeChangeset,
} from '@xyflow/react';
import { ChevronDown, ChevronUp, Maximize2, Users, GitBranch, Network, LayoutGrid, Rows3, Plus, LogIn, Move, RotateCcw, Check } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useApp } from '../store';
import { layoutTree, visiblePeople, type Offsets, type ViewMode } from '../lib/layout';
import { api, type ApiError } from '../lib/api';
import { lifespan, shortName } from '../lib/graph';
import { Avatar, Confirm, genColor, PersonPicker } from './ui';
import { CompactView } from './CompactView';

type PersonData = { id: string; size: number; rel?: string; isYou: boolean; selected: boolean; linked: boolean; picked: boolean; gen: number; hasKids: boolean; collapsed: boolean; dim: boolean; mini: boolean; movable: boolean; onToggle: (id: string) => void };
type PersonNodeT = Node<PersonData, 'person'>;

// Tree nodes show the person's photo (initials when there is no photo) with their first name below.
// Full name, dates and relationship are in the tooltip and the profile that opens on tap.
const PersonNode = memo(function PersonNode({ data }: NodeProps<PersonNodeT>) {
  const { graph } = useApp();
  const p = graph.get(data.id);
  if (!p) return null;
  const label = [shortName(p), lifespan(p), data.rel].filter(Boolean).join(' · ');
  const first = p.first_name || p.nickname || p.last_name || '?';
  const ring = data.isYou ? 'var(--gold)' : data.selected ? 'var(--accent)' : genColor(data.gen);
  return (
    <div className={`relative flex flex-col items-center w-full h-full transition-opacity ${data.dim ? 'opacity-35' : ''} ${data.movable ? 'cursor-grab active:cursor-grabbing' : ''}`} title={label} aria-label={label} role="button">
      <Handle type="target" position={Position.Top} />
      <div className={`relative rounded-full mt-[3px] transition-[transform,box-shadow] hover:scale-105 ${data.selected || data.linked ? 'node-glow' : ''} ${data.selected ? 'node-glow-strong' : ''} ${data.picked ? 'node-picked' : ''} ${p._pending ? 'outline-2 outline-dashed outline-warn outline-offset-4' : ''}`}>
        <Avatar person={p} size={data.size} ring={ring} />
        {data.hasKids && !data.mini && (
          <button
            className="nodrag absolute -bottom-1 -right-1 size-5 rounded-full bg-surface border border-line shadow grid place-items-center text-muted hover:text-ink"
            onClick={(e) => { e.stopPropagation(); data.onToggle(data.id); }}
            aria-label={data.collapsed ? 'Expand branch' : 'Collapse branch'} title={data.collapsed ? 'Expand branch' : 'Collapse branch'}>
            {data.collapsed ? <ChevronDown size={12} /> : <ChevronUp size={12} />}
          </button>
        )}
      </div>
      {!data.mini && (
        <div
          className={`mt-1 px-1 max-w-[calc(100%+18px)] truncate text-center text-[11px] leading-tight rounded ${data.isYou ? 'font-bold text-ink' : 'font-medium text-ink/85'} ${data.selected ? 'bg-accent/15' : ''}`}
          style={{ textShadow: '0 0 3px var(--bg), 0 0 3px var(--bg)' }}>
          {first}
        </div>
      )}
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
});

function UnionNode({ data }: NodeProps<Node<{ former: boolean; solo?: boolean; glow?: boolean }, 'union'>>) {
  return (
    <div className={`size-2.5 rounded-full ${data.solo ? 'opacity-0' : data.glow ? 'bg-accent union-glow' : data.former ? 'bg-muted/50' : 'bg-gold'}`}>
      <Handle type="target" position={Position.Top} />
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}

const nodeTypes = { person: PersonNode, union: UnionNode };

// Sizes and connection points are given up front. Otherwise React Flow forgets its measured ones whenever the node
// list is rebuilt (every step of a drag): lines vanish and "fit to screen" stops working.
const handlesFor = (w: number, h: number) => [
  { type: 'target' as const, position: Position.Top, x: w / 2, y: 0, width: 1, height: 1 },
  { type: 'source' as const, position: Position.Bottom, x: w / 2, y: h, width: 1, height: 1 },
];

// Links are routed by the layout (lib/layout.ts); the edge only draws the precomputed path.
function RoutedEdge({ id, data }: EdgeProps<Edge<{ d: string }>>) {
  return <BaseEdge id={id} path={data?.d ?? ''} />;
}
const edgeTypes = { routed: RoutedEdge };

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
  /** Full-screen tree with floating, minimal controls. */
  immersive?: boolean;
}

function Inner({ selectedId, onSelect, highlight, className = '', initialMode = 'family', showToolbar = true, immersive = false }: Props) {
  const { graph, engine, perspective, isAdmin, data: treeData, refresh, toast } = useApp();
  const [mode, setMode] = useState<ViewMode | 'compact'>(initialMode);
  // Admins can rearrange people by dragging; links stretch to follow and the positions are saved for everyone.
  const [arrange, setArrange] = useState(false);
  const [live, setLive] = useState<Offsets | null>(null);
  const [dragging, setDragging] = useState<Set<string>>(new Set());
  const [confirmReset, setConfirmReset] = useState(false);
  // people picked for moving together (box-select on a computer, or Ctrl/Shift-click)
  const [picked, setPicked] = useState<Set<string>>(new Set());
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

  // manual positions belong to the main family tree (other views are arranged differently)
  const saved = treeData?.settings.positions;
  const useManual = layoutMode === 'family' && !mini;
  // Arranging is the slow part and runs only when the family, the view or the saved positions change. Saved
  // moves are anchors: each row is re-arranged around them, so the rest of the row closes up and links stay
  // as short as they can be. Drawing (cheap) follows a drag live.
  const base = useMemo(() => {
    if (mode === 'compact') return null;
    const ids = visiblePeople(graph, layoutMode, focusKey, collapsed);
    const size = mini ? { nodeW: 40, nodeH: 40 } : isMobile ? { nodeW: 56, nodeH: 74 } : { nodeW: 64, nodeH: 82 };
    return layoutTree(graph, ids, { ...size, compact: mini || isMobile, pins: useManual ? saved : undefined });
  }, [graph, mode, layoutMode, focusKey, collapsed, isMobile, mini, useManual, saved]);
  // sideways moves are already built into the arrangement; only the small up/down nudges remain to draw
  const verticalOnly = useMemo(() => Object.fromEntries(Object.entries(saved ?? {}).map(([id, o]) => [id, [0, o[1]] as [number, number]])), [saved]);
  const offsets: Offsets = useMemo(() => (useManual ? live ?? verticalOnly : {}), [useManual, live, verticalOnly]);
  const movable = isAdmin && arrange && layoutMode === 'family' && !mini;
  useEffect(() => { if (!movable) setPicked(new Set()); }, [movable]);

  const { nodes, edges } = useMemo(() => {
    if (!base) return { nodes: [], edges: [] };
    const lay = base.route(offsets, dragging);
    const hl = new Set(highlight ?? []);
    // the selected person's direct connections: partners, children and parents
    const sel = selectedId;
    const selUnions = new Set(lay.edges.filter((e) => e.kind === 'partner' && e.source === sel).map((e) => e.target));
    if (sel && lay.nodes.some((n) => n.id === 'u:solo:' + sel)) selUnions.add('u:solo:' + sel);
    const parentUnion = sel ? lay.edges.find((e) => e.kind === 'child' && e.target === sel && e.source.startsWith('u:'))?.source : undefined;
    const glows = (e: (typeof lay.edges)[number]) => !!sel && (e.kind === 'partner'
      ? selUnions.has(e.target) || e.target === parentUnion
      : selUnions.has(e.source) || e.target === sel || e.source === sel);
    const linked = new Set<string>();
    for (const e of lay.edges) {
      if (!glows(e)) continue;
      if (e.kind === 'partner') linked.add(e.source);
      else { if (!e.source.startsWith('u:')) linked.add(e.source); linked.add(e.target); }
    }
    if (sel) linked.delete(sel);
    const nodes: Node[] = lay.nodes.map((n) => n.kind === 'person'
      ? {
        id: n.id, type: 'person', position: { x: n.x, y: n.y }, width: n.w, height: n.h, measured: { width: n.w, height: n.h }, handles: handlesFor(n.w, n.h), draggable: movable, selected: movable && picked.has(n.id), selectable: movable,
        data: {
          id: n.id, size: n.w - 6, gen: gens.get(n.id) ?? 0, isYou: n.id === perspective, selected: n.id === selectedId, linked: linked.has(n.id), picked: movable && picked.has(n.id), movable,
          rel: perspective ? (n.id === perspective ? 'You' : engine.describe(perspective, n.id).display) : undefined,
          hasKids: graph.childrenOf(n.id).length > 0 && layoutMode !== 'ancestors', collapsed: collapsed.has(n.id),
          dim: hl.size > 0 && !hl.has(n.id), mini, onToggle: toggle,
        } satisfies PersonData,
      }
      : { id: n.id, type: 'union', position: { x: n.x, y: n.y }, width: n.w, height: n.h, measured: { width: n.w, height: n.h }, handles: handlesFor(n.w, n.h), draggable: false, selectable: false, data: { former: n.status === 'divorced' || n.status === 'annulled' || n.status === 'separated', solo: n.status === 'solo', glow: selUnions.has(n.id) || n.id === parentUnion } });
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
      const glow = glows(e);
      return {
        id: e.id, source: e.source, target: e.target, type: 'routed', data: { d: e.d }, zIndex: glow ? 1 : 0,
        className: [e.kind === 'partner' ? 'partner' : '', e.former ? 'former' : '', e.adoptive ? 'adoptive' : '', hot ? 'highlight' : '', glow ? 'glow' : sel ? 'faded' : ''].join(' '),
        selectable: false, focusable: false,
      } as Edge;
    });
    return { nodes, edges };
  }, [base, offsets, dragging, graph, engine, perspective, selectedId, highlight, gens, mini, toggle, movable, picked, collapsed, layoutMode]);

  // while dragging: offsets from the current arrangement (drawn live); when dropped: saved relative to the
  // automatic layout, and the tree re-arranges itself around the new spot
  const offsetFrom = (from: Map<string, { x: number; y: number }> | undefined, id: string, x: number, y: number): [number, number] | null => {
    const b = from?.get(id);
    return b ? [Math.round(x - b.x), Math.round(y - b.y)] : null;
  };
  // one or many people dragged: redraw live while moving, save when dropped
  const dragMany = (moved: Node[]) => {
    const next: Offsets = { ...(live ?? verticalOnly) };
    const ids = new Set<string>();
    for (const n of moved) { if (n.type !== 'person') continue; const o = offsetFrom(base?.basePos, n.id, n.position.x, n.position.y); if (o) { next[n.id] = o; ids.add(n.id); } }
    setDragging(ids);
    setLive(next);
  };
  // A drop says "put them here, between these two people". It is saved as a place in the automatic layout
  // between the same two neighbours; the tree then re-arranges with that order, evenly packed.
  const dropMany = (moved: Node[]) => {
    setDragging(new Set());
    if (!base) return;
    const next: Offsets = { ...(saved ?? {}) };
    const movedIds = new Set(moved.filter((n) => n.type === 'person').flatMap((n) => base.blockOf.get(n.id) ?? [n.id]));
    for (const n of moved) {
      if (n.type !== 'person') continue;
      const shown = base.basePos.get(n.id), auto = base.autoPos.get(n.id);
      if (!shown || !auto) continue;
      const w = n.width ?? 64;
      const dropC = n.position.x + w / 2;
      // neighbours in the same row as shown now (whole couples), left and right of the drop point
      const row = [...base.basePos.entries()].filter(([id, p]) => !movedIds.has(id) && Math.abs(p.y - shown.y) < 10);
      const blocks = new Map<string, { ids: string[]; l: number; r: number }>();
      for (const [id, p] of row) {
        const key = (base.blockOf.get(id) ?? [id]).join('|');
        const b = blocks.get(key) ?? { ids: base.blockOf.get(id) ?? [id], l: Infinity, r: -Infinity };
        b.l = Math.min(b.l, p.x + w / 2); b.r = Math.max(b.r, p.x + w / 2);
        blocks.set(key, b);
      }
      const bs = [...blocks.values()];
      const left = bs.filter((b) => (b.l + b.r) / 2 < dropC).sort((a, b) => b.r - a.r)[0];
      const right = bs.filter((b) => (b.l + b.r) / 2 >= dropC).sort((a, b) => a.l - b.l)[0];
      const autoC = (b: { ids: string[] }, side: 'l' | 'r') => {
        const xs = b.ids.map((id) => (base.autoPos.get(id)?.x ?? 0) + w / 2);
        return side === 'l' ? Math.min(...xs) : Math.max(...xs);
      };
      const target = left && right ? (autoC(left, 'r') + autoC(right, 'l')) / 2
        : left ? autoC(left, 'r') + w : right ? autoC(right, 'l') - w : auto.x + w / 2;
      const dx = Math.round(target - (auto.x + w / 2)), dy = Math.round(n.position.y - shown.y);
      if (Math.abs(dx) < 2 && Math.abs(dy) < 2) delete next[n.id]; else next[n.id] = [dx, dy];
    }
    savePositions(next);
  };
  // selection is kept here (the tree's nodes are controlled), so a box-selected group stays selected
  const onNodesChange = (changes: NodeChangeset) => {
    if (!movable) return;
    const sel = changes.getByType('select');
    if (!sel.length) return;
    setPicked((prev) => {
      const n = new Set(prev);
      for (const c of sel) { if (!c.id.startsWith('u:')) { if (c.selected) n.add(c.id); else n.delete(c.id); } }
      return n;
    });
  };
  const savePositions = async (next: Offsets) => {
    // the dragged positions stay on screen until the re-arranged tree arrives
    try {
      await api('/settings', { method: 'PUT', body: { positions: next } });
      await refresh();
    } catch (e) {
      toast((e as ApiError).message || 'Could not save the new position', 'error');
    } finally { setLive(null); }
  };

  // Re-fit when the visible structure changes; centre on a newly selected person
  const structureKey = `${mode}|${focusKey}|${collapsed.size}|${nodes.length}|${isMobile}|${perspective}`;
  const initialized = useNodesInitialized();
  const position = useRef<() => void>(() => {});
  position.current = () => {
    // Phones: a whole family fitted to 375px is unreadable, so start centred on the focus person at a legible zoom.
    const anchor = nodes.find((n) => n.id === (selectedId ?? perspective)) ?? nodes.find((n) => n.id === focus);
    if (isMobile && !mini && nodes.length > 20 && anchor) {
      rf.setCenter(anchor.position.x + (anchor.width ?? 0) / 2, anchor.position.y + (anchor.height ?? 0) / 2 + 80, { zoom: 1.1, duration: 300 });
    } else rf.fitView({ padding: immersive ? { top: '88px', bottom: '96px', left: '24px', right: '24px' } : 0.15, duration: 300, maxZoom: 1 });
  };
  // Fit only when the family or the view changes, never after someone is moved (that would make the view jump).
  const fitted = useRef('');
  useEffect(() => {
    if (!initialized || fitted.current === structureKey) return;
    fitted.current = structureKey;
    // React Flow may not be ready on the first frames; position again shortly after to be safe.
    // (not cancelled on re-render: the guard above already prevents fitting twice for the same structure)
    for (const ms of [60, 320]) setTimeout(() => position.current(), ms);
  }, [structureKey, initialized]);
  useEffect(() => {
    if (!selectedId || mode === 'compact') return;
    const n = nodes.find((x) => x.id === selectedId);
    if (n) rf.setCenter(n.position.x + (n.width ?? 0) / 2, n.position.y + (n.height ?? 0) / 2 + (isMobile ? 120 : 0), { zoom: Math.max(rf.getZoom(), isMobile ? 0.85 : 1), duration: 400 });
  }, [selectedId]); // eslint-disable-line

  const scoped = (mode === 'descendants' || mode === 'ancestors') && !selectedId;
  const hasManual = Object.keys(saved ?? {}).length > 0;

  return (
    <div className={`relative flex flex-col ${immersive ? 'tree-immersive' : ''} ${className}`}>
      {immersive && showToolbar && (
        <div className="absolute z-10 left-1/2 -translate-x-1/2 bottom-[calc(16px+env(safe-area-inset-bottom))] flex flex-col items-center gap-2">
          {collapsed.size > 0 && mode !== 'compact' && (
            <button className="glass chip h-8 px-3 text-[12px] text-ink" onClick={() => setCollapsed(new Set())}>
              <Maximize2 size={13} /> Expand all
            </button>
          )}
          {movable && (
            <div className="glass chip h-9 pl-3 pr-1 text-[12px] text-ink gap-1.5 whitespace-nowrap">
              <Move size={13} className="text-accent" />
              {picked.size > 1 ? <span><b>{picked.size}</b> selected · drag to move together</span>
                : isMobile ? 'Drag anyone to move them' : 'Drag to move · drag empty space to select a group'}
              {picked.size > 0 && <button className="h-7 px-2 rounded-full hover:bg-surface-2 text-muted hover:text-ink" onClick={() => setPicked(new Set())}>Clear</button>}
              {hasManual && <button className="h-7 px-2 rounded-full hover:bg-surface-2 inline-flex items-center gap-1 text-muted hover:text-ink" onClick={() => setConfirmReset(true)}><RotateCcw size={12} /> Reset</button>}
              <button className="h-7 px-2.5 rounded-full bg-accent text-accent-ink inline-flex items-center gap-1" onClick={() => setArrange(false)}><Check size={12} /> Done</button>
            </div>
          )}
          <div className="glass rounded-full p-1 flex items-center gap-0.5" role="tablist" aria-label="Tree view">
            {VIEW_MODES.map((m) => {
              const on = mode === m.id;
              return (
                <button key={m.id} onClick={() => setMode(m.id)} role="tab" aria-selected={on} aria-label={m.label} title={m.label}
                  className={`h-10 rounded-full inline-flex items-center justify-center gap-1.5 text-[13px] font-medium transition-all ${on ? 'bg-accent text-accent-ink px-3.5' : 'w-10 text-muted hover:text-ink'}`}>
                  <m.icon size={17} />{on && <span className="whitespace-nowrap">{m.label}</span>}
                </button>
              );
            })}
            {isAdmin && mode === 'family' && (
              <button onClick={() => setArrange((a) => !a)} aria-pressed={arrange} aria-label="Move people" title="Move people (admin)"
                className={`h-10 w-10 rounded-full inline-flex items-center justify-center transition-all border-l border-line/60 ${arrange ? 'bg-accent text-accent-ink' : 'text-muted hover:text-ink'}`}>
                <Move size={17} />
              </button>
            )}
          </div>
        </div>
      )}
      {immersive && scoped && (
        <div className="absolute z-10 left-1/2 -translate-x-1/2 bottom-[calc(76px+env(safe-area-inset-bottom))] glass chip h-8 px-3 text-[12px] text-muted whitespace-nowrap">
          {mode === 'descendants' ? 'Descendants' : 'Ancestors'} of <b className="text-ink">{shortName(graph.get(focus ?? ''))}</b>
        </div>
      )}
      {!immersive && showToolbar && (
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
      {!immersive && scoped && (
        <div className="px-3 py-2 text-xs text-muted bg-surface-2 border-b border-line">
          Showing {mode} of <b className="text-ink">{shortName(graph.get(focus ?? ''))}</b>. Tap anyone to re-centre.
        </div>
      )}
      <div className="relative flex-1 min-h-0">
        {mode === 'compact' ? (
          <CompactView personId={focus} onSelect={onSelect} />
        ) : nodes.length === 0 ? (
          <EmptyTree />
        ) : (
          <ReactFlow
            nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
            onNodeClick={(_, n) => !movable && n.type === 'person' && onSelect(n.id)}
            nodesDraggable={movable} nodesConnectable={false} elementsSelectable={movable} nodeDragThreshold={4}
            onNodesChange={onNodesChange}
            // move mode on a computer: dragging on empty space draws a selection box (pan with the scroll wheel,
            // or by dragging with the right/middle button); Ctrl/Shift-click adds or removes people
            selectionOnDrag={movable && !isMobile} panOnDrag={movable && !isMobile ? [1, 2] : true}
            selectionMode={SelectionMode.Partial} multiSelectionKeyCode={['Meta', 'Control', 'Shift']}
            onPaneClick={() => movable && setPicked(new Set())}
            onNodeDrag={(_, _n, many) => dragMany(many)}
            onNodeDragStop={(_, _n, many) => dropMany(many)}
            onSelectionDrag={(_, many) => dragMany(many)}
            onSelectionDragStop={(_, many) => dropMany(many)}
            minZoom={0.08} maxZoom={2.2}
            panOnScroll={!isMobile} zoomOnPinch preventScrolling proOptions={{ hideAttribution: true }}
            onlyRenderVisibleElements={nodes.length > 300}
          >
            <Background gap={immersive ? 28 : 22} size={1} color="var(--line)" />
            {!(immersive && isMobile) && <Controls showInteractive={false} position="bottom-right" style={immersive ? { margin: 16 } : undefined} />}
            {!immersive && !isMobile && nodes.length > 20 && (
              <MiniMap pannable zoomable position="bottom-left" nodeColor={(n) => (n.type === 'person' ? genColor((n.data as PersonData).gen) : 'transparent')} nodeStrokeWidth={0} maskColor="rgb(0 0 0 / 0.06)" />
            )}
          </ReactFlow>
        )}
      </div>
      <Confirm open={confirmReset} onClose={() => setConfirmReset(false)} title="Reset positions?" confirmLabel="Reset"
        message="Everyone you moved goes back to the automatic arrangement. Relationships are not changed."
        onConfirm={() => savePositions({})} />
    </div>
  );
}

function EmptyTree() {
  const { canEdit, user } = useApp();
  return (
    <div className="absolute inset-0 grid place-items-center p-6">
      <div className="text-center max-w-xs">
        <img src="/favicon.svg" alt="" className="size-14 rounded-2xl mx-auto mb-4 opacity-90" />
        <h2 className="font-display text-2xl font-semibold">Your family tree starts here</h2>
        <p className="text-sm text-muted mt-2">
          {canEdit ? 'Add the first person, then connect parents, children and spouses from their profile.'
            : user ? 'An administrator needs to give you editor access before you can add people.'
            : 'No one has been added yet. Sign in to start building the tree.'}
        </p>
        {canEdit ? <Link to="/edit/new" className="btn-primary mt-5"><Plus size={17} /> Add the first person</Link>
          : !user && <Link to="/login" className="btn-primary mt-5"><LogIn size={17} /> Sign in</Link>}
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
