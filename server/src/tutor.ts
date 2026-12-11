import { query, tool, createSdkMcpServer } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { readFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import * as store from './db.js';
import { builtinTopologies, ccnaReference } from './topologies.js';
import { systemPrompt } from './prompt.js';
import { schedule, accuracy, isDue } from './review.js';
import { runMockTurn } from './mock.js';
import type { PaneState, ServerEvent, Topology, TopoNode, TopoLink } from './types.js';

const contentDir = process.env.LABPANE_CONTENT ?? path.resolve('content');

// Claude Code runs here. It has no file tools, so this only holds its scratch state.
const workDir = process.env.LABPANE_WORKDIR ?? path.join(process.env.LABPANE_DATA ?? path.resolve('data'), 'work');
mkdirSync(workDir, { recursive: true });

type Emit = (ev: ServerEvent) => void;

const ok = (text: string) => ({ content: [{ type: 'text' as const, text }] });
const fail = (text: string) => ({ content: [{ type: 'text' as const, text }], isError: true });

const nodeKind = z.enum(['router', 'switch', 'l3switch', 'pc', 'server', 'cloud', 'firewall', 'ap', 'phone']);
const ifaceSchema = z.object({
  name: z.string(),
  ip: z.string().optional(),
  mac: z.string().optional(),
  vlan: z.string().optional(),
  ipv6: z.string().optional(),
  note: z.string().optional(),
});
const badgeSchema = z.object({ text: z.string(), layer: z.enum(['l2', 'l3']).describe('l2 = shows in the VLAN/STP view, l3 = in the IP/routing view') });
const showSchema = z.object({ command: z.string().describe('e.g. "show ip route"'), output: z.string().describe('Realistic Cisco IOS output, as the device would print it') });
const nodeSchema = z.object({
  id: z.string().describe('Short unique name, e.g. "R3"'),
  kind: nodeKind,
  label: z.string().optional(),
  x: z.number().describe('Canvas x (reference lab spans roughly 0-1100)'),
  y: z.number().describe('Canvas y (reference lab spans roughly 0-450)'),
  interfaces: z.array(ifaceSchema).optional(),
  note: z.string().optional(),
  badges: z.array(badgeSchema).optional().describe('State markers, e.g. {text:"STP root VLAN 10",layer:"l2"}, {text:"DR",layer:"l3"}'),
  show: z.array(showSchema).optional(),
});
const linkSchema = z.object({
  id: z.string(),
  a: z.string(),
  aIf: z.string().optional(),
  b: z.string(),
  bIf: z.string().optional(),
  label: z.string().optional(),
  style: z.enum(['solid', 'dashed']).optional(),
  badges: z.array(badgeSchema).optional().describe('e.g. {text:"OSPF FULL",layer:"l3"}'),
  blocked: z.array(z.object({ end: z.enum(['a', 'b']), note: z.string().optional() })).optional().describe('STP blocking port at end a or b, e.g. {end:"b",note:"BLK VLAN 10"}'),
});
const headersSchema = z.object({
  l2: z.object({ srcMac: z.string().optional(), dstMac: z.string().optional(), vlan: z.string().optional(), etherType: z.string().optional() }).optional(),
  l3: z.object({ srcIp: z.string().optional(), dstIp: z.string().optional(), ttl: z.number().optional(), proto: z.string().optional(), dscp: z.string().optional() }).optional(),
  l4: z.object({ srcPort: z.union([z.string(), z.number()]).optional(), dstPort: z.union([z.string(), z.number()]).optional(), flags: z.string().optional() }).optional(),
  payload: z.string().optional(),
});

/** Builds the tutor's tools, bound to one session. Every pane change is saved and pushed to the browser. */
function tutorTools(sessionId: string, track: string, emit: Emit) {
  const update = (fn: (p: PaneState) => void) => {
    const pane = store.getPane(sessionId);
    fn(pane);
    store.savePane(sessionId, pane);
    emit({ type: 'pane', pane });
    return pane;
  };
  const note = (name: string, summary: string) => emit({ type: 'tool', name, summary });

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
      'Show a topology in the Topology tab. Omit everything to load the CCNA reference lab. Pass `id` for a built-in topology or `topology` for a custom one. Returns the topology (node ids, interfaces, link ids) so you can reference it.',
      {
        id: z.string().optional().describe(`Built-in topology id. Available: ${Object.keys(builtinTopologies).join(', ')}`),
        topology: z.object({ id: z.string(), title: z.string(), nodes: z.array(nodeSchema), links: z.array(linkSchema), notes: z.string().optional() }).optional(),
      },
      async ({ id, topology }) => {
        const topo: Topology | undefined = topology ?? (id ? builtinTopologies[id] : ccnaReference);
        if (!topo) return fail(`Unknown topology id "${id}".`);
        update((p) => {
          p.topology = structuredClone(topo);
          p.trace = undefined;
          p.highlight = undefined;
          p.activeTab = 'topology';
        });
        note('show_topology', topo.title);
        return ok(JSON.stringify(topo));
      },
    ),
    tool(
      'edit_topology',
      'Change the current topology: add, update or remove devices and links. Keep existing names and addresses stable.',
      {
        addNodes: z.array(nodeSchema).optional(),
        updateNodes: z.array(nodeSchema.partial().extend({ id: z.string() })).optional().describe('Merge fields into existing nodes (interfaces replaces the list)'),
        removeNodes: z.array(z.string()).optional(),
        addLinks: z.array(linkSchema).optional(),
        removeLinks: z.array(z.string()).optional(),
        updateLinks: z.array(linkSchema.partial().extend({ id: z.string() })).optional().describe('Merge fields into existing links (badges, blocked, label, style)'),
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
        for (const u of args.updateLinks ?? []) {
          const l = t.links.find((x) => x.id === u.id);
          if (l) Object.assign(l, u);
        }
        const ids = new Set(t.nodes.map((n) => n.id));
        for (const l of args.addLinks ?? []) {
          if (!ids.has(l.a) || !ids.has(l.b)) return fail(`Link ${l.id} references a missing node.`);
          t.links = t.links.filter((x) => x.id !== l.id);
          t.links.push(l as TopoLink);
        }
        update((p) => {
          p.topology = t;
          p.activeTab = 'topology';
        });
        note('edit_topology', 'Topology updated');
        return ok(`Topology now has nodes: ${t.nodes.map((n) => n.id).join(', ')}; links: ${t.links.map((l) => l.id).join(', ')}`);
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
          p.activeTab = 'topology';
        });
        note('highlight', caption ?? [...nodes, ...links].join(', '));
        return ok('Highlighted.');
      },
    ),
    tool(
      'trace_packet',
      'Animate a packet/frame hop by hop on the current topology with a header inspector. Each hop is one decision point. Give the headers as they are AT that hop (as the frame leaves on `link`). The learner steps through it.',
      {
        title: z.string().describe('e.g. "PC1 pings PC3: ARP request"'),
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
              learned: z
                .array(z.object({ table: z.string(), entry: z.string() }))
                .optional()
                .describe('Table entries the device at `at` adds or refreshes at this hop, e.g. {table:"MAC table",entry:"0000.0a00.0011 Fa0/1 vlan 10"}, {table:"ARP cache",entry:"192.168.10.11 0000.0a00.0011"}. The pane shows each device\'s tables filling up as the learner steps.'),
              note: z.string().optional(),
            }),
          )
          .min(1),
      },
      async ({ title, hops }) => {
        const pane = store.getPane(sessionId);
        const err = checkIds(pane.topology, hops.map((h) => h.at), hops.flatMap((h) => (h.link ? [h.link] : [])));
        if (err) return fail(err);
        update((p) => {
          p.trace = { id: randomUUID(), title, hops };
          p.activeTab = 'topology';
        });
        note('trace_packet', `${title} (${hops.length} hops)`);
        return ok(`Trace shown with ${hops.length} hops. The learner can step through it.`);
      },
    ),
    tool(
      'show_diagram',
      'Show a mermaid diagram in the Diagrams tab (sequenceDiagram, stateDiagram-v2, flowchart, etc.). Replaces a diagram with the same title.',
      { title: z.string(), mermaid: z.string().describe('Mermaid source, no code fences') },
      async ({ title, mermaid }) => {
        const src = mermaid.replace(/^```(?:mermaid)?\s*|```\s*$/g, '').trim();
        update((p) => {
          const existing = p.diagrams.find((d) => d.title === title);
          const id = existing?.id ?? randomUUID();
          p.diagrams = [...p.diagrams.filter((d) => d.title !== title), { id, title, mermaid: src }].slice(-12);
          p.activeDiagram = id;
          p.activeTab = 'diagrams';
        });
        note('show_diagram', title);
        return ok('Diagram shown.');
      },
    ),
    tool(
      'ask_question',
      'Pin a question in a card at the bottom of the pane, visible on every tab, so the learner can look at the topology or diagram while answering. The answer arrives as the learner\'s next chat message. Use for probes and practice.',
      {
        prompt: z.string().describe('The question, markdown allowed (show output in code blocks)'),
        kind: z.enum(['mcq', 'free', 'cli']).describe('mcq = pick one option, free = explain, cli = type IOS/shell commands'),
        options: z.array(z.string()).optional(),
        hints: z.array(z.string()).max(4).optional().describe('A hint ladder, smallest nudge first, never the answer itself. The learner opens them one by one; you are told how many they opened.'),
      },
      async ({ prompt, kind, options, hints }) => {
        update((p) => {
          p.question = { id: randomUUID(), prompt, kind, options, hints };
        });
        note('ask_question', prompt.slice(0, 80));
        return ok('Question pinned. Wait for the learner\'s answer.');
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
      'Record what the learner understands, across sessions. Use stable kebab-case ids (e.g. "arp-resolution", "8021q-tagging"). Prereqs are other concept ids. Pass `outcome` whenever the learner answered a question on that concept: it schedules the next spaced review (correct moves it out 1→3→7→21→60 days, partial holds, wrong resets to 1 day).',
      {
        concepts: z.array(
          z.object({
            id: z.string(),
            name: z.string(),
            status: z.enum(['unknown', 'shaky', 'solid']),
            evidence: z.string().describe('What the learner said or did that shows this, one sentence'),
            prereqs: z.array(z.string()).optional(),
            outcome: z.enum(['correct', 'partial', 'wrong']).optional().describe('Grade of the answer just given (count a hint-assisted answer as partial)'),
          }),
        ),
      },
      async ({ concepts }) => {
        const lines: string[] = [];
        for (const c of concepts) {
          store.upsertConcept({ ...c, track, prereqs: c.prereqs ?? [] });
          const cur = store.getConcept(c.id)!;
          if (c.outcome) {
            const next = schedule(cur, c.outcome);
            store.saveReview(c.id, next);
            const acc = accuracy(next.recent)!;
            lines.push(`${c.id}: next review in ${next.intervalDays}d, recent accuracy ${Math.round(acc * 100)}%`);
          } else if (!cur.dueAt) {
            store.saveReview(c.id, { ...cur, dueAt: new Date(Date.now() + 86_400_000).toISOString() });
          }
        }
        emit({ type: 'concepts', concepts: store.listConcepts(track) });
        note('record_understanding', concepts.map((c) => `${c.name}: ${c.status}${c.outcome ? ` (${c.outcome})` : ''}`).join(', '));
        return ok(lines.length ? `Recorded. ${lines.join('; ')}` : 'Recorded.');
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
      'set_view',
      'Switch the topology view. physical = devices and cabling only. l2 = VLAN/trunk colouring, STP blocked ports and l2 badges (root bridge). l3 = IP addresses on interfaces, subnets and l3 badges (OSPF neighbours, DR/BDR, HSRP). Keep state hidden (physical) while you want the learner to predict it.',
      { view: z.enum(['physical', 'l2', 'l3']) },
      async ({ view }) => {
        update((p) => {
          p.view = view;
          p.activeTab = 'topology';
        });
        note('set_view', view);
        return ok(`View: ${view}.`);
      },
    ),
    tool(
      'set_device_output',
      'Attach simulated CLI output to a device (e.g. show ip route, show mac address-table, show spanning-tree vlan 10, show ip ospf neighbor, show interfaces trunk, show ip nat translations, show access-lists, show running-config | section ...). The learner sees it by clicking the device. Replaces output with the same command. Keep it consistent with the topology and with any active fault.',
      { device: z.string(), outputs: z.array(showSchema).min(1), clear: z.boolean().optional().describe('Remove the device\'s other outputs first') },
      async ({ device, outputs, clear }) => {
        const pane = store.getPane(sessionId);
        const err = checkIds(pane.topology, [device], []);
        if (err) return fail(err);
        update((p) => {
          const n = p.topology!.nodes.find((x) => x.id === device)!;
          const keep = clear ? [] : (n.show ?? []).filter((s) => !outputs.some((o) => o.command === s.command));
          n.show = [...keep, ...outputs];
        });
        note('set_device_output', `${device}: ${outputs.map((o) => o.command).join(', ')}`);
        return ok(`${device} now has: ${outputs.map((o) => o.command).join(', ')}. The learner can click ${device} to read it.`);
      },
    ),
    tool(
      'start_scenario',
      'Start a break-fix exercise on the current topology. The fault is kept secret from the learner (stored server-side, reminded to you every turn). Before calling, plant the fault\'s evidence: set_device_output on the affected devices so their show output reflects the broken state. The learner sees only the title and symptom.',
      {
        title: z.string().describe('e.g. "PC1 cannot reach SRV1"'),
        symptom: z.string().describe('The ticket as a user would report it, no hints at the cause'),
        fault: z.string().describe('SECRET: the exact misconfiguration, e.g. "SW1 Gi0/2 trunk allows VLANs 10,99 only (VLAN 20 pruned)"'),
        fix: z.string().describe('SECRET: the commands that fix it'),
        concepts: z.array(z.string()).describe('Concept ids this exercises'),
      },
      async ({ title, symptom, fault, fix, concepts }) => {
        if (!store.getPane(sessionId).topology) return fail('No topology is loaded. Call show_topology first.');
        const id = randomUUID();
        store.setSecret(sessionId, { id, fault, fix, concepts, hints: 0 });
        update((p) => {
          p.scenario = { id, title, symptom, status: 'open' };
          p.question = undefined;
          p.trace = undefined;
          p.highlight = undefined;
          p.activeTab = 'topology';
        });
        note('start_scenario', title);
        return ok('Scenario started. Let the learner drive: they ask for show output or traces, you supply them consistent with the fault. Do not confirm or deny guesses before they name a specific device + misconfiguration.');
      },
    ),
    tool(
      'end_scenario',
      'End the break-fix exercise: solved (learner named the fault and a working fix) or revealed (gave up / you showed it). The fault and fix become visible in the pane. Then record_understanding for the scenario\'s concepts with an outcome.',
      { result: z.enum(['solved', 'revealed']) },
      async ({ result }) => {
        const secret = store.getSecret(sessionId);
        const pane = store.getPane(sessionId);
        if (!secret || !pane.scenario) return fail('No scenario is running.');
        store.setSecret(sessionId, undefined);
        update((p) => {
          p.scenario = { ...p.scenario!, status: result, fault: secret.fault, fix: secret.fix };
        });
        note('end_scenario', `${pane.scenario.title}: ${result}`);
        return ok(`Ended (${result}). Concepts to record: ${secret.concepts.join(', ')}.`);
      },
    ),
    tool(
      'focus_tab',
      'Switch the pane to a tab. progress shows the learner\'s concept map.',
      { tab: z.enum(['topology', 'diagrams', 'progress']) },
      async ({ tab }) => {
        update((p) => {
          p.activeTab = tab;
        });
        return ok(`Showing ${tab}.`);
      },
    ),
  ];
}

