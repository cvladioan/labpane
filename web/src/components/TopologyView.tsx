import { useEffect, useMemo, useState } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  Handle,
  Position,
  EdgeLabelRenderer,
  useNodesState,
  type Node,
  type Edge,
  type NodeProps,
  type EdgeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import type { PaneState, TopoNode, TopoLink, Hop, TopoView, Badge, TopoInterface } from '../types';
import { DeviceIcon } from './DeviceIcon';
import { HopInspector } from './HopInspector';

const NODE_W = 120;
const ICON = 44;

type DeviceData = { node: TopoNode; hl: boolean; current: boolean; badges: Badge[] };
type AreaData = { label: string; color: string; w: number; h: number };
type LinkData = {
  link: TopoLink;
  hl: boolean;
  offset: number;
  packet?: { key: string; reverse: boolean };
  view: TopoView;
  label?: string;
  aLabel?: string;
  bLabel?: string;
  stroke?: string;
  trunk: boolean;
};

const VIEWS: { id: TopoView; label: string; title: string }[] = [
  { id: 'physical', label: 'Physical', title: 'Devices and cabling' },
  { id: 'l2', label: 'L2', title: 'VLANs, trunks, STP' },
  { id: 'l3', label: 'L3', title: 'IP addressing, routing' },
];
const VLAN_COLORS: Record<string, string> = { '10': '#38bdf8', '20': '#34d399', '30': '#f59e0b', '99': '#a78bfa' };
const vlanColor = (v: string) => VLAN_COLORS[v] ?? `hsl(${(Number(v) * 47) % 360} 70% 62%)`;
const forView = (badges: Badge[] | undefined, view: TopoView) => (view === 'physical' ? [] : (badges ?? []).filter((b) => b.layer === view));

/** What an interface label says in each view. */
function ifLabel(name: string | undefined, i: TopoInterface | undefined, view: TopoView) {
  if (!name) return undefined;
  if (view === 'l3') return i?.ip ? `${name} ${i.ip.replace(/\/\d+$/, '')}${i.ipv6 ? `\n${i.ipv6.split(',')[0]}` : ''}` : i?.ipv6 ? `${name} ${i.ipv6.split(',')[0]}` : name;
  if (view === 'l2') return i?.vlan ? `${name} ${i.vlan.startsWith('trunk') ? 'trunk' : `v${i.vlan}`}` : name;
  return name;
}

