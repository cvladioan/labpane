import { useTheme, loadDisplay } from '../display';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  Handle,
  Position,
  EdgeLabelRenderer,
  useNodesState,
  useReactFlow,
  type Node,
  type Edge,
  type NodeProps,
  type EdgeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import type { PaneState, TopoNode, TopoLink, Hop, TopoView, PortState } from '../types';
import { DeviceIcon } from './DeviceIcon';
import { HopInspector } from './HopInspector';
import { tablesAt, updatesAt } from '../trace';
import { useTutor } from '../me';

const NODE_W = 110;
const ICON = 34;

const VLAN_COLORS: Record<string, string> = { '10': '#38bdf8', '20': '#a78bfa', '30': '#f472b6', '99': '#94a3b8' };
const PALETTE = ['#22d3ee', '#fb923c', '#4ade80', '#facc15', '#f87171', '#c084fc'];
export const vlanColor = (v: string) => VLAN_COLORS[v] ?? PALETTE[[...v].reduce((a, c) => a + c.charCodeAt(0), 0) % PALETTE.length];

const L3_KINDS = new Set(['router', 'l3switch', 'pc', 'server', 'cloud', 'firewall', 'phone']);
const OSPF_KINDS = new Set(['router', 'l3switch']);

type DeviceData = { node: TopoNode; hl: boolean; current: boolean; learned: boolean; dim: boolean; view: TopoView; hasShow: boolean };
type AreaData = { label: string; color: string; w: number; h: number };
type LinkData = { link: TopoLink; hl: boolean; offset: number; view: TopoView; dim: boolean; secondary: boolean; packet?: { key: string; reverse: boolean } };

function DeviceNode({ data }: NodeProps<Node<DeviceData>>) {
  const { node, hl, current, learned, dim, view, hasShow } = data;
  const ip = node.interfaces?.find((i) => i.ip)?.ip;
  const ipv6 = node.interfaces?.find((i) => i.ipv6)?.ipv6;
  const isHost = !['router', 'switch', 'l3switch'].includes(node.kind);
  const badges = view === 'physical' ? [] : (node.badges ?? []);
  return (
    <div className={`device ${hl ? 'hl' : ''} ${current ? 'current' : ''} ${dim ? 'dim' : ''}`} style={{ width: NODE_W }}>
      <div className="device-icon">
        <DeviceIcon kind={node.kind} size={ICON} />
        {learned && <span className="device-learned" title="Learned something at this hop">+</span>}
        {hasShow && <span className="device-cli" title="Show output available: click">{'>_'}</span>}
        <Handle type="source" position={Position.Top} className="center-handle" />
        <Handle type="target" position={Position.Top} className="center-handle" />
      </div>
      <div className="device-name">{node.label ?? node.id}</div>
      {ip && (isHost || view === 'l3') && <div className="device-sub">{ip}</div>}
      {ipv6 && (isHost || view === 'l3') && <div className="device-sub">{ipv6}</div>}
      {badges.length > 0 && (
        <div className="device-badges">
          {badges.map((b) => <span key={b} className="device-badge">{b}</span>)}
        </div>
      )}
    </div>
  );
}

function AreaNode({ data }: NodeProps<Node<AreaData>>) {
  return (
    <div className="area" style={{ width: data.w, height: data.h, borderColor: data.color, background: `${data.color}0d` }}>
      <span style={{ color: data.color }}>{data.label}</span>
    </div>
  );
}

const STATE_LABEL: Record<PortState, string> = {
  forwarding: 'FWD', blocking: 'BLK', down: 'DOWN', root: 'RP', designated: 'DP', alternate: 'ALT', 'err-disabled': 'ERR',
};
const stateClass = (s: PortState) => (s === 'blocking' || s === 'alternate' ? 'blk' : s === 'down' || s === 'err-disabled' ? 'down' : 'fwd');

const TRIM = 27; // links stop short of the icon so they don't run under it
const IF_DIST = 44; // interface names sit this far from the node centre
const STATE_DIST = 33; // STP port-state marks sit just outside the icon