const TOOL_NAMES = [
  'show_topology', 'edit_topology', 'highlight', 'trace_packet', 'show_diagram', 'ask_question', 'clear_question', 'set_plan',
  'record_understanding', 'get_reference', 'focus_tab', 'set_view', 'set_device_output', 'start_scenario', 'end_scenario',
];

const pct = (x: number | undefined) => (x === undefined ? 'no answers yet' : `${Math.round(x * 100)}%`);

/** The learner model for the prompt: status, evidence, recent accuracy, and what is due for review. */
export function describeLearner(track: string, now = Date.now()) {
  const cs = store.listConcepts(track);
  if (!cs.length) return '';
  const lines = cs.map((c) => {
    const due = c.dueAt ? (isDue(c, now) ? `DUE (since ${c.dueAt.slice(0, 10)})` : `next review ${c.dueAt.slice(0, 10)}`) : 'not scheduled';
    return `- ${c.name} [${c.id}]: ${c.status}; recent accuracy ${pct(accuracy(c.recent))} over ${c.recent.length}; ${due}${c.evidence ? `; evidence: ${c.evidence}` : ''}`;
  });
  const dueList = cs.filter((c) => isDue(c, now)).sort((a, b) => a.dueAt!.localeCompare(b.dueAt!));
  const overall = accuracy(cs.flatMap((c) => c.recent));
  return [
    ...lines,
    '',
    `Overall recent accuracy: ${pct(overall)} (target 70-85%).`,
    dueList.length ? `Due for spaced review now (oldest first): ${dueList.map((c) => c.id).join(', ')}` : 'Nothing is due for review.',
  ].join('\n');
}

