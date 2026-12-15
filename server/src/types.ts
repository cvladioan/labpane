// Shapes shared by the server and the web client (the client keeps a copy in web/src/types.ts).

export type DeviceKind = 'router' | 'switch' | 'l3switch' | 'pc' | 'server' | 'cloud' | 'firewall' | 'ap' | 'phone';

export interface TopoInterface {
  name: string; // e.g. "G0/0.10", "Fa0/1", "eth0"
  ip?: string; // "192.168.10.1/24"
  ipv6?: string; // "2001:db8:10::1/64"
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
  badges?: string[]; // e.g. "STP root VLAN 10", "OSPF DR", "HSRP active"
  show?: Record<string, string>; // simulated CLI output keyed by command, e.g. "show ip route"
}

export type PortState = 'forwarding' | 'blocking' | 'down' | 'root' | 'designated' | 'alternate' | 'err-disabled';

export interface TopoLink {
  id: string; // "SW1-SW2"
  a: string; // node id
  aIf?: string;
  b: string;
  bIf?: string;
  label?: string; // "trunk 10,20,99" or "10.0.12.0/30"
  style?: 'solid' | 'dashed';
  kind?: 'access' | 'trunk' | 'routed' | 'wan' | 'wireless';
  vlans?: string[]; // VLANs carried (access: one)
  subnet?: string; // L3 subnet on this link, for the L3 view
  aState?: PortState;
  bState?: PortState;
}

export interface TopoArea {
  id: string;
  label: string;
  nodes: string[]; // node ids the area surrounds
  color?: string;
  view?: 'all' | 'l2' | 'l3' | 'ospf'; // which view shows it (default all)
}

export interface Topology {
  id: string;
  title: string;
  nodes: TopoNode[];
  links: TopoLink[];
  areas?: TopoArea[];
  notes?: string;
  view?: TopoView; // the view this map is best read in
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
  tableUpdates?: TableUpdate[]; // what the devices learn/use at this hop
  predict?: string[]; // header field paths the learner must fill in before this hop is revealed
  end?: 'delivered' | 'dropped' | 'ignored'; // packet walks: the packet's journey stops at this step
}

export interface TableUpdate {
  device: string;
  table: string; // "MAC table", "ARP cache", "Routing table", "NAT table"
  entry: string;
  op: 'add' | 'remove' | 'hit';
}

export interface DeviceTable {
  device: string;
  table: string;
  rows: string[];
}

export interface PacketTrace {
  id: string;
  title: string;
  hops: Hop[];
  initialTables?: DeviceTable[];
  source?: 'sim'; // a packet walk recorded by the lab simulator (exact, no tutor needed)
  lab?: string;
  summary?: string; // what happened, in one or two sentences
  ok?: boolean;
}

/** The learner's predictions for a trace, kept so a reload shows them. */
export interface PredictionResult {
  hop: number;
  fields: { path: string; guess: string; actual: string; ok: boolean }[];
}

export interface Diagram {
  id: string;
  title: string;
  mermaid: string;
  messageHops?: number[]; // sequence diagrams: for each message arrow in order, the 1-based trace hop it matches (0 = none)
}

export interface Question {
  id: string;
  prompt: string;
  kind: 'mcq' | 'free' | 'cli';
  options?: string[];
  hints?: string[]; // opened one at a time; the tutor is told how many were used
  hint?: string; // v1 panes
  tests?: string[]; // concept ids this question checks
  hintsOpened?: number; // most hints the learner opened before answering
  graded?: string[]; // concepts already graded for this question (first attempt counts)
}

export interface PlanStep {
  title: string;
  status: 'todo' | 'doing' | 'done';
}

export interface LessonPlan {
  goal: string;
  steps: PlanStep[];
}

export type TopoView = 'physical' | 'l2' | 'l3' | 'ospf';

export interface Fault {
  id: string;
  symptom: string;
  status: 'open' | 'solved' | 'revealed';
  answer?: { nodes: string[]; links: string[]; explanation: string }; // server-only until solved/revealed
  guesses: string[];
}

export interface LabPane {
  id: string; // lab template id, e.g. "ccna-routing"
  title?: string;
  node?: string; // node whose terminal is in front
  task?: string; // what the learner should configure, shown above the terminal
  deployedAt?: number; // set on each (re)deploy so open browsers refresh and reconnect
}