function DeviceNode({ data }: NodeProps<Node<DeviceData>>) {
  const { node, hl, current, badges } = data;
  const ip = node.interfaces?.find((i) => i.ip)?.ip;
  return (
    <div className={`device ${hl ? 'hl' : ''} ${current ? 'current' : ''}`} style={{ width: NODE_W }}>
      <div className="device-icon">
        <DeviceIcon kind={node.kind} size={ICON} />
        <Handle type="source" position={Position.Top} className="center-handle" />
        <Handle type="target" position={Position.Top} className="center-handle" />
      </div>
      <div className="device-name">{node.label ?? node.id}</div>
      {ip && node.kind !== 'router' && node.kind !== 'switch' && <div className="device-sub">{ip}</div>}
      {badges.map((b) => (
        <div key={b.text} className={`state-badge ${b.layer}`}>{b.text}</div>
      ))}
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

function LinkEdge({ id, sourceX, sourceY, targetX, targetY, data }: EdgeProps<Edge<LinkData>>) {
  const d = data!;
  // Offset parallel links sideways so both stay visible.
  const dx = targetX - sourceX;
  const dy = targetY - sourceY;
  const len = Math.hypot(dx, dy) || 1;
  const ox = (-dy / len) * d.offset;
  const oy = (dx / len) * d.offset;
  const sx = sourceX + ox, sy = sourceY + oy, tx = targetX + ox, ty = targetY + oy;
  const path = `M ${sx},${sy} L ${tx},${ty}`;
  const at = (f: number) => ({ x: sx + (tx - sx) * f, y: sy + (ty - sy) * f });
  const mid = at(0.5);
  const aPos = at(0.2);
  const bPos = at(0.8);
  const blocked = d.view === 'l2' ? d.link.blocked ?? [] : [];
  const badges = forView(d.link.badges, d.view);
  return (
    <>
      <path
        id={id}
        d={path}
        className={`link ${d.hl ? 'hl' : ''} ${d.packet ? 'active' : ''} ${d.trunk ? 'trunk' : ''}`}
        style={d.stroke && !d.hl && !d.packet ? { stroke: d.stroke } : undefined}
        strokeDasharray={d.link.style === 'dashed' ? '6 5' : undefined}
      />
      {d.packet && (
        <g key={d.packet.key}>
          <circle r="7" className="packet">
            <animateMotion dur="1.1s" fill="freeze" path={path} keyPoints={d.packet.reverse ? '1;0' : '0;1'} keyTimes="0;1" calcMode="linear" />
          </circle>
        </g>
      )}
      <EdgeLabelRenderer>
        {(d.label || badges.length > 0) && (
          <div className="link-label" style={{ transform: `translate(-50%,-50%) translate(${mid.x}px,${mid.y}px)` }}>
            {d.label}
            {badges.map((b) => (
              <div key={b.text} className={`state-badge ${b.layer}`}>{b.text}</div>
            ))}
          </div>
        )}
        {d.aLabel && (
          <div className="if-label" style={{ transform: `translate(-50%,-50%) translate(${aPos.x}px,${aPos.y}px)` }}>
            {d.aLabel}
          </div>
        )}
        {d.bLabel && (
          <div className="if-label" style={{ transform: `translate(-50%,-50%) translate(${bPos.x}px,${bPos.y}px)` }}>
            {d.bLabel}
          </div>
        )}
        {blocked.map((b) => {
          const p = at(b.end === 'a' ? 0.1 : 0.9);
          return (
            <div key={b.end} className="stp-block" style={{ transform: `translate(-50%,-50%) translate(${p.x}px,${p.y}px)` }} title={b.note ?? 'STP blocking'}>
              <span className="x">✕</span>
              {b.note && <span className="stp-note">{b.note}</span>}
            </div>
          );
        })}
      </EdgeLabelRenderer>
    </>
  );
}

const nodeTypes = { device: DeviceNode, area: AreaNode };
const edgeTypes = { link: LinkEdge };

export function TopologyView({ pane, onView, onPick }: { pane: PaneState; onView: (v: TopoView) => void; onPick: (text: string) => void }) {
  const topo = pane.topology;
  const trace = pane.trace;
  const view: TopoView = pane.view ?? 'physical';
  const [hopIdx, setHopIdx] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [cmd, setCmd] = useState<string | null>(null);
  const [ask, setAsk] = useState('');
  const [scOpen, setScOpen] = useState(true);

  useEffect(() => {
    setHopIdx(0);
  }, [trace?.id]);
  const hop: Hop | undefined = trace?.hops[Math.min(hopIdx, (trace?.hops.length ?? 1) - 1)];

  const baseNodes = useMemo<Node[]>(() => {
    if (!topo) return [];
    const areas: Node[] = (topo.areas ?? []).map((a) => {
      const ns = topo.nodes.filter((n) => a.nodes.includes(n.id));
      const pad = 22;
      const x0 = Math.min(...ns.map((n) => n.x)) - pad;
      const y0 = Math.min(...ns.map((n) => n.y)) - pad - 10;
      const x1 = Math.max(...ns.map((n) => n.x + NODE_W)) + pad;
      const y1 = Math.max(...ns.map((n) => n.y + 90)) + pad;
      return {
        id: `area:${a.id}`, type: 'area', position: { x: x0, y: y0 }, draggable: false, selectable: false, zIndex: -1,
        data: { label: a.label, color: a.color ?? '#64748b', w: x1 - x0, h: y1 - y0 },
      };
    });
    const devices: Node[] = topo.nodes.map((n) => ({ id: n.id, type: 'device', position: { x: n.x, y: n.y }, data: { node: n, hl: false, current: false, badges: [] } }));
    return [...areas, ...devices];
  }, [topo]);

  const [nodes, setNodes, onNodesChange] = useNodesState<Node>(baseNodes);
  useEffect(() => {
    setNodes(baseNodes);
  }, [baseNodes, setNodes]);

  // Apply highlight / current-hop flags without resetting positions the learner dragged.
  const hlNodes = new Set(pane.highlight?.nodes ?? []);
  const hlLinks = new Set(pane.highlight?.links ?? []);
  const viewNodes = nodes.map((n) =>
    n.type === 'device'
      ? { ...n, data: { ...(n.data as DeviceData), hl: hlNodes.has(n.id), current: hop?.at === n.id, badges: forView((n.data as DeviceData).node.badges, view) } }
      : n,
  );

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
      const offset = total > 1 ? (i - (total - 1) / 2) * 16 : 0;
      const packet = hop?.link === l.id ? { key: `${trace?.id}:${hopIdx}`, reverse: l.a !== hop.at } : undefined;
      const ia = byId.get(l.a)?.interfaces?.find((x) => x.name === l.aIf);
      const ib = byId.get(l.b)?.interfaces?.find((x) => x.name === l.bIf);
      const vlans = [ia?.vlan, ib?.vlan, l.label].filter(Boolean) as string[];
      const trunk = vlans.some((v) => /trunk|po\d/i.test(v));
      const access = vlans.map((v) => v.match(/^(?:VLAN |access VLAN )?(\d+)$/i)?.[1]).find(Boolean);
      const label =
        view === 'physical' ? l.label
        : view === 'l2' ? (l.label && /vlan|trunk|po\d|wi-fi/i.test(l.label) ? l.label : undefined)
        : l.label && /\/\d+|internet/i.test(l.label) ? l.label : undefined;
      const stroke = view === 'l2' ? (trunk ? '#c084fc' : access ? vlanColor(access) : undefined) : undefined;
      const data: LinkData = {
        link: l, hl: hlLinks.has(l.id), offset, packet, view, label, trunk: view === 'l2' && trunk, stroke,
        aLabel: ifLabel(l.aIf, ia, view), bLabel: ifLabel(l.bIf, ib, view),
      };
      return { id: l.id, source: l.a, target: l.b, type: 'link', data };
    });
  }, [topo, hop, hopIdx, trace?.id, pane.highlight, view]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!topo) {
    return (
      <div className="empty">
        <p>No topology yet.</p>
        <p className="muted">Ask the tutor to start a lesson, e.g. "Walk me through PC1 pinging PC3 with empty tables."</p>
      </div>
    );
  }

  const selNode = topo.nodes.find((n) => n.id === selected);
  const outputs = selNode?.show ?? [];
  const shownCmd = outputs.find((o) => o.command === cmd) ?? outputs[0];
  const sc = pane.scenario;
  const runAsk = () => {
    const c = ask.trim();
    if (!c || !selNode) return;
    onPick(`On ${selNode.id}, run: ${c}`);
    setAsk('');
  };

  return (
    <div className="topology">
      <div className="topology-canvas">
        <ReactFlow
          nodes={viewNodes}
          edges={edges}
          onNodesChange={onNodesChange}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onNodeClick={(_, n) => {
            if (n.type !== 'device') return;
            setSelected(n.id === selected ? null : n.id);
            setCmd(null);
          }}
          onPaneClick={() => setSelected(null)}
          fitView
          fitViewOptions={{ padding: 0.12 }}
          minZoom={0.3}
          proOptions={{ hideAttribution: true }}
          nodesConnectable={false}
          forceColorMode="dark"
        >
          <Background gap={24} size={1} />
          <Controls showInteractive={false} />
        </ReactFlow>
        <div className="topo-title">{topo.title}</div>
        <div className="view-toggle" role="group" aria-label="Topology view">
          {VIEWS.map((v) => (
            <button key={v.id} className={view === v.id ? 'on' : ''} title={v.title} aria-pressed={view === v.id} onClick={() => onView(v.id)}>
              {v.label}
            </button>
          ))}
        </div>
        {pane.highlight?.note && <div className="topo-note">{pane.highlight.note}</div>}
        {sc && (
          <div className={`scenario ${sc.status}`}>
            <div className="scenario-head" onClick={() => setScOpen(!scOpen)}>
              <span className="scenario-tag">{sc.status === 'open' ? 'Break-fix ticket' : sc.status === 'solved' ? 'Solved' : 'Answer revealed'}</span>
              <strong>{sc.title}</strong>
              <span className="question-toggle">{scOpen ? '▾' : '▴'}</span>
            </div>
            {scOpen && (
              <div className="scenario-body">
                <p>{sc.symptom}</p>
                {sc.status === 'open' ? (
                  <p className="muted small">Click devices to read their output, ask the tutor for more show commands or a trace, and name the faulty device and setting.</p>
                ) : (
                  <>
                    <p><b>Fault:</b> {sc.fault}</p>
                    {sc.fix && <pre className="mono">{sc.fix}</pre>}
                  </>
                )}
              </div>
            )}
          </div>
        )}
        {selNode && (
          <div className="device-card">
            <div className="device-card-head">
              <DeviceIcon kind={selNode.kind} size={22} />
              <strong>{selNode.label ?? selNode.id}</strong>
              <button className="icon-btn" onClick={() => setSelected(null)} aria-label="Close">×</button>
            </div>
            {selNode.note && <div className="muted small">{selNode.note}</div>}
            {(selNode.badges?.length ?? 0) > 0 && (
              <div className="badge-row">
                {selNode.badges!.map((b) => <span key={b.text} className={`state-badge ${b.layer}`}>{b.text}</span>)}
              </div>
            )}
            {selNode.interfaces?.length ? (
              <table className="kv">
                <thead><tr><th>Interface</th><th>IP</th><th>MAC</th><th>VLAN</th></tr></thead>
                <tbody>
                  {selNode.interfaces.map((i) => (
                    <tr key={i.name}>
                      <td>{i.name}</td>
                      <td>{i.ip ?? ''}{i.ipv6 && <div className="mono small">{i.ipv6}</div>}</td>
                      <td className="mono">{i.mac ?? ''}</td>
                      <td>{i.vlan ?? ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
            {outputs.length > 0 && (
              <div className="cli">
                <div className="cli-cmds">
                  {outputs.map((o) => (
                    <button key={o.command} className={`chip ${o === shownCmd ? 'on' : ''}`} onClick={() => setCmd(o.command)}>{o.command}</button>
                  ))}
                </div>
                <pre className="cli-out mono">{`${selNode.id}# ${shownCmd!.command}\n${shownCmd!.output}`}</pre>
              </div>
            )}
            <form className="cli-ask" onSubmit={(e) => (e.preventDefault(), runAsk())}>
              <span className="mono muted">{selNode.id}#</span>
              <input value={ask} onChange={(e) => setAsk(e.target.value)} placeholder="show ip route (asks the tutor)" aria-label={`Command to run on ${selNode.id}`} />
            </form>
          </div>
        )}
      </div>
      {trace && <HopInspector trace={trace} index={hopIdx} onIndex={setHopIdx} />}
    </div>
  );
}