function describeScenario(sessionId: string) {
  const secret = store.getSecret(sessionId);
  const sc = store.getPane(sessionId).scenario;
  if (!secret || !sc || sc.status !== 'open') return '';
  return `"${sc.title}" (symptom: ${sc.symptom}). SECRET fault: ${secret.fault}. SECRET fix: ${secret.fix}. Concepts: ${secret.concepts.join(', ')}. Never reveal these unless the learner gives up; then call end_scenario with "revealed".`;
}

const running = new Map<string, AbortController>();

export function isRunning(sessionId: string) {
  return running.has(sessionId);
}

export function stopTurn(sessionId: string) {
  running.get(sessionId)?.abort();
}

/** Runs one learner turn through Claude Code and streams the result. */
export async function runTurn(sessionId: string, userText: string, emit: Emit, hintsUsed = 0) {
  const session = store.getSession(sessionId);
  if (!session) throw new Error('No such session');
  if (running.has(sessionId)) throw new Error('A reply is already in progress');

  const abort = new AbortController();
  running.set(sessionId, abort);
  store.addMessage(sessionId, 'user', userText);
  emit({ type: 'turn_start' });

  const pane = store.getPane(sessionId);
  const plan = pane.plan ? `${pane.plan.goal}\n${pane.plan.steps.map((s) => `- [${s.status}] ${s.title}`).join('\n')}` : '';
  const q0 = pane.question;
  // The learner's own words go to the chat log; the tutor also learns how many pinned hints they opened.
  const prompt = hintsUsed > 0 && q0?.hints?.length ? `${userText}\n\n[Labpane: the learner opened ${Math.min(hintsUsed, q0.hints.length)} of ${q0.hints.length} hints on the pinned question before answering.]` : userText;
  const tools = tutorTools(sessionId, session.track, emit);
  const server = createSdkMcpServer({ name: 'tutor', version: '1.0.0', tools });

  let text = '';
  let error: string | undefined;
  try {
    if (process.env.LABPANE_MOCK) {
      await runMockTurn(tools as any, userText, (t) => {
        text += t;
        emit({ type: 'text_delta', text: t });
      });
      return;
    }
    const q = query({
      prompt,
      options: {
        systemPrompt: systemPrompt(session.track, describeLearner(session.track), plan, describeScenario(sessionId)),
        mcpServers: { tutor: server },
        tools: [], // no built-in Claude Code tools (no shell, no file access): only the tutor tools
        allowedTools: TOOL_NAMES.map((n) => `mcp__tutor__${n}`),
        permissionMode: 'dontAsk',
        settingSources: [],
        includePartialMessages: true,
        resume: session.claude_session_id ?? undefined,
        model: process.env.LABPANE_MODEL || undefined,
        effort: (process.env.LABPANE_EFFORT as any) || undefined,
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
    if (text) store.addMessage(sessionId, 'assistant', text);
    emit({ type: 'assistant_done', text });
    emit({ type: 'turn_end', error });
  }
}