function LinkEdge({ id, sourceX, sourceY, targetX, targetY, data }: EdgeProps<Edge<LinkData>>) {
  const d = data!;
  const l = d.link;
  // Offset parallel links sideways so both stay visible.
  const dx = targetX - sourceX;
  const dy = targetY - sourceY;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len, uy = dy / len;
  const ox = -uy * d.offset;
  const oy = ux * d.offset;
  const trim = Math.min(TRIM, len / 3);
  const sx = sourceX + ox + ux * trim, sy = sourceY + oy + uy * trim;
  const tx = targetX + ox - ux * trim, ty = targetY + oy - uy * trim;
  const path = `M ${sx},${sy} L ${tx},${ty}`;
  const fromA = (dist: number) => ({ x: sourceX + ox + ux * dist, y: sourceY + oy + uy * dist });
  const fromB = (dist: number) => ({ x: targetX + ox - ux * dist, y: targetY + oy - uy * dist });
  const mid = fromA(len / 2);
  // On short links the end labels would collide: tuck them in and drop the middle label.
  const ifDist = Math.min(IF_DIST, len * 0.3);
  const aPos = fromA(ifDist);
  const bPos = fromB(ifDist);
  const aMark = fromA(Math.min(STATE_DIST, len * 0.22));
  const bMark = fromB(Math.min(STATE_DIST, len * 0.22));
  // Interface names sit beside the line, not on it.
  const sgn = d.offset < 0 ? -1 : 1; // parallel links put their labels on opposite sides
  const side = { x: -uy * 9 * sgn, y: ux * 9 * sgn };

  let stroke: string | undefined;
  let label = l.label;
  const trunk = d.view === 'l2' && l.kind === 'trunk';
  if (d.view === 'l2') {
    if (l.kind === 'access' && l.vlans?.length) stroke = vlanColor(l.vlans[0]);
    if (trunk) label = `trunk ${(l.vlans ?? []).join(',')}`;
  } else if (d.view === 'l3') {
    label = l.subnet ?? (l.kind === 'trunk' ? undefined : l.label);
  } else if (d.view === 'physical' && (l.kind === 'access' || l.kind === 'trunk')) {
    label = undefined; // physical view: cabling only; VLANs live in the L2 view
  }
  const showMid = !!label && !d.dim && !d.secondary && len > 150;
  const down = l.aState === 'down' || l.bState === 'down' || l.aState === 'err-disabled' || l.bState === 'err-disabled';
  const showStates = d.view === 'l2';
  const cls = `link ${d.hl ? 'hl' : ''} ${d.packet ? 'active' : ''} ${d.dim ? 'dim' : ''} ${down ? 'down' : ''} ${trunk ? 'trunk' : ''} ${l.kind === 'wan' ? 'wan' : ''}`;

  return (
    <>
      <path d={path} className="link-hit" />
      <path
        id={id}
        d={path}
        className={cls}
        style={stroke && !d.hl && !d.packet ? { stroke } : undefined}
        strokeDasharray={l.style === 'dashed' || l.kind === 'wireless' ? '5 5' : undefined}
      >
        <title>{[l.label, l.subnet, l.aIf && `${l.a} ${l.aIf}`, l.bIf && `${l.b} ${l.bIf}`].filter(Boolean).join(' · ')}</title>
      </path>
      {trunk && !d.hl && !d.packet && <path d={path} className="link-trunk-core" />}
      {d.hl && <path d={path} className="link-hl-flow" />}
      {d.packet && (
        <g key={d.packet.key}>
          <circle r="5" className="packet">
            <animateMotion dur="1.1s" fill="freeze" path={path} keyPoints={d.packet.reverse ? '1;0' : '0;1'} keyTimes="0;1" calcMode="linear" />
          </circle>
        </g>
      )}
      {showStates && l.aState && <circle cx={aMark.x} cy={aMark.y} r={4} className={`port-dot ${stateClass(l.aState)}`}><title>{`${l.a} ${l.aIf ?? ''}: ${l.aState}`}</title></circle>}
      {showStates && l.bState && <circle cx={bMark.x} cy={bMark.y} r={4} className={`port-dot ${stateClass(l.bState)}`}><title>{`${l.b} ${l.bIf ?? ''}: ${l.bState}`}</title></circle>}
      <EdgeLabelRenderer>
        {showMid && (
          <div className={`link-label ${d.hl ? 'hl' : ''}`} style={{ transform: `translate(-50%,-50%) translate(${mid.x}px,${mid.y}px)` }}>
            {d.view === 'l2' && l.vlans?.length
              ? l.vlans.map((v) => <span key={v} className="vlan-dot" style={{ background: vlanColor(v) }} title={`VLAN ${v}`} />)
              : null}
            {label}
          </div>
        )}
        {l.aIf && !d.dim && d.view !== 'l3' && (
          <div className="if-label" style={{ transform: `translate(-50%,-50%) translate(${aPos.x + side.x}px,${aPos.y + side.y}px)` }}>{l.aIf}</div>
        )}
        {l.bIf && !d.dim && d.view !== 'l3' && (
          <div className="if-label" style={{ transform: `translate(-50%,-50%) translate(${bPos.x + side.x}px,${bPos.y + side.y}px)` }}>{l.bIf}</div>
        )}
        {showStates && l.aState && stateClass(l.aState) !== 'fwd' && (
          <div className={`port-state ${stateClass(l.aState)}`} style={{ transform: `translate(-50%,-50%) translate(${aMark.x - side.x * 1.6}px,${aMark.y - side.y * 1.6}px)` }}>{STATE_LABEL[l.aState]}</div>
        )}
        {showStates && l.bState && stateClass(l.bState) !== 'fwd' && (
          <div className={`port-state ${stateClass(l.bState)}`} style={{ transform: `translate(-50%,-50%) translate(${bMark.x - side.x * 1.6}px,${bMark.y - side.y * 1.6}px)` }}>{STATE_LABEL[l.bState]}</div>
        )}
      </EdgeLabelRenderer>
    </>
  );
}

