import { query, tool, createSdkMcpServer } from '@anthropic-ai/claude-agent-sdk';
import { tutorGradeRun } from './practice/proveit.js';
import { tutorSettings, type Effort } from './settings.js';
import { z } from 'zod';
import { readFileSync, readdirSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import * as store from './db.js';
import { builtinTopologies, ccnaReference } from './topologies.js';
import { systemPrompt } from './prompt.js';
import { runMockTurn } from './mock.js';
import { publicPane } from './pane.js';
import { labsAvailable, listLabs, getLab, deployLab, execLab } from './labs.js';
import { findModule } from './practice/course.js';
import { moduleStats, recentMisses, itemById, allItems, addCustomItem, MASTERY } from './practice/engine.js';
import { PracticeError, practiceNext, gradePractice, checkLabItem, showItem } from './practice/service.js';
import { checkAnswer } from './practice/check.js';
import type { PracticeItem } from './practice/types.js';
import type { BoardStep, PaneState, ServerEvent, Topology, TopoNode, TopoLink, TurnMeta } from './types.js';

const contentDir = process.env.LABPANE_CONTENT ?? path.resolve('content');

// Claude Code runs here. It has no file tools, so this only holds its scratch state.
const workDir = process.env.LABPANE_WORKDIR ?? path.join(process.env.LABPANE_DATA ?? path.resolve('data'), 'work');
mkdirSync(workDir, { recursive: true });

export type Emit = (ev: ServerEvent) => void;

const ok = (text: string) => ({ content: [{ type: 'text' as const, text }] });
const fail = (text: string) => ({ content: [{ type: 'text' as const, text }], isError: true });

const BOARD_COLOR = z.enum(['ink', 'blue', 'green', 'red', 'orange', 'purple']).optional();
const nodeKind = z.enum(['router', 'switch', 'l3switch', 'pc', 'server', 'cloud', 'firewall', 'ap', 'phone']);
const portState = z.enum(['forwarding', 'blocking', 'down', 'root', 'designated', 'alternate', 'err-disabled']);
const ifaceSchema = z.object({
  name: z.string(),
  ip: z.string().optional(),
  ipv6: z.string().optional(),
  mac: z.string().optional(),
  vlan: z.string().optional(),
  note: z.string().optional(),
});
const nodeSchema = z.object({
  id: z.string().describe('Short unique name, e.g. "R3"'),
  kind: nodeKind,
  label: z.string().optional(),
  x: z.number().describe('Canvas x (reference lab spans roughly 0-1100)'),
  y: z.number().describe('Canvas y (reference lab spans roughly 0-450)'),
  interfaces: z.array(ifaceSchema).optional(),
  note: z.string().optional(),
  badges: z.array(z.string()).optional().describe('Short role labels: "STP root VLAN 10", "DR", "HSRP active", "ABR"'),
});
const linkSchema = z.object({
  id: z.string(),
  a: z.string(),
  aIf: z.string().optional(),
  b: z.string(),
  bIf: z.string().optional(),
  label: z.string().optional(),
  style: z.enum(['solid', 'dashed']).optional(),
  kind: z.enum(['access', 'trunk', 'routed', 'wan', 'wireless']).optional(),
  vlans: z.array(z.string()).optional(),
  subnet: z.string().optional(),
  aState: portState.optional().describe('Port state on the `a` side (STP role/state or down)'),
  bState: portState.optional(),
});
const headersSchema = z.object({
  l2: z.object({ srcMac: z.string().optional(), dstMac: z.string().optional(), vlan: z.string().optional().describe('802.1Q VID only where the frame is tagged on this link'), etherType: z.string().optional() }).optional(),
  l3: z.object({ srcIp: z.string().optional(), dstIp: z.string().optional(), ttl: z.number().optional(), proto: z.string().optional(), dscp: z.string().optional() }).optional(),
  l4: z.object({ srcPort: z.union([z.string(), z.number()]).optional(), dstPort: z.union([z.string(), z.number()]).optional(), flags: z.string().optional() }).optional(),
  payload: z.string().optional(),
});
const fieldPath = z.enum(['l2.srcMac', 'l2.dstMac', 'l2.vlan', 'l2.etherType', 'l3.srcIp', 'l3.dstIp', 'l3.ttl', 'l3.proto', 'l4.srcPort', 'l4.dstPort', 'l4.flags']);
const tableName = z.string().describe('"MAC table", "ARP cache", "Routing table", "NAT table", "CAM", ...');

const lessonFiles = (track: string) => {
  try {
    return readdirSync(path.join(contentDir, track, 'lessons')).filter((f) => f.endsWith('.md')).sort();
  } catch {
    return [];
  }
};

/** Builds the tutor's tools, bound to one session. Every pane change is saved and pushed to the browser. */
export function tutorTools(sessionId: string, track: string, emit: Emit) {
  const update = (fn: (p: PaneState) => void) => {
    const pane = store.getPane(sessionId);
    fn(pane);
    store.savePane(sessionId, pane);
    emit({ type: 'pane', pane: publicPane(pane) });
    return pane;
  };
  const note = (name: string, summary: string) => emit({ type: 'tool', name, summary });
  const pushConcepts = () => emit({ type: 'concepts', concepts: store.listConcepts(track) });

  const checkIds = (topo: Topology | undefined, nodes: string[], links: string[]) => {
    if (!topo) return 'No topology is loaded. Call show_topology first.';
    const n = new Set(topo.nodes.map((x) => x.id));
    const l = new Set(topo.links.map((x) => x.id));
    const badN = nodes.filter((x) => !n.has(x));
    const badL = links.filter((x) => !l.has(x));
    if (!badN.length && !badL.length) return null;
    return `Unknown ids. Bad nodes: [${badN.join(', ')}], bad links: [${badL.join(', ')}]. Valid nodes: ${[...n].join(', ')}. Valid links: ${[...l].join(', ')}.`;
  };

  return [
    tool(
      'show_topology',
      `Show a topology in the Topology tab. Omit everything to load the CCNA reference lab. Built-in labs: ${Object.values(builtinTopologies).map((t) => `${t.id} (${t.title})`).join('; ')}. Pass \`topology\` for a custom one. Returns the topology (node ids, interfaces, link ids) so you can reference it. Clears the trace, highlights, predictions and device output.`,
      {
        id: z.string().optional().describe('Built-in topology id'),
        topology: z.object({ id: z.string(), title: z.string(), nodes: z.array(nodeSchema), links: z.array(linkSchema), notes: z.string().optional() }).optional(),
      },
      async ({ id, topology }) => {
        const topo: Topology | undefined = topology ?? (id ? builtinTopologies[id] : ccnaReference);
        if (!topo) return fail(`Unknown topology id "${id}". Built-in: ${Object.keys(builtinTopologies).join(', ')}`);
        update((p) => {
          p.topology = structuredClone(topo);
          if (p.fault?.status === 'open') p.fault = undefined; // a new map ends an unfinished fault exercise
          p.trace = undefined;
          p.highlight = undefined;
          p.predictions = undefined;
          p.hop = 0;
          p.activeTab = 'topology';
        });
        note('show_topology', topo.title);
        return ok(JSON.stringify(topo));
      },
    ),
    tool(
      'edit_topology',
      'Change the current topology: add, update or remove devices and links, set port states (STP roles, down, err-disabled) and badges. Keep existing names and addresses stable.',
      {
        addNodes: z.array(nodeSchema).optional(),
        updateNodes: z.array(nodeSchema.partial().extend({ id: z.string() })).optional().describe('Merge fields into existing nodes (interfaces/badges replace the list)'),
        removeNodes: z.array(z.string()).optional(),
        addLinks: z.array(linkSchema).optional(),
        updateLinks: z.array(linkSchema.partial().extend({ id: z.string() })).optional().describe('Merge fields into existing links, e.g. {id:"SW1-SW2-b", bState:"alternate"}'),
        removeLinks: z.array(z.string()).optional(),
      },
      async (args) => {
        const pane = store.getPane(sessionId);
        if (!pane.topology) return fail('No topology is loaded. Call show_topology first.');
        const t = pane.topology;
        const rmN = new Set(args.removeNodes ?? []);
        t.nodes = t.nodes.filter((n) => !rmN.has(n.id));
        t.links = t.links.filter((l) => !rmN.has(l.a) && !rmN.has(l.b) && !(args.removeLinks ?? []).includes(l.id));
        for (const u of args.updateNodes ?? []) {
          const n = t.nodes.find((x) => x.id === u.id);
          if (n) Object.assign(n, u);
        }
        for (const n of args.addNodes ?? []) {
          t.nodes = t.nodes.filter((x) => x.id !== n.id);
          t.nodes.push(n as TopoNode);
        }
        const ids = new Set(t.nodes.map((n) => n.id));
        for (const l of args.addLinks ?? []) {
          if (!ids.has(l.a) || !ids.has(l.b)) return fail(`Link ${l.id} references a missing node.`);
          t.links = t.links.filter((x) => x.id !== l.id);
          t.links.push(l as TopoLink);
        }
        for (const u of args.updateLinks ?? []) {
          const l = t.links.find((x) => x.id === u.id);
          if (l) Object.assign(l, u);
        }
        update((p) => {
          p.topology = t;
          if (p.activeTab !== 'lab') p.activeTab = 'topology'; // don't pull the learner out of a live terminal
        });
        note('edit_topology', 'Topology updated');
        return ok(`Topology now has nodes: ${t.nodes.map((n) => n.id).join(', ')}; links: ${t.links.map((l) => l.id).join(', ')}`);
      },
    ),
    tool(
      'set_view',
      'Switch the topology view: physical (plain), l2 (VLAN colours, trunks, port states, switch badges), l3 (subnets and gateways; switches fade), ospf (OSPF areas and roles; non-routers fade).',
      { view: z.enum(['physical', 'l2', 'l3', 'ospf']) },
      async ({ view }) => {
        update((p) => {
          p.view = view;
          if (p.activeTab !== 'lab') p.activeTab = 'topology'; // don't pull the learner out of a live terminal
        });
        note('set_view', `${view} view`);
        return ok(`View: ${view}.`);
      },
    ),
    tool(
      'highlight',
      'Highlight devices and/or links on the topology, with an optional caption. Pass empty arrays to clear.',
      { nodes: z.array(z.string()), links: z.array(z.string()), note: z.string().optional() },
      async ({ nodes, links, note: caption }) => {
        const err = checkIds(store.getPane(sessionId).topology, nodes, links);
        if (err) return fail(err);
        update((p) => {
          p.highlight = { nodes, links, note: caption };
          if (p.activeTab !== 'lab') p.activeTab = 'topology'; // don't pull the learner out of a live terminal
        });
        note('highlight', caption ?? [...nodes, ...links].join(', '));
        return ok('Highlighted.');
      },
    ),
    tool(
      'trace_packet',
      'Animate a packet/frame hop by hop on the current topology with a header inspector. Each hop is one decision point. Give the headers as they are AT that hop (as the frame leaves on `link`). Add tableUpdates for what devices learn/use, and `predict` on hops the learner must fill in themselves (faded practice).',
      {
        title: z.string().describe('e.g. "PC1 pings PC3: ARP request"'),
        initialTables: z
          .array(z.object({ device: z.string(), table: tableName, rows: z.array(z.string()) }))
          .optional()
          .describe('Table contents before the walk (omit or empty rows for "empty tables")'),
        hops: z
          .array(
            z.object({
              at: z.string().describe('Node id where this step happens'),
              link: z.string().optional().describe('Link id the frame leaves on (omit at the final hop)'),
              ingress: z.string().optional(),
              egress: z.string().optional(),
              action: z.string().describe('What the device does, one sentence'),
              decidedBy: z.object({ table: z.string(), entry: z.string() }).optional().describe('Table + entry that drove the decision'),
              headers: headersSchema,
              changed: z.array(z.string()).optional().describe('Changed field paths vs previous hop, e.g. ["l2.srcMac","l3.ttl"]'),
              tableUpdates: z
                .array(z.object({ device: z.string(), table: tableName, entry: z.string(), op: z.enum(['add', 'remove', 'hit']) }))
                .optional(),
              predict: z.array(fieldPath).optional().describe('Fields the learner must predict before this hop is revealed'),
              note: z.string().optional(),
            }),
          )
          .min(1),
      },
      async ({ title, hops, initialTables }) => {
        const pane = store.getPane(sessionId);
        const devices = [...hops.map((h) => h.at), ...hops.flatMap((h) => (h.tableUpdates ?? []).map((u) => u.device)), ...(initialTables ?? []).map((t) => t.device)];
        const err = checkIds(pane.topology, devices, hops.flatMap((h) => (h.link ? [h.link] : [])));
        if (err) return fail(err);
        update((p) => {
          p.trace = { id: randomUUID(), title, hops, initialTables };
          p.predictions = [];
          p.hop = 0;
          p.activeTab = 'topology';
        });
        const predicted = hops.filter((h) => h.predict?.length).length;
        note('trace_packet', `${title} (${hops.length} hops${predicted ? `, ${predicted} to predict` : ''})`);
        return ok(`Trace shown with ${hops.length} hops${predicted ? `; the learner predicts ${predicted} of them and results arrive as "[prediction]" messages` : ''}.`);
      },
    ),
    tool(
      'set_device_output',
      'Attach simulated CLI output to devices (shown when the learner clicks the device). Realistic IOS formatting, consistent with the topology and any open fault. Empty output removes a command.',
      {
        outputs: z.array(z.object({ device: z.string(), command: z.string().describe('e.g. "show ip route"'), output: z.string() })),
      },
      async ({ outputs }) => {
        const err = checkIds(store.getPane(sessionId).topology, outputs.map((o) => o.device), []);
        if (err) return fail(err);
        update((p) => {
          for (const o of outputs) {
            const n = p.topology!.nodes.find((x) => x.id === o.device)!;
            n.show = { ...(n.show ?? {}) };
            if (o.output.trim()) n.show[o.command] = o.output;
            else delete n.show[o.command];
          }
        });
        note('set_device_output', outputs.map((o) => `${o.device}: ${o.command}`).join(', '));
        return ok('Output attached. The learner opens it by clicking the device.');
      },
    ),
    tool(
      'start_fault',
      'Start a find-the-fault exercise. Only the symptom is shown (in a box at the bottom-right of the map); the answer stays secret on the server. Break exactly one thing, consistent with the topology.',
      {
        symptom: z.string().describe('What the user/learner observes, e.g. "PC2 cannot ping SRV1; PC1 can ping PC3."'),
        answer: z.object({
          nodes: z.array(z.string()).describe('Device(s) where the fault is'),
          links: z.array(z.string()),
          explanation: z.string().describe('The exact misconfiguration and why it causes the symptom'),
        }),
      },
      async ({ symptom, answer }) => {
        const err = checkIds(store.getPane(sessionId).topology, answer.nodes, answer.links);
        if (err) return fail(err);
        update((p) => {
          p.fault = { id: randomUUID(), symptom, status: 'open', answer, guesses: [] };
          p.trace = undefined;
          p.question = undefined; // the previous lesson's question and plan don't apply to the exercise
          p.plan = undefined;
          p.predictions = undefined;
          p.highlight = undefined;
          p.activeTab = 'topology';
        });
        note('start_fault', symptom);
        return ok('Fault started. Give show output on request with set_device_output; never reveal the answer until resolve_fault.');
      },
    ),
    tool(
      'resolve_fault',
      'Close the open fault: solved (the learner localised it) or revealed (they gave up). Highlights the fault on the map and shows the explanation.',
      { outcome: z.enum(['solved', 'revealed']) },
      async ({ outcome }) => {
        const pane = store.getPane(sessionId);
        if (!pane.fault || pane.fault.status !== 'open') return fail('No open fault.');
        const a = pane.fault.answer!;
        update((p) => {
          p.fault!.status = outcome;
          p.highlight = { nodes: a.nodes, links: a.links, note: outcome === 'solved' ? 'Fault found' : 'The fault' };
        });
        note('resolve_fault', outcome);
        return ok(`Fault ${outcome}. Answer: ${a.explanation}`);
      },
    ),
    tool(
      'show_diagram',
      'Show a mermaid diagram in the Diagrams tab (sequenceDiagram, stateDiagram-v2, flowchart, etc.). Replaces a diagram with the same title.',
      {
        title: z.string(),
        mermaid: z.string().describe('Mermaid source, no code fences'),
        messageHops: z.array(z.number()).optional().describe('Sequence diagrams only: for each arrow in order, the 1-based hop of the current trace it matches (0 = none). Clicking the arrow jumps there.'),
      },
      async ({ title, mermaid, messageHops }) => {
        const src = mermaid.replace(/^```(?:mermaid)?\s*|```\s*$/g, '').trim();
        update((p) => {
          const existing = p.diagrams.find((d) => d.title === title);
          const id = existing?.id ?? randomUUID();
          p.diagrams = [...p.diagrams.filter((d) => d.title !== title), { id, title, mermaid: src, messageHops }].slice(-12);
          p.activeDiagram = id;
          p.activeTab = 'diagrams';
        });
        note('show_diagram', title);
        return ok('Diagram shown.');
      },
    ),
    tool(
      'whiteboard',
      'Teach on the Board tab: a whiteboard lesson the learner steps through. Each step has one short narration (say) and the shapes that appear with it, drawn in as the step plays. Build the picture up step by step (6-10 steps), like a teacher at a board: draw the devices first, then add arrows, labels and highlights as you explain. Board is 1000 wide x 600 high, origin top left; keep shapes inside, leave 40px margins, keep text short (labels under 30 chars, text under 60). Set clear on a step only to start a fresh picture.',
      {
        title: z.string(),
        steps: z
          .array(
            z.object({
              say: z.string().describe('1-3 short sentences, spoken while this step is drawn'),
              clear: z.boolean().optional(),
              draw: z.array(
                z.discriminatedUnion('kind', [
                  z.object({ kind: z.literal('text'), x: z.number(), y: z.number(), text: z.string(), size: z.number().optional().describe('font px, default 22'), color: BOARD_COLOR }),
                  z.object({ kind: z.literal('box'), x: z.number(), y: z.number(), w: z.number(), h: z.number(), label: z.string().optional(), color: BOARD_COLOR }),
                  z.object({ kind: z.literal('node'), x: z.number(), y: z.number(), device: z.enum(['router', 'switch', 'pc', 'server', 'cloud', 'firewall', 'ap']), label: z.string().optional() }),
                  z.object({ kind: z.literal('line'), x1: z.number(), y1: z.number(), x2: z.number(), y2: z.number(), label: z.string().optional(), dashed: z.boolean().optional(), color: BOARD_COLOR }),
                  z.object({ kind: z.literal('arrow'), x1: z.number(), y1: z.number(), x2: z.number(), y2: z.number(), label: z.string().optional(), dashed: z.boolean().optional(), color: BOARD_COLOR }),
                  z.object({ kind: z.literal('circle'), x: z.number(), y: z.number(), r: z.number(), label: z.string().optional(), color: BOARD_COLOR }),
                  z.object({ kind: z.literal('highlight'), x: z.number(), y: z.number(), w: z.number(), h: z.number() }),
                ]),
              ),
            }),
          )
          .min(1)
          .max(16),
      },
      async ({ title, steps }) => {
        update((p) => {
          p.board = { id: randomUUID(), title, steps: steps as BoardStep[] };
          p.activeTab = 'board';
        });
        note('whiteboard', `${title} (${steps.length} steps)`);
        return ok(`Board shown with ${steps.length} steps. The learner steps through it at their own pace; keep your chat message to one line pointing at it, then check understanding after.`);
      },
    ),
    tool(
      'classmate_says',
      'Let Sam, the learner\'s AI classmate, say something in the chat (shown as Sam\'s own bubble, before your text). Sam is a fellow CCNA student: friendly, curious, sometimes wrong. Use Sam in discussions for a naive question the learner can answer, or a typical misconception the learner should catch and correct. Never let Sam be right when stating a mistake, and never correct Sam yourself in the same turn: ask the learner what they think of what Sam said.',
      {
        text: z.string().describe("Sam's words, first person, one or two casual sentences"),
        kind: z.enum(['question', 'mistake', 'idea']),
      },
      async ({ text, kind }) => {
        if (!tutorSettings().classmate) return fail('The learner turned the classmate off. Carry on without Sam.');
        emit({ type: 'classmate', text, kind });
        return ok('Sam said it. Now hand it to the learner: ask them to answer or correct Sam.');
      },
    ),
    tool(
      'prove_it_result',
      "Record your verdict on the learner's Prove it teach-back (only when the session holds one: the learner's message starts with \"Prove it teach-back\"). passed=true only if every explain-why answer was sound, including after your follow-ups. covered: per question id, one true/false per key point, in the order given.",
      {
        passed: z.boolean(),
        feedback: z.string().describe('Two or three sentences for the learner: what was solid, what to revisit'),
        covered: z.record(z.string(), z.array(z.boolean())).optional(),
      },
      async ({ passed, feedback, covered }) => {
        try {
          tutorGradeRun(sessionId, passed, feedback, covered);
        } catch (e: any) {
          return fail(String(e?.message ?? e));
        }
        return ok(passed ? 'Recorded as passed. Congratulate briefly and say what comes next (incidents, the 2-week re-check).' : 'Recorded as not yet. Tell them what to revisit; they can try again after a break.');
      },
    ),
    tool(
      'ask_question',
      "Pin a question in a card at the bottom of the pane, visible on every tab, so the learner can look at the topology or diagram while answering. The answer arrives as the learner's next chat message. One question at a time.",
      {
        prompt: z.string().describe('The question, markdown allowed (show output in code blocks)'),
        kind: z.enum(['mcq', 'free', 'cli']).describe('mcq = pick one option, free = explain, cli = type IOS/shell commands'),
        options: z.array(z.string()).optional(),
        hints: z.array(z.string()).max(4).optional().describe('Up to 4 graded hints, vaguest first. They must point at where to look, never name the answer. The learner opens them one at a time; their answer says how many they used.'),
        tests: z.array(z.string()).optional().describe('Concept ids this question checks. Grade them with grade_recall right after the FIRST answer.'),
      },
      async ({ prompt, kind, options, hints, tests }) => {
        update((p) => {
          p.question = { id: randomUUID(), prompt, kind, options, hints, tests, graded: [] };
        });
        note('ask_question', prompt.slice(0, 80));
        return ok("Question pinned. Wait for the learner's answer.");
      },
    ),
    tool(
      'clear_question',
      'Remove the pinned question card (e.g. after the learner answered and you moved on).',
      {},
      async () => {
        update((p) => {
          p.question = undefined;
        });
        return ok('Cleared.');
      },
    ),
    tool(
      'set_plan',
      'Set or update the lesson plan, shown as a progress strip at the top of the pane. Send the full plan each time.',
      {
        goal: z.string(),
        steps: z.array(z.object({ title: z.string(), status: z.enum(['todo', 'doing', 'done']) })),
      },
      async (plan) => {
        update((p) => {
          p.plan = plan;
        });
        note('set_plan', plan.goal);
        return ok('Plan updated.');
      },
    ),
    tool(
      'record_understanding',
      'Record what the learner understands, across sessions. Use stable kebab-case ids (e.g. "arp-resolution", "8021q-tagging"; lesson scripts list ids). Prereqs are other concept ids. To also schedule spaced review for a concept a question just tested, call grade_recall.',
      {
        concepts: z.array(
          z.object({
            id: z.string(),
            name: z.string(),
            status: z.enum(['unknown', 'shaky', 'solid']),
            kind: z.enum(['fact', 'procedure', 'model']).describe('fact = drill by spaced quizzing; procedure = worked/faded examples; model = prediction and faults'),
            evidence: z.string().describe('What the learner said or did that shows this, one sentence'),
            prereqs: z.array(z.string()).optional(),
          }),
        ),
      },
      async ({ concepts }) => {
        for (const c of concepts) store.upsertConcept({ ...c, track, prereqs: c.prereqs ?? [] });
        pushConcepts();
        note('record_understanding', concepts.map((c) => `${c.name}: ${c.status}`).join(', '));
        return ok('Recorded.');
      },
    ),
    tool(
      'grade_recall',
      'Grade the learner\'s FIRST answer to a question (or a [prediction]) for each concept it tested, and schedule the next spaced review (FSRS). Call it right after that first answer, before any hint or follow-up. again = first answer wrong or partly wrong (even if they get there later); hard = right but only after opening hints, or slow; good = right; easy = instant and well reasoned. Only the first grade per concept per pinned question counts. Unknown concepts are created as shaky.',
      {
        grades: z.array(
          z.object({
            conceptId: z.string(),
            grade: z.enum(['again', 'hard', 'good', 'easy']),
            name: z.string().optional().describe('Display name, used if the concept is new'),
            kind: z.enum(['fact', 'procedure', 'model']).optional(),
          }),
        ),
      },
      async ({ grades }) => {
        const out: string[] = [];
        const q = store.getPane(sessionId).question;
        const graded = new Set(q?.graded ?? []);
        for (const g of grades) {
          if (q && graded.has(g.conceptId)) {
            out.push(`${g.conceptId}: already graded for this question (first attempt counts), ignored`);
            continue;
          }
          if (!store.getConcept(g.conceptId)) {
            store.upsertConcept({ id: g.conceptId, track, name: g.name ?? g.conceptId, status: 'shaky', prereqs: [], kind: g.kind });
          }
          let grade = g.grade;
          if (q?.hintsOpened && (grade === 'good' || grade === 'easy')) grade = 'hard'; // hinted answers are not "good"
          const c = store.gradeRecall(g.conceptId, grade);
          graded.add(g.conceptId);
          out.push(c ? `${c.name}: ${grade}${grade !== g.grade ? ` (capped: ${q?.hintsOpened} hint(s) used)` : ''}, next review ${c.due?.slice(0, 10)} (${c.correct}/${c.attempts} right)` : `${g.conceptId}: could not grade`);
        }
        if (q) update((p) => { if (p.question?.id === q.id) p.question.graded = [...graded]; });
        pushConcepts();
        note('grade_recall', out.join('; '));
        return ok(out.join('\n'));
      },
    ),
    tool(
      'get_reference',
      'Read a document from the study kit.',
      { doc: z.enum(['study-plan', 'exam-topics', 'lab-topology', 'session-starters']) },
      async ({ doc }) => {
        const file = { 'study-plan': 'study-plan.md', 'exam-topics': 'exam-topics-v2.md', 'lab-topology': 'lab-topology.md', 'session-starters': 'session-starters.md' }[doc];
        try {
          return ok(readFileSync(path.join(contentDir, track, file), 'utf8'));
        } catch {
          return fail(`No ${doc} for track ${track}.`);
        }
      },
    ),
    tool(
      'get_lesson',
      'Read the lesson script for a study-plan step: topology, probe questions, worked example, predict checkpoints, misconceptions, faded practice, fault ideas, facts to drill. Follow it when teaching that step.',
      { step: z.number().int().min(1) },
      async ({ step }) => {
        const files = lessonFiles(track);
        const f = files.find((x) => parseInt(x, 10) === step);
        if (!f) return fail(`No lesson ${step}. Available: ${files.join(', ')}`);
        note('get_lesson', f.replace(/\.md$/, ''));
        return ok(readFileSync(path.join(contentDir, track, 'lessons', f), 'utf8'));
      },
    ),
    tool(
      'list_labs',
      'List the lab templates and whether each is running. Simulator labs (sim: VLANs, trunks, inter-VLAN routing, spanning tree, EtherChannel, CDP/LLDP) run in Labpane\'s own IOS-style simulator: Cisco CLI on switches and routers, PCs with ipconfig/ping/tracert/arp -a. Real labs (containerlab on the server) give FRRouting routers (Cisco-like vtysh) and Linux hosts.',
      {},
      async () => {
        if (!labsAvailable()) return fail('Real labs are not installed on this server. Teach with the simulated pane instead.');
        const labs = await listLabs();
        return ok(
          labs
            .map((l) => {
              const nodes = Object.entries(l.nodes);
              const state = nodes.length ? nodes.map(([n, s]) => `${n}:${s}`).join(' ') : 'not deployed';
              return `- ${l.id} (${l.meta.track}${l.meta.sim ? ', simulator' : ', real'}): ${l.meta.title}. ${l.meta.description}\n  CLI: ${l.meta.cli ?? ''}\n  State: ${state}`;
            })
            .join('\n') || 'No lab templates.',
        );
      },
    ),
    tool(
      'deploy_lab',
      'Start a real lab (stops any other running lab) and open the Lab tab with its map and terminals. Takes up to a minute, longer the first time. Give a short task the learner should achieve, e.g. "Make PC1 ping SRV1 using static routes".',
      {
        lab: z.string(),
        task: z.string().optional(),
        node: z.string().optional().describe('Terminal to open first'),
        reset: z.boolean().optional().describe('Wipe and restart the lab even if it is running. Only when the learner asks for a clean lab: it erases their configuration.'),
      },
      async ({ lab, task, node, reset }) => {
        if (!labsAvailable()) return fail('Real labs are not installed on this server.');
        const info = await getLab(lab);
        if (!info) return fail(`No lab ${lab}. Call list_labs.`);
        const states = Object.values(info.nodes);
        const isUp = states.length > 0 && states.every((s) => s === 'running');
        let res: { ok: boolean; nodes?: Record<string, string>; error?: string; output?: string } = { ok: true, nodes: info.nodes };
        if (!isUp || reset) {
          note('deploy_lab', `starting ${lab}`);
          res = await deployLab(lab);
          if (!res.ok) return fail(`Deploy failed: ${res.error ?? ''}\n${res.output ?? ''}`.slice(0, 3000));
        } else {
          note('deploy_lab', `reusing running ${lab}`);
        }
        update((p) => {
          p.lab = { id: lab, title: info.meta.title, node: node ?? Object.keys(info.meta.nodes)[0], task, deployedAt: isUp && !reset ? p.lab?.deployedAt ?? Date.now() : Date.now() };
          if (info.meta.topology) p.topology = info.meta.topology;
          p.trace = undefined;
          p.highlight = undefined;
          p.activeTab = 'lab';
        });
        const nodes = Object.entries(res.nodes ?? {}).map(([n, s]) => `${n}:${s}`).join(' ');
        const kept = isUp && !reset ? ' It was already running, so any configuration on it is kept: check with lab_run (e.g. show running-config) before setting the task, and remove or build on what is there.' : ' It was freshly started with only interface addresses configured.';
        return ok(`Lab ${lab} is up (${nodes}).${kept} The learner sees its terminals in the Lab tab. CLI notes: ${info.meta.cli ?? ''}`);
      },
    ),
    tool(
      'lab_run',
      'Run one read-only command on a node of the running lab and get its output, to check the learner\'s work. Simulator labs: any IOS show command (show vlan brief, show interfaces trunk, show ip route, show running-config...), ping, traceroute; on PCs ipconfig, ping, tracert, arp -a. Real labs: routers vtysh "show ..." (e.g. "show ip route", "show ip ospf neighbor", "show running-config"), "ping <ip>", "traceroute <ip>". Hosts: "ping <ip>", "traceroute <ip>", "ip addr", "ip route", "ip neigh". You cannot change config: the learner does that.',
      { node: z.string(), command: z.string() },
      async ({ node, command }) => {
        const lab = store.getPane(sessionId).lab;
        if (!lab) return fail('No lab is open. Call deploy_lab first.');
        note('lab_run', `${node}: ${command}`);
        const res = await execLab(lab.id, node, command);
        if (res.error) return fail(res.error);
        return ok(`${node}# ${command}\n${res.output ?? ''}`);
      },
    ),
    tool(
      'open_terminal',
      'Bring a node\'s terminal to the front in the Lab tab, optionally with an updated task line.',
      { node: z.string(), task: z.string().optional() },
      async ({ node, task }) => {
        const pane = store.getPane(sessionId);
        if (!pane.lab) return fail('No lab is open. Call deploy_lab first.');
        update((p) => {
          p.lab = { ...p.lab!, node, ...(task ? { task } : {}) };
          p.activeTab = 'lab';
        });
        return ok(`Terminal for ${node} is in front.`);
      },
    ),
    tool(
      'focus_tab',
      "Switch the pane to a tab. progress shows the learner's concept map.",
      { tab: z.enum(['board', 'topology', 'diagrams', 'progress', 'lab', 'practice']) },
      async ({ tab }) => {
        update((p) => {
          p.activeTab = tab;
        });
        return ok(`Showing ${tab}.`);
      },
    ),
    ...practiceTools(sessionId, track, emit),
  ];
}

const itemForTutor = (it: PracticeItem) => {
  const ans = it.type === 'mcq' ? `right option: ${it.options![it.answer as number]}` : it.type === 'short' ? `accepted: ${JSON.stringify(it.answer)}` : it.type === 'free' ? `rubric: ${it.rubric}` : `checks: ${(it.checks ?? []).map((c) => `${c.node} "${c.command}" -> ${c.label}`).join('; ')}`;
  return `[${it.id}] (${it.type}) ${it.prompt}${it.options ? `\nOptions: ${it.options.join(' | ')}` : ''}\n${ans}${it.explain ? `\nExplanation: ${it.explain}` : ''}`;
};

/** Module context for the system prompt of a course-module session. */
export function moduleContext(sessionId: string) {
  const s = store.getSession(sessionId);
  if (!s?.module) return '';
  const found = findModule(s.track, s.module);
  if (!found) return '';
  const { chapter, module: m } = found;
  const st = moduleStats(m);
  const misses = recentMisses(m.id, 5)
    .map((r) => {
      const it = itemById(s.track, m.id, r.item_id);
      return it ? `- ${it.prompt.slice(0, 140)} (answered: ${r.answer.slice(0, 80) || '-'})` : '';
    })
    .filter(Boolean)
    .join('\n');
  const cur = store.getPane(sessionId).practice;
  return `# This session's course module
Chapter: ${chapter.title}. Module: ${m.title} [${m.id}]${m.exam?.length ? `, CCNA v2.0 exam topics ${m.exam.join(', ')}` : ''}.${m.optional ? ' OPTIONAL module: these topics are on the old v1.1 exam only, not v2.0 (the learner sits v2.0). Teach them as useful background, keep it short, and say so.' : ''}
Objectives:
${m.objectives.map((o) => `- ${o}`).join('\n')}
${m.lesson ? `Lesson script: get_lesson step ${m.lesson} (teach the parts that serve these objectives).` : ''}${m.topology ? `\nModule topology: ${m.topology} (load it with show_topology id "${m.topology}"; practice items show it next to the question, so build your examples on it).` : ''}${m.lab ? `\nHands-on lab for this module: ${m.lab}.` : ''}
Practice bank: ${allItems(m).length} written items${m.generators.length ? ` plus endless generated drills (${m.generators.map((g) => g.type).join(', ')})` : ', no generators'}. Progress: ${st.done}/${st.target} done, ${st.attempts} attempts, recent accuracy ${st.recent === null ? 'n/a' : Math.round(st.recent * 100) + '%'}${st.mastered ? ', MASTERED' : ''}. Mastery = target reached and >= ${MASTERY.accuracy * 100}% over the last ${MASTERY.window}.
Ladder (easy to hard; the Practice tab serves the current level, with lower levels as review): ${(st.levels ?? []).filter((l) => l.items || l.drills).map((l) => `L${l.level} ${l.name}${l.passed ? ' passed' : l.level === st.level ? ' <- current' : ''}`).join(', ')}. Keep explanations short and pitched at the current level; when the learner is stuck, step down a level rather than lecturing.
${m.reading ? `\nReading lesson on the Read tab:\n<<<\n${m.reading}\n>>>\n` : ''}${misses ? `Recent misses:\n${misses}` : 'No misses yet.'}
${cur?.item ? `On the Practice tab now: [${cur.item.id}] ${cur.item.type}${cur.result?.itemId === cur.item.id ? (cur.result.correct === null ? ' (answer waiting for your grade)' : cur.result.correct ? ' (answered right)' : ' (answered wrong)') : ' (not answered yet)'}.` : ''}

## Teaching a module
- Each module has a short reading lesson on the Read tab (text below). The learner is meant to read it before practicing. When they ask you to teach the module, assume they are new to it: teach from that lesson, one idea at a time, with a concrete example on the map, and check understanding only after explaining. Do not open with questions about things not yet explained, and do not make them recall field orders, numbers or commands they have never been shown.
- This module is the scope. Teach its objectives from the lesson script, in short bursts (one idea, one check), and keep the learner DOING: most of the session is practice items, labs and predictions, not explanation.
- The Practice tab is the module's item bank with a progress bar to the target. The learner works through it on their own; answers to mcq/short items are checked instantly and recorded without you. Use practice_next to put the next item up when you want them to practice, and get_module to see progress and misses.
- A message starting with "[practice <item id>]" is the learner's answer to a free-text item. Call grade_practice FIRST (honestly: right only if it covers the rubric's key points), then reply with short feedback; use the hint ladder in chat if it was wrong, then practice_next.
- A message starting with "[practice-help <item id>]" means the learner wants to discuss an item they just answered: explain using the pane (topology, trace, diagram), then send them back to practice.
- Lab items: the learner configures the lab in the Lab tab and presses "Check my work" (or you call check_lab_task). Coach with lab_run output and the hint ladder; never configure for them.
- When the Practice tab says the written items are used up for today, or the learner keeps getting a pattern wrong, write fresh items with add_practice_item (varied, prefer auto-checked mcq/short; keep each to one idea; make wrong options plausible misconceptions). They are saved to the module's bank for later repetition.
- Celebrate milestones briefly (25/50/75/100%, mastery) and suggest the next module when this one is mastered.`;
}

function practiceTools(sessionId: string, track: string, emit: Emit) {
  const push = (pane: PaneState) => emit({ type: 'pane', pane: publicPane(pane) });
  const guard = async (fn: () => Promise<ReturnType<typeof ok>> | ReturnType<typeof ok>) => {
    try {
      return await fn();
    } catch (e: any) {
      if (e instanceof PracticeError) return fail(e.message);
      throw e;
    }
  };
  const note = (name: string, summary: string) => emit({ type: 'tool', name, summary });
  return [
    tool(
      'get_module',
      "The current course module: objectives, progress towards the target, recent misses, and the item on the Practice tab (with its answer, for you only).",
      {},
      async () =>
        guard(() => {
          const s = store.getSession(sessionId)!;
          if (!s.module) throw new PracticeError('This session has no course module (it is a free session).');
          const ctx = moduleContext(sessionId);
          const cur = store.getPane(sessionId).practice?.item;
          const it = cur ? itemById(track, s.module, cur.id) : undefined;
          return ok(`${ctx}${it ? `\n\nCurrent item (answer is for you only):\n${itemForTutor(it)}` : ''}`);
        }),
    ),
    tool(
      'practice_next',
      'Put the next practice item of this module on the Practice tab (the engine picks: retries of misses, unseen items, labs every few items, then generated drills). Returns the item with its answer, for you only.',
      {},
      async () =>
        guard(() => {
          const { pane, item } = practiceNext(sessionId);
          push(pane);
          note('practice_next', item.prompt.slice(0, 60));
          return ok(`On the Practice tab:\n${itemForTutor(item)}`);
        }),
    ),
    tool(
      'grade_practice',
      'Grade the learner\'s answer to the current practice item (free-text items arrive as "[practice <id>] ..."). The first grade counts. feedback is shown under the item: one or two sentences.',
      { itemId: z.string(), correct: z.boolean(), feedback: z.string() },
      async ({ itemId, correct, feedback }) =>
        guard(() => {
          const { pane } = gradePractice(sessionId, itemId, correct, feedback);
          push(pane);
          note('grade_practice', `${correct ? 'right' : 'not yet'}: ${itemId}`);
          const st = pane.practice?.stats;
          return ok(`Recorded as ${correct ? 'right' : 'wrong'}. Progress ${st?.done}/${st?.target}.`);
        }),
    ),
    tool(
      'check_lab_task',
      'Run the auto-checks of the current lab practice item against the running lab and record the result. The learner sees each check pass or fail.',
      {},
      async () =>
        guard(async () => {
          const { pane, passed, results } = await checkLabItem(sessionId);
          push(pane);
          note('check_lab_task', passed ? 'all checks pass' : 'some checks fail');
          return ok(results.map((r) => `${r.ok ? 'PASS' : 'FAIL'} ${r.label}${r.output ? `\n${r.output}` : ''}`).join('\n'));
        }),
    ),
    tool(
      'add_practice_item',
      'Write a new practice item into this module\'s bank (kept for later repetition). mcq: 4 options, answer = index of the right one. short: answer = accepted answers, kind tells how to compare (ip, prefix, number, mac, ipv6, list, text). free: give a rubric. show=true puts it on the Practice tab now.',
      {
        type: z.enum(['mcq', 'short', 'free']),
        prompt: z.string(),
        options: z.array(z.string()).optional(),
        answer: z.union([z.number().int(), z.array(z.string())]).optional(),
        kind: z.enum(['text', 'ip', 'prefix', 'number', 'mac', 'ipv6', 'list']).optional(),
        explain: z.string().optional(),
        rubric: z.string().optional(),
        show: z.boolean().optional(),
      },
      async (a) =>
        guard(() => {
          const s = store.getSession(sessionId)!;
          if (!s.module) throw new PracticeError('This session has no course module.');
          if (a.type === 'mcq' && (!a.options || a.options.length < 2 || typeof a.answer !== 'number' || a.answer < 0 || a.answer >= a.options.length)) throw new PracticeError('mcq needs 2-6 options and answer = index of the right one.');
          if (a.type === 'short' && (!Array.isArray(a.answer) || !a.answer.length)) throw new PracticeError('short needs answer = list of accepted answers.');
          if (a.type === 'free' && !a.rubric) throw new PracticeError('free needs a rubric.');
          const draft = { type: a.type, prompt: a.prompt, options: a.options, answer: a.answer as any, kind: a.kind, explain: a.explain, rubric: a.rubric };
          if (a.type !== 'free' && !checkAnswer({ ...draft, id: 'draft' }, a.type === 'mcq' ? (a.answer as number) : (a.answer as string[])[0])?.correct) throw new PracticeError('The item does not accept its own answer; check kind/answer.');
          const item = addCustomItem(track, s.module, draft);
          note('add_practice_item', item.prompt.slice(0, 60));
          if (a.show) push(showItem(sessionId, item).pane);
          return ok(`Saved as ${item.id}${a.show ? ' and shown on the Practice tab' : ''}.`);
        }),
    ),
  ];
}

function describeLearner(track: string) {
  return store
    .listConcepts(track)
    .map((c) => {
      const acc = c.attempts ? ` ${c.correct}/${c.attempts} right` : '';
      const due = c.due ? ` next review ${c.due.slice(0, 10)}` : '';
      return `- ${c.name} [${c.id}, ${c.kind}]: ${c.status}${acc}${due}${c.evidence ? ` (${c.evidence})` : ''}`;
    })
    .join('\n');
}

const running = new Map<string, AbortController>();

export function isRunning(sessionId: string) {
  return running.has(sessionId);
}

export function stopTurn(sessionId: string) {
  running.get(sessionId)?.abort();
}

/** Runs one learner turn through Claude Code and streams the result. */
export async function runTurn(sessionId: string, userText: string, emit: Emit) {
  const session = store.getSession(sessionId);
  if (!session) throw new Error('No such session');
  if (running.has(sessionId)) throw new Error('A reply is already in progress');
  if (!store.isOwner()) throw new Error('The AI tutor is only on the owner account.'); // it runs on the owner's Claude subscription

  const abort = new AbortController();
  running.set(sessionId, abort);
  store.addMessage(sessionId, 'user', userText);
  emit({ type: 'user_message', text: userText });
  const hintNote = /\(I opened (\d+) hints?\.\)/.exec(userText);
  if (hintNote) {
    const p0 = store.getPane(sessionId);
    if (p0.question) {
      p0.question.hintsOpened = Math.max(p0.question.hintsOpened ?? 0, Number(hintNote[1]));
      store.savePane(sessionId, p0);
    }
  }
  emit({ type: 'turn_start' });

  const pane = store.getPane(sessionId);
  const plan = pane.plan ? `${pane.plan.goal}\n${pane.plan.steps.map((s) => `- [${s.status}] ${s.title}`).join('\n')}` : '';
  const due = store
    .dueConcepts(session.track)
    .map((c) => `- ${c.name} [${c.id}, ${c.kind}]`)
    .join('\n');
  const fault = pane.fault?.status === 'open' ? `Symptom: ${pane.fault.symptom}\nAnswer: ${JSON.stringify(pane.fault.answer)}` : '';
  let text = '';
  // Sam's bubble must land between the tutor's paragraphs: close the tutor's message so far, then show Sam.
  const turnEmit: Emit = (ev) => {
    if (ev.type === 'classmate') {
      const before = text.trim();
      if (before) {
        store.addMessage(sessionId, 'assistant', before);
        emit({ type: 'assistant_done', text: before });
      }
      text = '';
      store.addMessage(sessionId, 'classmate', ev.text, { kind: ev.kind });
    }
    emit(ev);
  };
  const tools = tutorTools(sessionId, session.track, turnEmit);
  const server = createSdkMcpServer({ name: 'tutor', version: '1.0.0', tools });

  let error: string | undefined;
  const started = Date.now();
  let meta: TurnMeta | undefined;
  try {
    if (process.env.LABPANE_MOCK) {
      await runMockTurn(tools as any, userText, (t) => {
        text += t;
        emit({ type: 'text_delta', text: t });
      }, abort.signal);
      return;
    }
    const q = query({
      prompt: userText,
      options: {
        systemPrompt: systemPrompt(session.track, describeLearner(session.track), due, plan, fault, moduleContext(sessionId)),
        mcpServers: { tutor: server },
        tools: [], // no built-in Claude Code tools (no shell, no file access): only the tutor tools
        allowedTools: tools.map((t) => `mcp__tutor__${t.name}`),
        permissionMode: 'dontAsk',
        settingSources: [],
        includePartialMessages: true,
        resume: session.claude_session_id ?? undefined,
        model: tutorSettings().model || undefined,
        effort: (tutorSettings().effort as Effort) || undefined,
        cwd: workDir,
        abortController: abort,
        maxTurns: 30,
      },
    });

    for await (const msg of q) {
      if (msg.type === 'system' && (msg as any).subtype === 'init') {
        if (msg.session_id && msg.session_id !== session.claude_session_id) store.setClaudeSession(sessionId, msg.session_id);
      } else if (msg.type === 'stream_event' && !msg.parent_tool_use_id) {
        const ev = msg.event;
        if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') {
          text += ev.delta.text;
          emit({ type: 'text_delta', text: ev.delta.text });
        } else if (ev.type === 'message_start' && text && !text.endsWith('\n\n')) {
          // A new assistant message after tool calls: keep paragraphs apart.
          text += '\n\n';
          emit({ type: 'text_delta', text: '\n\n' });
        }
      } else if (msg.type === 'result') {
        const u: any = (msg as any).usage ?? {};
        meta = {
          seconds: Math.round((Date.now() - started) / 1000),
          inputTokens: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
          outputTokens: u.output_tokens,
          cacheReadTokens: u.cache_read_input_tokens,
          costUsd: (msg as any).total_cost_usd,
        };
        if (msg.subtype !== 'success') error = `Claude stopped: ${msg.subtype}`;
        else if (msg.is_error) error = String((msg as any).result ?? 'Claude returned an error');
      }
    }
  } catch (e: any) {
    error = abort.signal.aborted ? 'Stopped' : (e?.message ?? String(e));
  } finally {
    running.delete(sessionId);
    if (error && /not logged in|\/login|authentication/i.test(error)) {
      error += ' (Labpane uses your Claude subscription through Claude Code. Sign in once with: docker exec -it labpane claude, then type /login.)';
    }
    text = text.trim();
    meta ??= { seconds: Math.round((Date.now() - started) / 1000) };
    if (text) store.addMessage(sessionId, 'assistant', text, meta);
    if (error) store.addMessage(sessionId, 'error', error);
    emit({ type: 'assistant_done', text, meta });
    emit({ type: 'turn_end', error });
  }
}