// Course practice (chapters > modules > items). Items reach the browser without answers.
export interface PracticeItemView {
  id: string;
  type: 'mcq' | 'short' | 'free' | 'lab' | 'multi' | 'match' | 'order';
  lefts?: string[]; // match: left column
  prompt: string;
  options?: string[];
  kind?: string;
  hints?: string[];
  lab?: string;
  checks?: { node: string; label: string }[];
  start?: string; // lab: device whose console opens first
  task?: string; // lab on the real cluster: set up by the helper before the learner starts
  level?: number;
  byTutor?: boolean;
  shape?: string; // predict, explain, diagnose ... (question redesign)
  step?: number; // multi-step item: this step
  of?: number; // multi-step item: number of steps
  askSure?: boolean; // ask "how sure are you?" before answering
}
export interface PracticeResult {
  itemId: string;
  correct: boolean | null; // null: waiting for the tutor (free answers)
  answer?: string;
  expected?: string;
  explain?: string;
  feedback?: string; // tutor's words on a free answer
  checks?: { label: string; ok: boolean; output?: string; found?: string }[];
  tips?: string[]; // lab: review tips after a pass
  note?: string; // the misconception behind the option the learner picked (wrong answers)
  notes?: { option: string; note: string }[]; // every wrong option's note, shown after answering
  read?: string; // lesson section to read again
  sure?: boolean; // the learner said they were sure (false: guessing)
}
export interface ModuleProgress {
  module: string;
  attempts: number;
  correct: number;
  done: number;
  target: number;
  recent: number | null;
  mastered: boolean;
  learned?: boolean; // all items right at target accuracy, waiting for the delayed check
  check?: { due: string; done: number; recent: number | null; passed: boolean }; // mixed re-check 3+ days later
  level?: number; // current rung of the easy-to-hard ladder
  levels?: { level: number; name: string; about: string; items: number; drills: boolean; attempts: number; recent: number | null; passed: boolean; skipped?: boolean }[];
}
export interface PracticePane {
  module: string;
  moduleTitle: string;
  item?: PracticeItemView;
  result?: PracticeResult;
  stats?: ModuleProgress;
  reading?: string; // the module's short lesson, shown on the Read tab
  lab?: string; // the module's hands-on lab template, if any
  needsTutor?: boolean; // every written item was answered today and there are no generators
  topology?: Topology; // the map that goes with the current item (module default, item or lab override)
  taskReady?: string; // id of the cluster lab item whose task setup has run
}

/** One thing drawn on the whiteboard. Coordinates are on a 1000 x 600 board. */
export type BoardShape =
  | { kind: 'text'; x: number; y: number; text: string; size?: number; color?: BoardColor }
  | { kind: 'box'; x: number; y: number; w: number; h: number; label?: string; color?: BoardColor }
  | { kind: 'node'; x: number; y: number; device: 'router' | 'switch' | 'pc' | 'server' | 'cloud' | 'firewall' | 'ap'; label?: string }
  | { kind: 'line'; x1: number; y1: number; x2: number; y2: number; label?: string; dashed?: boolean; color?: BoardColor }
  | { kind: 'arrow'; x1: number; y1: number; x2: number; y2: number; label?: string; dashed?: boolean; color?: BoardColor }
  | { kind: 'circle'; x: number; y: number; r: number; label?: string; color?: BoardColor }
  | { kind: 'highlight'; x: number; y: number; w: number; h: number };
export type BoardColor = 'ink' | 'blue' | 'green' | 'red' | 'orange' | 'purple';
export interface BoardStep {
  say: string; // the narration for this step, shown as a caption
  draw: BoardShape[]; // what appears in this step
  clear?: boolean; // wipe the board before drawing this step
}
export interface Board {
  id: string;
  title: string;
  steps: BoardStep[];
}

/** A running incident (SadServers-style ticket on a broken lab). */
export interface IncidentPane {
  id: string;
  module: string;
  title: string;
  level: 'easy' | 'medium' | 'hard';
  minutes: number;
  ticket: string;
  lab: string; // the incident's lab id (inc-<id>)
  runId: number;
  startedAt: number;
  hints: string[]; // the hints opened so far
  hintsTotal: number;
  lastCheck?: { at: number; checks: { label: string; ok: boolean }[] };
  result?: {
    solved: boolean;
    seconds: number;
    stars: number; // 3 = in time without hints, 2 = in time or one hint, 1 = solved, 0 = gave up
    cause: string;
    find: string;
    solution: Record<string, string[]>;
    walk?: { from: string; to: string; kind?: 'ping' | 'tcp' | 'dns'; port?: number };
  };
}

export interface PaneState {
  activeTab: 'read' | 'board' | 'topology' | 'diagrams' | 'progress' | 'lab' | 'practice' | 'build' | 'incidents' | 'prove';
  incident?: IncidentPane;
  board?: Board;
  lab?: LabPane;
  practice?: PracticePane;
  view?: TopoView;
  hop?: number; // current hop index (shared so diagrams can jump to a hop)
  predictions?: PredictionResult[];
  fault?: Fault;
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
  | { type: 'assistant_done'; text: string; meta?: TurnMeta }
  | { type: 'tool'; name: string; summary: string }
  | { type: 'pane'; pane: PaneState }
  | { type: 'turn_start' }
  | { type: 'user_message'; text: string }
  | { type: 'turn_end'; error?: string }
  | { type: 'concepts'; concepts: Concept[] }
  | { type: 'classmate'; text: string; kind: ClassmateKind };

export type ClassmateKind = 'question' | 'mistake' | 'idea';

export interface Concept {
  id: string;
  track: string;
  name: string;
  status: 'unknown' | 'shaky' | 'solid';
  evidence?: string;
  prereqs: string[];
  updatedAt: string;
  kind: 'fact' | 'procedure' | 'model';
  attempts: number;
  correct: number;
  due?: string; // ISO date of the next spaced review
  reps: number;
}

export interface ChatMessage {
  id: number;
  role: 'user' | 'assistant' | 'tool' | 'error' | 'classmate';
  text: string;
  createdAt: string;
  meta?: TurnMeta;
}

export interface TurnMeta {
  seconds: number;
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  costUsd?: number; // API-equivalent cost; on a subscription this is not billed
}