function areaNodes(topo: import('../types').Topology, view: TopoView): Node[] {
  return (topo.areas ?? [])
    .filter((a) => view === 'physical' || !a.view || a.view === 'all' || a.view === view)
    .map((a) => {
      const ns = topo.nodes.filter((n) => a.nodes.includes(n.id));
      const pad = 22;
      const x0 = Math.min(...ns.map((n) => n.x)) - pad;
      const y0 = Math.min(...ns.map((n) => n.y)) - pad - 10;
      const x1 = Math.max(...ns.map((n) => n.x + NODE_W)) + pad;
      const y1 = Math.max(...ns.map((n) => n.y + 100)) + pad;
      return {
        id: `area:${a.id}`, type: 'area', position: { x: x0, y: y0 }, draggable: false, selectable: false, zIndex: -1,
        data: { label: a.label, color: a.color ?? '#64748b', w: x1 - x0, h: y1 - y0 },
      };
    });
}

const nodeTypes = { device: DeviceNode, area: AreaNode };
const edgeTypes = { link: LinkEdge };

const VIEWS: { id: TopoView; label: string }[] = [
  { id: 'physical', label: 'Physical' },
  { id: 'l2', label: 'L2' },
  { id: 'l3', label: 'L3' },
  { id: 'ospf', label: 'OSPF' },
];

