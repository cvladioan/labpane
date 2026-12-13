// Content audit: every item of every module (hand-written + fixed bank), plus flashcards and readings.
// Usage: npx tsx src/tools/audit.ts [--verbose]
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { loadCourse } from '../practice/course.js';
import { checkAnswer } from '../practice/check.js';
import type { PracticeItem } from '../practice/types.js';

const verbose = process.argv.includes('--verbose');
const strict = process.argv.includes('--strict');
const course = loadCourse('ccna');
if (!course) throw new Error('no course');
const root = path.resolve('content', 'ccna');
const norm = (s: string) => s.toLowerCase().replace(/[`*_]/g, '').replace(/\s+/g, ' ').trim();
const grams = (s: string) => { const t = norm(s); const g = new Set<string>(); for (let i = 0; i < t.length - 2; i++) g.add(t.slice(i, i + 3)); return g; };
const jac = (a: Set<string>, b: Set<string>) => { let n = 0; for (const x of a) if (b.has(x)) n++; return n / (a.size + b.size - n || 1); };

const issues: string[] = [];
const add = (m: string, id: string, what: string) => issues.push(`${m}/${id}: ${what}`);
let total = 0;
const rows: string[] = [];
for (const ch of course.chapters) for (const m of ch.modules) {
  const items = m.items as (PracticeItem & { level?: number; explain?: string })[];
  total += items.length;
  const lv = [0, 0, 0, 0, 0];
  const types: Record<string, number> = {};
  for (const it of items) {
    lv[it.level ?? 0]++;
    types[it.type] = (types[it.type] ?? 0) + 1;
    if (!it.level) add(m.id, it.id, 'no level');
    if (/\btodo\b|lorem|\?\?\?/i.test(JSON.stringify(it)) || /undefined|NaN/.test(JSON.stringify(it))) add(m.id, it.id, 'placeholder text');
    if (it.type === 'mcq') {
      const o = it.options ?? [];
      if (new Set(o.map(norm)).size !== o.length) add(m.id, it.id, 'duplicate options');
      if (o.length < 3) add(m.id, it.id, 'fewer than 3 options');
      const right = o[it.answer as number] ?? '';
      const longest = Math.max(...o.filter((_, i) => i !== it.answer).map((x) => x.length));
      if (o.length <= 4 && right.length > 21 && right.length > 1.5 * longest) add(m.id, it.id, `right answer much longer than distractors (${right.length} vs ${longest})`);
      if (o.some((x) => /all of the above|none of the above/i.test(x))) add(m.id, it.id, 'all/none of the above');
      if (!it.explain) add(m.id, it.id, 'mcq without explanation');
    } else if (it.type === 'short') {
      const ans = (Array.isArray(it.answer) ? it.answer : [it.answer]).map(String);
      for (const a of ans) if (!checkAnswer(it, a)?.correct) add(m.id, it.id, `grader rejects its own answer "${a}"`);
      if (!it.explain) add(m.id, it.id, 'short without explanation');
    } else if (it.type === 'lab') {
      for (const c of it.checks ?? []) { try { new RegExp(c.expect); } catch { add(m.id, it.id, `bad regex ${c.expect}`); } }
      if (!it.checks?.length) add(m.id, it.id, 'lab without checks');
    } else if (it.type === 'free') {
      if (!it.rubric || it.rubric.length < 30) add(m.id, it.id, 'thin rubric');
    }
  }
  // near duplicates inside the module
  const g = items.map((i) => grams(i.prompt));
  for (let a = 0; a < items.length; a++) for (let b = a + 1; b < items.length; b++) {
    if (items[a].prompt.length > 160 && items[b].prompt.length > 160) continue; // long scenario prompts share boilerplate
    const sa = (items[a] as { source?: string }).source, sb = (items[b] as { source?: string }).source;
    if (sa && sa === sb && norm(items[a].prompt) !== norm(items[b].prompt)) continue; // same template, different values
    const s = jac(g[a], g[b]);
    if (s > 0.88) add(m.id, `${items[a].id}~${items[b].id}`, `near-duplicate prompts (${s.toFixed(2)})`);
  }
  if (!existsSync(path.join(root, 'reading', `${m.id}.md`))) add(m.id, '-', 'no reading');
  if (!existsSync(path.join(root, 'flashcards', `${m.id}.txt`))) add(m.id, '-', 'no flashcards');
  rows.push(`${m.id.padEnd(22)} ${String(items.length).padStart(4)}  L1-4 ${lv.slice(1).join('/')}  ${Object.entries(types).map(([k, v]) => `${k} ${v}`).join(', ')}${m.optional ? '  (optional)' : ''}`);
}
for (const f of readdirSync(path.join(root, 'flashcards'))) {
  readFileSync(path.join(root, 'flashcards', f), 'utf8').split('\n').forEach((l, i) => {
    if (l.trim() && !l.startsWith('#') && !/^.+ :: .+$/.test(l)) issues.push(`flashcards/${f}:${i + 1}: bad line`);
  });
}
// ---- Question redesign rules (deep understanding), per core module ----
const RULES = { mcqShare: 0.25, templateCap: 15, varietyCap: 30, handShare: 0.4, l1Max: 0.2, l4Min: 0.15, shapes: 4 };
/** Templates whose numbers really change the work each time: repetition on them is drill, not filler, so they may go higher. */
const VARIETY = new Set(['binary-octet', 'mask-prefix', 'and-network', 'subnet-facts', 'which-subnet', 'hosts-to-prefix', 'vlsm-plan', 'local-or-remote',
  'ipv6-compress', 'eui64', 'ipv6-type', 'stp-cost', 'stp-root', 'longest-match', 'ospf-cost', 'ospf-rid', 'ospf-dr', 'wildcard-match', 'acl-match', 'nat-terms', 'packet-walk', 'mac-forward', 'mac-learn', 'trunk-pass']);
/** The first module a template may appear in: nothing is tested before it is taught. */
const TEMPLATE_HOME: Record<string, string> = {
  'binary-octet': 'ch02-binary', 'mask-prefix': 'ch02-binary', 'subnet-facts': 'ch02-subnet-facts', 'which-subnet': 'ch02-subnet-facts',
  'hosts-to-prefix': 'ch02-vlsm', 'local-or-remote': 'ch02-subnet-facts', 'ts-host-config': 'ch02-troubleshoot',
  'ipv6-compress': 'ch03-format', 'ipv6-type': 'ch03-types', 'eui64': 'ch03-slaac', 'ts-ipv6': 'ch03-slaac',
  'mac-forward': 'ch04-access', 'trunk-pass': 'ch04-trunks', 'ts-vlan-trunk': 'ch04-trunks', 'etherchannel-modes': 'ch04-etherchannel',
  'etherchannel-summary': 'ch04-etherchannel', 'cdp-lldp-read': 'ch04-etherchannel', 'ts-etherchannel': 'ch04-etherchannel',
  'stp-root': 'ch05-election', 'stp-cost': 'ch05-election', 'ts-stp': 'ch05-rstp', 'stp-guard': 'ch05-edge',
  'longest-match': 'ch06-table', 'admin-distance': 'ch06-table', 'ts-routing': 'ch06-path',
  'ospf-cost': 'ch07-concepts', 'ospf-rid': 'ch07-rid-dr', 'ospf-dr': 'ch07-rid-dr', 'ts-ospf-neighbor': 'ch07-config',
  'ts-dhcp': 'ch08-dhcp-dns', 'nat-terms': 'ch08-nat', 'nat-config': 'ch08-nat', 'ts-nat': 'ch08-nat', 'fhrp-active': 'ch08-fhrp',
  'fhrp-standby': 'ch08-fhrp', 'ts-fhrp': 'ch08-fhrp', 'ts-ops': 'ch08-ops',
  'acl-match': 'ch09-acl', 'wildcard-match': 'ch09-acl', 'ts-acl': 'ch09-acl', 'port-security': 'ch09-l2sec', 'dhcp-snoop-dai': 'ch09-l2sec',
  'ts-errdisable': 'ch09-l2sec', 'ts-device-access': 'ch09-access',
  'ts-wireless': 'ch10-rf', 'wlan-security': 'ch10-security', 'json-read': 'ch11-sdn', 'ts-api': 'ch11-sdn',
  'interface-errors': 'ch01-interfaces', 'autoneg-result': 'ch01-interfaces', 'virt-scenario': 'ch01-virtualization',
  'lab-static-loopback': 'ch06-static', 'lab-floating-static': 'ch06-static', 'lab-default-route': 'ch06-static', 'lab-interface-shut': 'ch06-table',
  'arp-process': 'ch01-arp', 'and-network': 'ch02-binary', 'stp-roles': 'ch05-election', 'svi-state': 'ch04-intervlan', 'vlsm-plan': 'ch02-vlsm', 'mac-learn': 'ch01-switching', 'packet-walk': 'ch06-path', 'capture-read': 'ch01-tcpudp', 'traceroute-read': 'ch06-tools', 'dhcp-walk': 'ch08-dhcp-dns', 'ipsec-packet': 'ch09-vpn',
  'dns-fault': 'ch08-dhcp-dns', 'ospfv3-fault': 'ch07-ospfv3', 'wlan-auth-fault': 'ch10-security', 'agent-workflow': 'ch11-ai', 'prompt-quality': 'ch11-ai',
  'lab-ospf-rid': 'ch07-rid-dr', 'lab-ospf-advertise': 'ch07-config', 'lab-ospf-cost': 'ch07-config', 'lab-ospf-passive': 'ch07-config',
};
/** Pure recall: flashcards now, not questions. */
const RETIRED = new Set(['port-numbers', 'admin-distance', 'syslog-severity', 'rest-api', 'wifi-channels', 'ai-ops', 'qos-ntp']);
/** The thinking each template asks for (hand-written items carry their own shape). */
export const TEMPLATE_SHAPE: Record<string, string> = {};
for (const t of ['binary-octet', 'mask-prefix', 'subnet-facts', 'hosts-to-prefix', 'ipv6-compress', 'eui64', 'stp-cost', 'ospf-cost', 'wildcard-match', 'which-subnet', 'ipv6-type']) TEMPLATE_SHAPE[t] = 'recall';
for (const t of ['local-or-remote', 'mac-forward', 'trunk-pass', 'longest-match', 'acl-match', 'etherchannel-modes', 'stp-root', 'ospf-rid', 'ospf-dr', 'fhrp-active', 'port-security', 'stp-guard', 'autoneg-result', 'dhcp-snoop-dai', 'virt-scenario', 'wlan-security']) TEMPLATE_SHAPE[t] = 'predict';
for (const t of ['interface-errors', 'etherchannel-summary', 'cdp-lldp-read', 'nat-terms', 'json-read', 'fhrp-standby', 'nat-config']) TEMPLATE_SHAPE[t] = 'explain';
for (const t of Object.keys(TEMPLATE_HOME)) if (t.startsWith('ts-')) TEMPLATE_SHAPE[t] = 'diagnose';
Object.assign(TEMPLATE_SHAPE, { 'stp-roles': 'predict', 'svi-state': 'predict', 'vlsm-plan': 'build', 'and-network': 'explain', 'arp-process': 'predict', 'mac-learn': 'predict', 'packet-walk': 'predict', 'capture-read': 'explain', 'traceroute-read': 'explain', 'dhcp-walk': 'order', 'ipsec-packet': 'predict', 'dns-fault': 'diagnose', 'ospfv3-fault': 'diagnose', 'wlan-auth-fault': 'diagnose', 'agent-workflow': 'order', 'prompt-quality': 'compare' });
for (const t of Object.keys(TEMPLATE_HOME)) if (t.startsWith('lab-')) TEMPLATE_SHAPE[t] = 'build';
const shapeOf = (it: PracticeItem) => it.shape ?? (it.source ? TEMPLATE_SHAPE[it.source] : undefined) ?? (it.type === 'lab' ? 'build' : it.type === 'free' ? 'teach' : 'recall');

const order = course.chapters.flatMap((c) => c.modules.map((m) => m.id));
const redesign: string[] = [];
const rx = (m: string, what: string) => redesign.push(`${m}: ${what}`);
const headings = (md: string) => new Set([...md.matchAll(/^#{2,4}\s+(.+)$/gm)].map((x) => x[1].trim().toLowerCase()));
for (const ch of course.chapters) for (const m of ch.modules) {
  if (m.optional) continue;
  const items = m.items;
  const n = items.length || 1;
  const mixed = m.id.startsWith('ch12-');
  const single = items.filter((i) => i.type === 'mcq').length;
  if (single / n > RULES.mcqShare) rx(m.id, `single-answer MCQ ${Math.round((100 * single) / n)}% > ${RULES.mcqShare * 100}%`);
  const bySrc: Record<string, number> = {};
  for (const i of items) if (i.source) bySrc[i.source] = (bySrc[i.source] ?? 0) + 1;
  for (const [src, k] of Object.entries(bySrc)) {
    const cap = VARIETY.has(src) ? RULES.varietyCap : RULES.templateCap;
    if (k > cap) rx(m.id, `template ${src} ${k} > ${cap}`);
    if (RETIRED.has(src)) rx(m.id, `retired template ${src} (${k})`);
    const home = TEMPLATE_HOME[src];
    if (!mixed && home && order.indexOf(home) > order.indexOf(m.id)) rx(m.id, `template ${src} is taught later (${home})`);
  }
  const hand = items.filter((i) => !i.source).length;
  if (hand / n < RULES.handShare) rx(m.id, `hand-written ${Math.round((100 * hand) / n)}% < ${RULES.handShare * 100}%`);
  const lv = [0, 0, 0, 0, 0];
  for (const i of items) lv[i.level ?? 2]++;
  if (lv[1] / n > RULES.l1Max) rx(m.id, `level 1 ${Math.round((100 * lv[1]) / n)}% > ${RULES.l1Max * 100}%`);
  if (lv[4] / n < RULES.l4Min) rx(m.id, `level 4 ${Math.round((100 * lv[4]) / n)}% < ${RULES.l4Min * 100}%`);
  const shapes = new Set(items.map(shapeOf));
  if (shapes.size < RULES.shapes) rx(m.id, `only ${shapes.size} shapes (${[...shapes].join(', ')})`);
  const lesson = headings(m.reading ?? '');
  let noWhy = 0, thinWhy = 0, noNotes = 0, badRead = 0;
  for (const it of items) {
    if (it.type === 'lab' || it.type === 'free') continue;
    const why = (it.explain ?? '').trim();
    if (!why) noWhy++;
    else {
      const right = it.type === 'mcq' ? it.options![it.answer as number] : it.type === 'short' ? String([it.answer].flat()[0]) : '';
      if (why.length < 40 || (right && norm(why).replace(/[.]/g, '') === norm(right).replace(/[.]/g, ''))) thinWhy++;
    }
    if (!it.source && (it.type === 'mcq' || it.type === 'multi')) {
      const right = new Set([it.answer].flat().map(Number));
      if (!it.notes || it.options!.some((_, k) => !right.has(k) && !it.notes![k]?.trim())) noNotes++;
    }
    if (it.read && !lesson.has(it.read.trim().toLowerCase())) badRead++;
  }
  if (noWhy) rx(m.id, `${noWhy} items without a reason`);
  if (thinWhy) rx(m.id, `${thinWhy} reasons that only repeat the answer`);
  if (noNotes) rx(m.id, `${noNotes} hand-written MCQ/multi without per-option notes`);
  if (badRead) rx(m.id, `${badRead} lesson links to a missing heading`);
}

console.log(rows.join('\n'));
console.log(`\n${total} items in ${rows.length} modules; ${issues.length} issues`);
const byKind: Record<string, number> = {};
for (const s of issues) { const k = s.replace(/^[^:]+: /, '').replace(/\(.*\)|".*"/g, '').trim(); byKind[k] = (byKind[k] ?? 0) + 1; }
console.log(byKind);
if (verbose) console.log(issues.join('\n'));
const failing = new Set(redesign.map((r) => r.split(':')[0]));
console.log(`\nRedesign rules: ${redesign.length} problems in ${failing.size} modules`);
if (verbose || strict) console.log(redesign.join('\n'));
if (strict && redesign.length) process.exit(1);
