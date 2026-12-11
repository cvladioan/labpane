// Shapes shared by the server and the web client (the client keeps a copy in web/src/types.ts).

export type DeviceKind = 'router' | 'switch' | 'l3switch' | 'pc' | 'server' | 'cloud' | 'firewall' | 'ap' | 'phone';

export interface TopoInterface {
  name: string; // e.g. "G0/0.10", "Fa0/1", "eth0"
  ip?: string; // "192.168.10.1/24"
  mac?: string;
  vlan?: string; // "10" (access) or "trunk 10,20,99"
  note?: string;
}

export interface TopoNode {
  id: string; // "R1"
  kind: DeviceKind;
  label?: string;
  x: number;
  y: number;
  interfaces?: TopoInterface[];
  note?: string;
}

export interface TopoLink {
  id: string; // "SW1-SW2"
  a: string; // node id
  aIf?: string;
  b: string;
  bIf?: string;
  label?: string; // "trunk 10,20,99" or "10.0.12.0/30"
  style?: 'solid' | 'dashed';
}

export interface TopoArea {
  id: string;
  label: string;
  nodes: string[]; // node ids the area surrounds
  color?: string;
}

export interface Topology {
  id: string;
  title: string;
  nodes: TopoNode[];
  links: TopoLink[];
  areas?: TopoArea[];
  notes?: string;
}

export interface HeaderFields {
  l2?: { srcMac?: string; dstMac?: string; vlan?: string; etherType?: string };
  l3?: { srcIp?: string; dstIp?: string; ttl?: number; proto?: string; dscp?: string };
  l4?: { srcPort?: string | number; dstPort?: string | number; flags?: string };
  payload?: string;
}

export interface Hop {
  at: string; // node id where this step happens
  link?: string; // link id the frame travels over to reach the NEXT hop (or arrived on)
  ingress?: string; // interface name on `at`
  egress?: string;
  action: string; // short: "SW1 floods the ARP request out all VLAN 10 ports"
  decidedBy?: { table: string; entry: string }; // { table: "MAC table", entry: "0000.0c00.1100 -> Gi0/2" }
  headers: HeaderFields;
  changed?: string[]; // field paths changed at this hop, e.g. ["l2.srcMac","l3.ttl"]
  note?: string;
}

export interface PacketTrace {
  id: string;
  title: string;
  hops: Hop[];
}

export interface Diagram {
  id: string;
  title: string;
  mermaid: string;
}

export interface Question {
  id: string;
  prompt: string;
  kind: 'mcq' | 'free' | 'cli';
  options?: string[];
  hint?: string;
}

export interface PlanStep {
  title: string;
  status: 'todo' | 'doing' | 'done';
}

export interface LessonPlan {
  goal: string;
  steps: PlanStep[];
}

export interface PaneState {
  activeTab: 'topology' | 'diagrams' | 'progress';
  topology?: Topology;
  highlight?: { nodes: string[]; links: string[]; note?: string };
  trace?: PacketTrace;
  diagrams: Diagram[];
  activeDiagram?: string;
  question?: Question;
  plan?: LessonPlan;
}

export const emptyPane = (): PaneState => ({ activeTab: 'topology', diagrams: [] });

// Events streamed to the browser over the websocket.
export type ServerEvent =
  | { type: 'text_delta'; text: string }
  | { type: 'assistant_done'; text: string }
  | { type: 'tool'; name: string; summary: string }
  | { type: 'pane'; pane: PaneState }
  | { type: 'turn_start' }
  | { type: 'turn_end'; error?: string }
  | { type: 'concepts'; concepts: Concept[] };

export interface Concept {
  id: string;
  track: string;
  name: string;
  status: 'unknown' | 'shaky' | 'solid';
  evidence?: string;
  prereqs: string[];
  updatedAt: string;
}

export interface ChatMessage {
  id: number;
  role: 'user' | 'assistant' | 'tool';
  text: string;
  createdAt: string;
}