/** Keeps the whole map in view when the canvas is resized (inspector opens, window/split changes) or the map changes. */
function AutoFit({ target, keys }: { target: React.RefObject<HTMLDivElement | null>; keys: unknown[] }) {
  const { fitView } = useReactFlow();
  useEffect(() => {
    const el = target.current;
    if (!el) return;
    let t: ReturnType<typeof setTimeout>;
    const ro = new ResizeObserver(() => {
      clearTimeout(t);
      t = setTimeout(() => fitView({ padding: 0.12, duration: 150 }), 60);
    });
    ro.observe(el);
    return () => {
      clearTimeout(t);
      ro.disconnect();
    };
  }, [target, fitView]);
  useEffect(() => {
    const t = setTimeout(() => fitView({ padding: 0.12, duration: 150 }), 80);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, keys);
  return null;
}

export function TopologyView(props: {
  pane: PaneState;
  hop: number;
  onHop: (i: number) => void;
  onView: (v: TopoView) => void;
  onPredict: (hop: number, guesses: Record<string, string>, reasoning: string) => Promise<void>;
  onGuessFault: (where: string) => void;
  onAsk: (text: string) => void;
  busy: boolean;
}) {
  const tutor = useTutor();
  const theme = useTheme();
  const { pane, hop: hopIdx, onHop, onView, onPredict, onGuessFault, onAsk, busy } = props;
  const canvasRef = useRef<HTMLDivElement>(null);
  const [bannerMin, setBannerMin] = useState(false);
  const [noteHidden, setNoteHidden] = useState(false);
  useEffect(() => setNoteHidden(false), [pane.highlight?.note]);
  useEffect(() => setBannerMin(false), [pane.fault?.id, pane.fault?.status]);
  const [cmd, setCmd] = useState('');
  const topo = pane.topology;
  const trace = pane.trace;
  const view: TopoView = pane.view ?? 'physical';
  const [selected, setSelected] = useState<string | null>(null);
  // Text list of devices and links: for screen readers, and for anyone who'd rather read than look.
  const [asList, setAsList] = useState(() => loadDisplay().reader);
  const [cardTab, setCardTab] = useState('Interfaces');

  const safeHop = Math.min(hopIdx, (trace?.hops.length ?? 1) - 1);
  const hop: Hop | undefined = trace?.hops[safeHop];
  const hopLocked = !!hop?.predict?.length && !(pane.predictions ?? []).some((p) => p.hop === safeHop);

  const baseNodes = useMemo<Node[]>(() => {
    if (!topo) return [];
    const devices: Node[] = topo.nodes.map((n) => ({ id: n.id, type: 'device', position: { x: n.x, y: n.y }, data: { node: n } }));
    return [...areaNodes(topo, view), ...devices];
  }, [topo, view]);

  const [nodes, setNodes, onNodesChange] = useNodesState<Node>(baseNodes);
  useEffect(() => {
    setNodes(baseNodes);
  }, [baseNodes, setNodes]);

  const dimNode = (n: TopoNode) => (view === 'l3' ? !L3_KINDS.has(n.kind) : view === 'ospf' ? !OSPF_KINDS.has(n.kind) : false);

  // Apply highlight / current-hop flags without resetting positions the learner dragged.
  const hlNodes = new Set(pane.highlight?.nodes ?? []);
  const hlLinks = new Set(pane.highlight?.links ?? []);
  const learnedNow = new Set(hopLocked ? [] : updatesAt(trace, safeHop).map((u) => u.device));
  const viewNodes = nodes.map((n) => {
    if (n.type !== 'device') return n;
    const node = topo?.nodes.find((x) => x.id === n.id) ?? (n.data as DeviceData).node;
    return {
      ...n,
      data: {
        node, view, hl: hlNodes.has(n.id), current: hop?.at === n.id, learned: learnedNow.has(n.id), dim: dimNode(node),
        hasShow: !!node.show && Object.keys(node.show).length > 0,
      },
    };
  });

  const edges = useMemo<Edge[]>(() => {
    if (!topo) return [];
    const byId = new Map(topo.nodes.map((n) => [n.id, n]));
    const pairCount = new Map<string, number>();
    const pairSeen = new Map<string, number>();
    const key = (l: TopoLink) => [l.a, l.b].sort().join('|');
    topo.links.forEach((l) => pairCount.set(key(l), (pairCount.get(key(l)) ?? 0) + 1));
    return topo.links.map((l) => {
      const k = key(l);
      const total = pairCount.get(k)!;
      const i = pairSeen.get(k) ?? 0;
      pairSeen.set(k, i + 1);
      const offset = total > 1 ? (i - (total - 1) / 2) * 12 : 0;
      const packet = !hopLocked && hop?.link === l.id ? { key: `${trace?.id}:${safeHop}`, reverse: l.a !== hop.at } : undefined;
      const dim = view === 'ospf' ? !(OSPF_KINDS.has(byId.get(l.a)!.kind) && OSPF_KINDS.has(byId.get(l.b)!.kind)) : false;
      return { id: l.id, source: l.a, target: l.b, type: 'link', data: { link: l, hl: hlLinks.has(l.id), offset, packet, view, dim, secondary: i > 0 } };
    });
  }, [topo, hop, safeHop, hopLocked, trace?.id, pane.highlight, view]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!topo) {
    return (
      <div className="empty">
        <p>No topology yet.</p>
        <p className="muted">Ask the tutor to start a lesson, e.g. "Walk me through PC1 pinging PC3 with empty tables."</p>
      </div>
    );
  }

  const selNode = topo.nodes.find((n) => n.id === selected);
  const tables = selNode && trace && !hopLocked ? tablesAt(trace, selNode.id, safeHop) : [];
  const cardTabs = selNode ? ['Interfaces', ...(tables.length ? ['Tables'] : []), ...Object.keys(selNode.show ?? {})] : [];
  const activeCardTab = cardTabs.includes(cardTab) ? cardTab : 'Interfaces';
  const fault = pane.fault;
  const vlansInUse = view === 'l2' ? [...new Set(topo.links.flatMap((l) => l.vlans ?? []))].sort((a, b) => +a - +b) : [];

  return (
    <div className="topology">
      <div className={`topology-canvas ${hlNodes.size || hlLinks.size ? 'has-hl' : ''}`} ref={canvasRef}>
        <ReactFlow
          nodes={viewNodes}
          edges={edges}
          onNodesChange={onNodesChange}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onNodeClick={(_, n) => n.type === 'device' && setSelected(n.id === selected ? null : n.id)}
          onEdgeClick={(_, e) => fault?.status === 'open' && onGuessFault(`the ${e.id} link`)}
          onPaneClick={() => setSelected(null)}
          fitView
          fitViewOptions={{ padding: 0.12 }}
          minZoom={0.3}
          proOptions={{ hideAttribution: true }}
          nodesConnectable={false}
          forceColorMode={theme}
        >
          <AutoFit target={canvasRef} keys={[topo.id, view, topo.nodes.length]} />
          <Background gap={24} size={1} />
          <Controls showInteractive={false} />
        </ReactFlow>
        <div className="topo-head">
          <span className="topo-title">{topo.title}</span>
          <div className="seg">
            {VIEWS.map((v) => (
              <button key={v.id} className={view === v.id ? 'on' : ''} onClick={() => onView(v.id)}>{v.label}</button>
            ))}
          </div>
          <button className={`btn small ghost topo-list-btn ${asList ? 'on' : ''}`} aria-pressed={asList} onClick={() => setAsList(!asList)} title="Devices and links as a text list">
            {asList ? 'Map' : 'List'}
          </button>
          {vlansInUse.length > 0 && !asList && (
            <div className="legend">
              {vlansInUse.map((v) => <span key={v}><i style={{ background: vlanColor(v) }} />VLAN {v}</span>)}
            </div>
          )}
        </div>
        {asList && <TopoList topo={topo} onDevice={(id) => setSelected(id)} />}
        {fault && (
          <div className={`fault-banner ${fault.status} ${bannerMin ? 'min' : ''}`} onClick={() => setBannerMin(!bannerMin)} title={bannerMin ? 'Show' : 'Minimise'}>
            <span className="fault-tag">{fault.status === 'open' ? 'Find the fault' : fault.status === 'solved' ? 'Fault found' : 'Fault revealed'}</span>
            {!bannerMin && <span>{fault.symptom}</span>}
            {!bannerMin &&
              (fault.status === 'open' ? (
                <span className="muted small">
                  The map shows the documented design; the devices may not match it. Trust show output. Click a device for output and "Report", or click a link, to name your suspect.
                </span>
              ) : (
                fault.answer && <span className="fault-answer">{fault.answer.explanation}</span>
              ))}
            <span className="banner-toggle">{bannerMin ? '▴' : '▾'}</span>
          </div>
        )}
        {!fault && pane.highlight?.note && !noteHidden && (
          <div className="topo-note" onClick={() => setNoteHidden(true)} title="Click to hide">
            {pane.highlight.note}
          </div>
        )}
        {selNode && (
          <div className="device-card">
            <div className="device-card-head">
              <DeviceIcon kind={selNode.kind} size={22} />
              <strong>{selNode.label ?? selNode.id}</strong>
              {fault?.status === 'open' && <button className="btn small" onClick={() => onGuessFault(selNode.id)}>Report</button>}
              <button className="icon-btn" onClick={() => setSelected(null)} aria-label="Close">×</button>
            </div>
            {selNode.note && <div className="muted small">{selNode.note}</div>}
            {cardTabs.length > 1 && (
              <div className="card-tabs">
                {cardTabs.map((t) => (
                  <button key={t} className={`chip ${t === activeCardTab ? 'on' : ''}`} onClick={() => setCardTab(t)}>{t}</button>
                ))}
              </div>
            )}
            <div className="device-card-body">
              {activeCardTab === 'Interfaces' && (selNode.interfaces?.length ? (
                <table className="kv">
                  <thead><tr><th>Interface</th><th>Address</th><th>MAC</th><th>VLAN</th></tr></thead>
                  <tbody>
                    {selNode.interfaces.map((i) => (
                      <tr key={i.name}>
                        <td>{i.name}</td>
                        <td>{i.ip ?? ''}{i.ipv6 && <div className="muted">{i.ipv6}</div>}{i.note && <div className="muted small">{i.note}</div>}</td>
                        <td className="mono">{i.mac ?? ''}</td>
                        <td>{i.vlan ?? ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : <p className="muted small">No interface details.</p>)}
              {activeCardTab === 'Tables' && (
                <div>
                  <p className="muted small">As of hop {safeHop + 1}. New entries are highlighted.</p>
                  {tables.map((t) => (
                    <div key={t.table} className="dtable">
                      <div className="dtable-name">{t.table}</div>
                      {t.rows.length === 0 ? <div className="muted small">(empty)</div> : t.rows.map((r, k) => (
                        <div key={k} className={`dtable-row mono ${r.fresh ? 'fresh' : ''} ${r.hit ? 'hit' : ''}`}>{r.entry}</div>
                      ))}
                    </div>
                  ))}
                </div>
              )}
              {selNode.show?.[activeCardTab] && (
                <pre className="cli"><span className="cli-prompt">{selNode.id}# {activeCardTab}</span>{'\n'}{selNode.show[activeCardTab]}</pre>
              )}
            </div>
            {tutor && (
            <form
              className="cli-ask"
              onSubmit={(e) => {
                e.preventDefault();
                if (!cmd.trim() || busy) return;
                onAsk(`On ${selNode.id}, run: ${cmd.trim()}`);
                setCmd('');
              }}
            >
              <span className="cli-prompt mono">{selNode.id}#</span>
              <input className="mono" value={cmd} onChange={(e) => setCmd(e.target.value)} placeholder="show ip route (the tutor runs it)" />
            </form>
            )}
          </div>
        )}
      </div>
      {trace && (
        <HopInspector trace={trace} index={safeHop} onIndex={onHop} predictions={pane.predictions ?? []} onPredict={onPredict} busy={busy} />
      )}
    </div>
  );
}

/** Read-only map for the Practice tab: the topology that goes with the current item. */
/** The map as text: every device with its interfaces, then every link. */
function TopoList({ topo, onDevice }: { topo: import('../types').Topology; onDevice: (id: string) => void }) {
  const KIND: Record<string, string> = { router: 'Router', switch: 'Switch', l3switch: 'Layer 3 switch', pc: 'PC', server: 'Server', cloud: 'Cloud', firewall: 'Firewall', ap: 'Access point', phone: 'IP phone' };
  const name = (id: string) => topo.nodes.find((n) => n.id === id)?.label ?? id;
  return (
    <div className="topo-list" role="region" aria-label={`${topo.title}: devices and links`}>
      <h3>Devices ({topo.nodes.length})</h3>
      <table>
        <thead>
          <tr><th scope="col">Device</th><th scope="col">Interfaces</th><th scope="col">Notes</th></tr>
        </thead>
        <tbody>
          {topo.nodes.map((n) => (
            <tr key={n.id}>
              <th scope="row">
                <button className="link-btn" onClick={() => onDevice(n.id)} title="Show its details and command output">{n.label ?? n.id}</button>
                <div className="muted small">{KIND[n.kind] ?? n.kind}</div>
              </th>
              <td>
                {(n.interfaces ?? []).length === 0 ? '–' : (
                  <ul>
                    {(n.interfaces ?? []).map((i) => (
                      <li key={i.name}>
                        <span className="mono">{i.name}</span>
                        {[i.ip, i.ipv6, i.vlan && (i.vlan.startsWith('trunk') ? i.vlan : `VLAN ${i.vlan}`), i.note].filter(Boolean).map((t) => ` · ${t}`).join('')}
                      </li>
                    ))}
                  </ul>
                )}
              </td>
              <td>{[...(n.badges ?? []), n.note].filter(Boolean).join('; ') || '–'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>Links ({topo.links.length})</h3>
      <table>
        <thead>
          <tr><th scope="col">From</th><th scope="col">To</th><th scope="col">What it carries</th></tr>
        </thead>
        <tbody>
          {topo.links.map((l) => (
            <tr key={l.id}>
              <td>{name(l.a)} <span className="mono">{l.aIf ?? ''}</span>{l.aState ? ` (${l.aState})` : ''}</td>
              <td>{name(l.b)} <span className="mono">{l.bIf ?? ''}</span>{l.bState ? ` (${l.bState})` : ''}</td>
              <td>{[l.kind, l.label, l.subnet && l.subnet !== l.label ? l.subnet : '', l.vlans?.length && !l.label?.includes(l.vlans.join(',')) ? `VLANs ${l.vlans.join(', ')}` : ''].filter(Boolean).join(' · ') || '–'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {topo.notes && <p className="muted small">{topo.notes}</p>}
    </div>
  );
}

export function MiniMap({ topo, onOpen }: { topo: import('../types').Topology; onOpen?: () => void }) {
  const theme = useTheme();
  const ref = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<TopoView>(topo.view ?? 'physical');
  const hasL2 = topo.links.some((l) => l.vlans?.length);
  const hasOspf = (topo.areas ?? []).some((a) => a.view === 'ospf');
  const views = VIEWS.filter((v) => (v.id !== 'l2' || hasL2) && (v.id !== 'ospf' || hasOspf));
  const nodes = useMemo<Node[]>(
    () => [
      ...areaNodes(topo, view),
      ...topo.nodes.map((n) => ({
        id: n.id,
        type: 'device',
        position: { x: n.x, y: n.y },
        draggable: false,
        data: { node: n, view, hl: false, current: false, learned: false, dim: view === 'l3' ? !L3_KINDS.has(n.kind) : view === 'ospf' ? !OSPF_KINDS.has(n.kind) : false, hasShow: false },
      })),
    ],
    [topo, view],
  );
  const edges = useMemo<Edge[]>(() => {
    const count = new Map<string, number>();
    const seen = new Map<string, number>();
    const key = (l: TopoLink) => [l.a, l.b].sort().join('|');
    topo.links.forEach((l) => count.set(key(l), (count.get(key(l)) ?? 0) + 1));
    const kind = new Map(topo.nodes.map((n) => [n.id, n.kind]));
    return topo.links.map((l) => {
      const k = key(l);
      const i = seen.get(k) ?? 0;
      seen.set(k, i + 1);
      const total = count.get(k)!;
      const dim = view === 'ospf' ? !(OSPF_KINDS.has(kind.get(l.a)!) && OSPF_KINDS.has(kind.get(l.b)!)) : false;
      return { id: l.id, source: l.a, target: l.b, type: 'link', data: { link: l, hl: false, offset: total > 1 ? (i - (total - 1) / 2) * 12 : 0, view, dim, secondary: i > 0 } };
    });
  }, [topo, view]);
  return (
    <div className="minimap-wrap">
      <div className="minimap-head">
        <span className="topo-title">{topo.title}</span>
        <div className="seg">
          {views.map((v) => (
            <button key={v.id} className={view === v.id ? 'on' : ''} onClick={() => setView(v.id)}>{v.label}</button>
          ))}
        </div>
        {onOpen && (
          <button className="link-btn" onClick={onOpen} title="Open this map in the Topology tab (device details, packet walks)">
            Open in Topology ↗
          </button>
        )}
      </div>
    <div className="minimap" ref={ref}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        fitView
        fitViewOptions={{ padding: 0.1 }}
        minZoom={0.2}
        maxZoom={1.3}
        proOptions={{ hideAttribution: true }}
        nodesConnectable={false}
        nodesDraggable={false}
        elementsSelectable={false}
        panOnScroll={false}
        zoomOnScroll={false}
        preventScrolling={false}
        forceColorMode={theme}
      >
        <AutoFit target={ref} keys={[topo.id, view]} />
      </ReactFlow>
      </div>
    </div>
  );
}
