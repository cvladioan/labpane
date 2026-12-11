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
import type { PaneState, TopoNode, TopoLink, Hop } from '../types';
import { DeviceIcon } from './DeviceIcon';
import { HopInspector } from './HopInspector';

const NODE_W = 120;
const ICON = 44;

type DeviceData = { node: TopoNode; hl: boolean; current: boolean };
type AreaData = { label: string; color: string; w: number; h: number };
type LinkData = { link: TopoLink; hl: boolean; offset: number; packet?: { key: string; reverse: boolean } };

function DeviceNode({ data }: NodeProps<Node<DeviceData>>) {
  const { node, hl, current } = data;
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
  return (
    <>
      <path id={id} d={path} className={`link ${d.hl ? 'hl' : ''} ${d.packet ? 'active' : ''}`} strokeDasharray={d.link.style === 'dashed' ? '6 5' : undefined} />
      {d.packet && (
        <g key={d.packet.key}>
          <circle r="7" className="packet">
            <animateMotion dur="1.1s" fill="freeze" path={path} keyPoints={d.packet.reverse ? '1;0' : '0;1'} keyTimes="0;1" calcMode="linear" />
          </circle>
        </g>
      )}
      <EdgeLabelRenderer>
        {d.link.label && (
          <div className="link-label" style={{ transform: `translate(-50%,-50%) translate(${mid.x}px,${mid.y}px)` }}>
            {d.link.label}
          </div>
        )}
        {d.link.aIf && (
          <div className="if-label" style={{ transform: `translate(-50%,-50%) translate(${aPos.x}px,${aPos.y}px)` }}>
            {d.link.aIf}
          </div>
        )}
        {d.link.bIf && (
          <div className="if-label" style={{ transform: `translate(-50%,-50%) translate(${bPos.x}px,${bPos.y}px)` }}>
            {d.link.bIf}
          </div>
        )}
      </EdgeLabelRenderer>
    </>
  );
}

const nodeTypes = { device: DeviceNode, area: AreaNode };
const edgeTypes = { link: LinkEdge };

export function TopologyView({ pane }: { pane: PaneState }) {
  const topo = pane.topology;
  const trace = pane.trace;
  const [hopIdx, setHopIdx] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);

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
    const devices: Node[] = topo.nodes.map((n) => ({ id: n.id, type: 'device', position: { x: n.x, y: n.y }, data: { node: n, hl: false, current: false } }));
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
    n.type === 'device' ? { ...n, data: { ...(n.data as DeviceData), hl: hlNodes.has(n.id), current: hop?.at === n.id } } : n,
  );

  const edges = useMemo<Edge[]>(() => {
    if (!topo) return [];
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
      return { id: l.id, source: l.a, target: l.b, type: 'link', data: { link: l, hl: hlLinks.has(l.id), offset, packet } };
    });
  }, [topo, hop, hopIdx, trace?.id, pane.highlight]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!topo) {
    return (
      <div className="empty">
        <p>No topology yet.</p>
        <p className="muted">Ask the tutor to start a lesson, e.g. "Walk me through PC1 pinging PC3 with empty tables."</p>
      </div>
    );
  }

  const selNode = topo.nodes.find((n) => n.id === selected);

  return (
    <div className="topology">
      <div className="topology-canvas">
        <ReactFlow
          nodes={viewNodes}
          edges={edges}
          onNodesChange={onNodesChange}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onNodeClick={(_, n) => n.type === 'device' && setSelected(n.id === selected ? null : n.id)}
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
        {pane.highlight?.note && <div className="topo-note">{pane.highlight.note}</div>}
        {selNode && (
          <div className="device-card">
            <div className="device-card-head">
              <DeviceIcon kind={selNode.kind} size={22} />
              <strong>{selNode.label ?? selNode.id}</strong>
              <button className="icon-btn" onClick={() => setSelected(null)} aria-label="Close">×</button>
            </div>
            {selNode.note && <div className="muted small">{selNode.note}</div>}
            {selNode.interfaces?.length ? (
              <table className="kv">
                <thead><tr><th>Interface</th><th>IP</th><th>MAC</th><th>VLAN</th></tr></thead>
                <tbody>
                  {selNode.interfaces.map((i) => (
                    <tr key={i.name}><td>{i.name}</td><td>{i.ip ?? ''}</td><td className="mono">{i.mac ?? ''}</td><td>{i.vlan ?? ''}</td></tr>
                  ))}
                </tbody>
              </table>
            ) : null}
          </div>
        )}
      </div>
      {trace && <HopInspector trace={trace} index={hopIdx} onIndex={setHopIdx} />}
    </div>
  );
}
