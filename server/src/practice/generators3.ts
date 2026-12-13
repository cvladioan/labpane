// Question redesign (2026-12): ten templates that ask for reasoning, not recall.
// Each builds one exhibit and two or three steps (predict, explain, diagnose, order, fix),
// and every wrong option carries a note saying what that choice would mean.
import type { Rng } from './rng.js';
import type { PracticeItem } from './types.js';

type Item = Omit<PracticeItem, 'id'>;
type Part = Partial<PracticeItem>;
const block = (s: string) => '```\n' + s + '\n```';
const macOf = (r: Rng) => Array.from({ length: 3 }, () => r.int(0, 0xffff).toString(16).padStart(4, '0')).join('.');

/** Single-answer step: first pair is the right one; every other pair is [option, note]. */
function one(r: Rng, prompt: string, right: string, wrong: [string, string][], explain: string): Part {
  const all = r.shuffle([[right, ''] as [string, string], ...wrong]);
  return { type: 'mcq', prompt, options: all.map((x) => x[0]), notes: all.map((x) => x[1]), answer: all.findIndex((x) => x[0] === right), explain };
}
/** "Choose N": rights and [wrong, note] pairs. */
function some(r: Rng, prompt: string, rights: string[], wrong: [string, string][], explain: string): Part {
  const all = r.shuffle([...rights.map((x) => [x, ''] as [string, string]), ...wrong]);
  return { type: 'multi', prompt, options: all.map((x) => x[0]), notes: all.map((x) => x[1]), answer: all.map((x, i) => (rights.includes(x[0]) ? i : -1)).filter((i) => i >= 0), explain };
}
const order = (prompt: string, steps: string[], explain: string): Part => ({ type: 'order', prompt, steps, explain });
const short = (prompt: string, kind: PracticeItem['kind'], answer: string[], explain: string): Part => ({ type: 'short', kind, prompt, answer, explain });
/** One exhibit, several steps. */
const chain = (exhibit: string, parts: Part[], o: { level: number; shape: PracticeItem['shape']; concept: string; tags: string[] }): Item =>
  ({ ...(parts[0] as Item), prompt: exhibit, parts, ...o }) as Item;

export const generators3: Record<string, { title: string; gen: (r: Rng) => Item }> = {
  // ch02-binary: AND an address with its mask, octet by octet
  'and-network': {
    title: 'Find the network address by ANDing',
    gen: (r) => {
      const p = r.pick([17, 18, 19, 20, 21, 22, 23, 25, 26, 27, 28, 29, 30]);
      const k = Math.floor(p / 8); // 0-based interesting octet
      const ip = [10 + r.int(0, 180), r.int(0, 255), r.int(0, 255), r.int(1, 254)];
      const mask = [0, 1, 2, 3].map((i) => (i < k ? 255 : i > k ? 0 : 256 - 2 ** (8 - (p - 8 * k))));
      const net = ip.map((o, i) => o & mask[i]);
      const bin = (n: number) => n.toString(2).padStart(8, '0');
      const ord = ['first', 'second', 'third', 'fourth'][k];
      return chain(`Host **${ip.join('.')}/${p}** (mask ${mask.join('.')}).`, [
        short(`Write the ${ord} octet of the address (${ip[k]}) in binary.`, 'text', [bin(ip[k])], `${ip[k]} = ${bin(ip[k])}. The ${ord} octet is the interesting one because the mask there is ${mask[k]}, neither 255 nor 0.`),
        short(`AND it with the mask octet ${mask[k]} (${bin(mask[k])}). What decimal value do you get?`, 'number', [String(net[k])], `${bin(ip[k])} AND ${bin(mask[k])} = ${bin(net[k])} = ${net[k]}. A 1 survives only where both have a 1, so the host bits on the right become 0.`),
        short('So what is the network address?', 'ip', [net.join('.')], `Octets under 255 copy over, octets under 0 become 0, and the interesting octet is ${net[k]}: ${net.join('.')}/${p}.`),
      ], { level: 3, shape: 'explain', concept: 'and-network', tags: ['subnetting'] });
    },
  },
  // ch02-vlsm: allocate largest first
  'vlsm-plan': {
    title: 'Plan a VLSM allocation, largest first',
    gen: (r) => {
      const pfx = (h: number) => { let p = 30; while (2 ** (32 - p) - 2 < h) p--; return p; };
      let a = 0, b = 0, c = 0;
      do { a = r.int(33, 120); b = r.int(15, 60); c = r.int(3, 28); } while (!(pfx(a) < pfx(b) && pfx(b) < pfx(c)) || 2 ** (32 - pfx(a)) + 2 ** (32 - pfx(b)) + 2 ** (32 - pfx(c)) + 4 > 256);
      const x = r.int(0, 255), base = `192.168.${x}.`;
      const pa = pfx(a), pb = pfx(b), pc = pfx(c);
      const sa = 2 ** (32 - pa), sb = 2 ** (32 - pb), sc = 2 ** (32 - pc);
      const netB = sa, netC = sa + sb, link = sa + sb + sc;
      return chain(`From **${base}0/24**, give subnets to LAN A (**${a}** hosts), LAN B (**${b}** hosts), LAN C (**${c}** hosts) and one point-to-point link, largest first, starting at ${base}0.`, [
        short('What prefix does LAN A get?', 'prefix', [`/${pa}`, String(pa)], `${a} hosts need ${2 ** Math.ceil(Math.log2(a + 2))} addresses: /${pa} gives ${sa - 2} usable${pa < 30 ? `, /${pa + 1} only ${sa / 2 - 2}` : ''}. LAN A takes ${base}0 - ${base}${sa - 1}.`),
        short('What is LAN B\'s network address?', 'ip', [`${base}${netB}`], `LAN B (${b} hosts) needs /${pb} (${sb - 2} usable). It starts right after LAN A ends (${base}${sa - 1}): ${base}${netB}/${pb}.`),
        short('What is LAN C\'s network address?', 'ip', [`${base}${netC}`], `LAN C (${c} hosts) needs /${pc} (${sc - 2} usable). LAN B ends at ${base}${netC - 1}, so C is ${base}${netC}/${pc}.`),
        short('What is the network address of the /30 link?', 'ip', [`${base}${link}`], `LAN C ends at ${base}${link - 1}, so the /30 is ${base}${link} (hosts .${link + 1} and .${link + 2}). Going largest first, each block lands on its own boundary.`),
      ], { level: 3, shape: 'build', concept: 'vlsm', tags: ['subnetting'] });
    },
  },
  // ch04-intervlan: what state is the SVI in, and why
  'svi-state': {
    title: 'Predict the SVI state',
    gen: (r) => {
      const v = r.pick([10, 20, 30, 40, 50]);
      const c = r.pick(['missing', 'noport', 'shut', 'up', 'trunkonly'] as const);
      const facts = [
        c === 'missing' ? `VLAN ${v} is not in \`show vlan brief\`.` : `VLAN ${v} exists.`,
        c === 'noport' ? `No access port is in VLAN ${v}, and no trunk carries it.` : c === 'trunkonly' ? `No access port is in VLAN ${v}, but trunk Gi0/1 is up and forwarding VLAN ${v}.` : c === 'missing' ? '' : `Access port Gi0/5 in VLAN ${v} is up.`,
        c === 'shut' ? `\`interface vlan ${v}\` has an IP address and \`shutdown\`.` : `\`interface vlan ${v}\` has an IP address and \`no shutdown\`.`,
      ].filter(Boolean).join(' ');
      const UP = 'up / up', UPDN = 'up / line protocol down', DN = 'down / down', ADM = 'administratively down / down';
      const right = c === 'shut' ? ADM : c === 'missing' ? DN : c === 'noport' ? UPDN : UP;
      const why: Record<string, string> = {
        [UP]: 'up/up needs the VLAN to exist, at least one active port (access or forwarding trunk) in it, and no shutdown.',
        [UPDN]: 'up/line protocol down means the VLAN exists but no port in it is active.',
        [DN]: 'down/down is what you see when the VLAN itself does not exist.',
        [ADM]: 'administratively down only comes from a shutdown command on the SVI.',
      };
      const opts = r.shuffle([UP, UPDN, DN, ADM]);
      const state: Partial<PracticeItem> = {
        type: 'mcq', prompt: `What does \`show interfaces vlan ${v}\` show?`, options: opts, answer: opts.indexOf(right),
        notes: opts.map((o) => (o === right ? '' : `Not here: ${why[o]}`)), explain: `${right}. ${why[right]}`,
      };
      const next: Partial<PracticeItem> = {
        missing: { type: 'short', kind: 'text', prompt: 'Which global command brings it up?', answer: [`vlan ${v}`], explain: `Create the VLAN with \`vlan ${v}\`. The SVI then goes up/up as soon as a port in VLAN ${v} is active.` },
        shut: { type: 'short', kind: 'text', prompt: `Which command under interface vlan ${v} brings it up?`, answer: ['no shutdown'], explain: 'SVIs are often created shut on Catalyst switches; `no shutdown` enables it.' },
        noport: { type: 'short', kind: 'text', prompt: `Which interface command on an up access port brings the SVI up?`, answer: [`switchport access vlan ${v}`], explain: `One active port in VLAN ${v} is enough. \`switchport access vlan ${v}\` on any up access port (or a trunk forwarding VLAN ${v}) does it.` },
        up: { type: 'short', kind: 'text', prompt: `The SVI is up. Which global command must also be on so hosts in VLAN ${v} reach other VLANs through it?`, answer: ['ip routing'], explain: 'An up SVI is a working gateway for its own VLAN, but the switch only routes between SVIs once `ip routing` is on.' },
        trunkonly: { type: 'short', kind: 'text', prompt: 'Which show command proves the trunk is forwarding that VLAN?', answer: ['show interfaces trunk', 'show interface trunk', 'sh int trunk'], explain: `The last section of \`show interfaces trunk\`, "forwarding state and not pruned", lists VLAN ${v}. A forwarding trunk counts as an active port.` },
      }[c] as Partial<PracticeItem>;
      return { ...(state as Item), prompt: facts, parts: [state, next], level: 3, shape: 'predict', concept: 'svi-state', tags: ['intervlan'] };
    },
  },
  // ch05-election: full election on a triangle (root, root ports, the blocked port)
  'stp-roles': {
    title: 'Run the STP election on a triangle',
    gen: (r) => {
      const COST: Record<string, number> = { '10 Gbps': 2, '1 Gbps': 4, '100 Mbps': 19 };
      type Sw = { n: string; prio: number; mac: string };
      let sw: Sw[], speed: Record<string, string>, rc: Record<string, number>, root: Sw, ok = false;
      const key = (a: string, b: string) => [a, b].sort().join('-');
      const bid = (s: Sw) => s.prio * 2 ** 48 + parseInt(s.mac.replace(/\./g, ''), 16);
      do {
        sw = ['SW1', 'SW2', 'SW3'].map((n) => ({ n, prio: r.pick([32768, 32768, 28672, 24576]) + 10, mac: Array.from({ length: 3 }, () => r.int(0, 0xffff).toString(16).padStart(4, '0')).join('.') }));
        speed = { 'SW1-SW2': r.pick(Object.keys(COST)), 'SW1-SW3': r.pick(Object.keys(COST)), 'SW2-SW3': r.pick(Object.keys(COST)) };
        root = [...sw].sort((a, b) => bid(a) - bid(b))[0];
        const c = (a: string, b: string) => COST[speed[key(a, b)]];
        const [a, b] = sw.filter((s) => s !== root).map((s) => s.n);
        rc = { [root.n]: 0, [a]: Math.min(c(root.n, a), c(root.n, b) + c(a, b)), [b]: Math.min(c(root.n, b), c(root.n, a) + c(a, b)) };
        // keep it tie-free so one clear answer exists
        ok = c(root.n, a) !== c(root.n, b) + c(a, b) && c(root.n, b) !== c(root.n, a) + c(a, b) && rc[a] !== rc[b];
      } while (!ok);
      const port = (s: string, to: string) => `${s} Gi0/${['SW1', 'SW2', 'SW3'].filter((x) => x !== s).indexOf(to) + 1}`;
      const c = (a: string, b: string) => COST[speed[key(a, b)]];
      const others = sw.filter((s) => s !== root).map((s) => s.n);
      const rootPort: Record<string, string> = {};
      for (const s of others) { const o = others.find((x) => x !== s)!; rootPort[s] = c(root.n, s) === rc[s] ? root.n : o; }
      const [a, b] = others;
      const far = rc[a] > rc[b] ? a : b; // the switch further from the root
      const near = far === a ? b : a;
      // On the A-B link, the switch with the lower root cost has the designated port; the far switch blocks there unless that port is its root port.
      // If the far switch reaches root through the near switch, its direct link to root loses (the root side is always designated).
      const blocked = rootPort[far] === near ? port(far, root.n) : port(far, near);
      const roleOf = (p: string) => {
        const s = p.split(' ')[0];
        const to = ['SW1', 'SW2', 'SW3'].filter((x) => x !== s)[Number(p.slice(-1)) - 1];
        if (s === root.n) return 'designated (every root bridge port is designated)';
        if (rootPort[s] === to) return `${s}'s root port (its best path, cost ${rc[s]})`;
        if (p === blocked) return 'blocked';
        return 'designated on its link (lower root cost than the switch across)';
      };
      const nonRootPorts = others.flatMap((s) => ['SW1', 'SW2', 'SW3'].filter((x) => x !== s).map((to) => port(s, to)));
      const list = sw.map((s) => `- ${s.n}: priority ${s.prio}, MAC ${s.mac}`).join('\n');
      const links = Object.entries(speed).map(([k, v]) => { const [x, y] = k.split('-'); return `- ${port(x, y)} to ${port(y, x)}: ${v}`; }).join('\n');
      const opts = r.shuffle(nonRootPorts);
      return chain(`VLAN 10 bridge IDs:\n\n${list}\n\nLinks (short-mode costs: 10G = 2, 1G = 4, 100M = 19):\n\n${links}`, [
        short('Which switch is the root bridge?', 'text', [root.n], `Lowest bridge ID wins: priority first, then MAC. ${root.n} (${root.prio}, ${root.mac}) is lowest.`),
        short(`What is ${far}'s root path cost?`, 'number', [String(rc[far])], `${far} can go direct (${c(root.n, far)}) or through ${near} (${c(root.n, near)} + ${c(near, far)} = ${c(root.n, near) + c(near, far)}). It takes the lower: ${rc[far]}, so its root port is ${port(far, rootPort[far])}.`),
        { type: 'mcq', prompt: 'Which port blocks?', options: opts, answer: opts.indexOf(blocked), notes: opts.map((o) => (o === blocked ? '' : `${o} is ${roleOf(o)}.`)), explain: `Every port on the root is designated; each other switch keeps one root port; on the remaining link the switch with the higher root cost (${far}, ${rc[far]} vs ${rc[near]}) loses: ${blocked} blocks.` },
      ], { level: 3, shape: 'predict', concept: 'stp-roles', tags: ['stp'] });
    },
  },
  // ch01-arp: ARP with simple /24 networks (no subnetting yet)
  'arp-process': {
    title: 'ARP step by step',
    gen: (r) => {
      const a = r.int(1, 200);
      const pc = `192.168.${a}.${r.int(10, 99)}`, gw = `192.168.${a}.1`;
      const local = r.next() < 0.5;
      const dst = local ? `192.168.${a}.${r.int(100, 250)}` : `10.${r.int(1, 99)}.${r.int(0, 255)}.${r.int(10, 200)}`;
      const pcMac = macOf(r), gwMac = macOf(r), dstMac = macOf(r);
      const target = local ? dst : gw;
      const exhibit = `PC1 **${pc}/24** (MAC ${pcMac}), default gateway **${gw}** (MAC ${gwMac}). ${local ? `PC2 is ${dst} (MAC ${dstMac}).` : ''} PC1's ARP cache is empty. PC1 pings **${dst}**.`;
      return chain(exhibit, [
        one(r, 'Whose MAC address does PC1 ask for first?', local ? `${dst}, because it is in PC1's own /24` : `The gateway ${gw}, because ${dst} is outside PC1's /24`, [
          [local ? `The gateway ${gw}` : `${dst} itself`, local ? `${dst} shares PC1's first three octets (/24), so it is local: PC1 talks to it directly.` : `${dst} is in another network. PC1 never ARPs for remote hosts; the frame goes to the gateway.`],
          ['The broadcast address ffff.ffff.ffff, so that everyone answers', 'That is the broadcast address the ARP request is SENT to, not the address PC1 is looking for.'],
          ['The switch it is connected to, because it forwards the frame', 'A switch is transparent to ARP; nobody asks for its MAC to forward a ping.'],
        ], `With a /24 mask, the first three octets are the network. ${dst} ${local ? 'matches' : 'does not match'} ${pc.split('.').slice(0, 3).join('.')}, so it is ${local ? 'local' : 'remote'}.`),
        {
          type: 'match',
          prompt: 'Fill in the ARP request PC1 sends.',
          pairs: [['Ethernet destination MAC', 'ffff.ffff.ffff'], ['Ethernet source MAC', pcMac], ['Target IP (who has ...?)', target], ['Sender IP', pc]],
          explain: `The request is a broadcast (ffff.ffff.ffff) from ${pcMac}: "Who has ${target}? Tell ${pc}". Every device on the LAN reads it; only ${target} answers.`,
        },
        short(`The ARP reply comes back. What is its SOURCE MAC? (Cisco notation)`, 'text', [local ? dstMac : gwMac], `The owner of ${target} answers, unicast, from its own MAC ${local ? dstMac : gwMac} straight to ${pcMac}. PC1 caches ${target} -> ${local ? dstMac : gwMac} and sends the ping${local ? '' : ` to that MAC, with the destination IP still ${dst}`}.`),
      ], { level: 2, shape: 'predict', concept: 'arp-process', tags: ['arp'] });
    },
  },
  // ch06-path: what changes hop by hop
  'packet-walk': {
    title: 'Walk a packet across two routers',
    gen: (r) => {
      const a = r.int(1, 99), b = r.int(100, 199);
      const pc = `192.168.${a}.${r.int(10, 99)}`, srv = `192.168.${b}.${r.int(10, 99)}`;
      const m = { pc: macOf(r), r1in: macOf(r), r1out: macOf(r), r2in: macOf(r), r2out: macOf(r), srv: macOf(r) };
      const ttl0 = r.pick([64, 128]);
      const seg = r.int(1, 3);
      const segName = ['', 'PC1 to R1', 'R1 to R2', 'R2 to SRV'][seg];
      const src = [m.pc, m.r1out, m.r2out][seg - 1], dst = [m.r1in, m.r2in, m.srv][seg - 1];
      const exhibit = `PC1 **${pc}** (MAC ${m.pc}), gateway R1 G0/0 **192.168.${a}.1** (MAC ${m.r1in}).
R1 G0/1 **10.0.12.1** (MAC ${m.r1out}) links to R2 G0/1 **10.0.12.2** (MAC ${m.r2in}).
R2 G0/0 **192.168.${b}.1** (MAC ${m.r2out}) is the gateway for SRV **${srv}** (MAC ${m.srv}).
All ARP caches are already full. PC1 sends a ping to SRV with TTL ${ttl0}.`;
      const fields: Part = {
        type: 'match',
        prompt: `On the link **${segName}**, what is in each header field?`,
        pairs: [
          ['Source MAC', src],
          ['Destination MAC', dst],
          ['Source IP', pc],
          ['Destination IP', srv],
        ],
        explain: `IP addresses stay ${pc} -> ${srv} end to end. MACs only describe the current link: here ${src} (the sender on this link) to ${dst} (the receiver on this link). Each router strips the old frame and builds a new one.`,
      };
      return chain(exhibit, [
        fields,
        some(r, 'What does each router change before it forwards the packet? (Choose two.)', ['It writes a new source and destination MAC', 'It lowers the TTL by 1'], [
          ['It replaces the source IP with its own', 'That is NAT, and there is none here. Routing alone never touches the IP addresses.'],
          ['It sets the destination IP to the next hop', 'The next hop is only used to find the next MAC (by ARP). The destination IP stays the server.'],
          ['Nothing: routers forward the frame unchanged', 'The frame always changes: a router ends one layer 2 link and starts another.'],
        ], 'A router decrements TTL (and fixes the checksum) and re-frames the packet for the next link. Source and destination IP stay the same unless NAT is configured.'),
        short(`What TTL does the packet have when SRV receives it?`, 'number', [String(ttl0 - 2)], `Two routers, each subtracts 1: ${ttl0} - 2 = ${ttl0 - 2}. The switches in between do not touch TTL.`),
      ], { level: 3, shape: 'predict', concept: 'packet-walk', tags: ['routing'] });
    },
  },

  // ch01-tcpudp: read a capture
  'capture-read': {
    title: 'Read a packet capture',
    gen: (r) => {
      const cli = `10.1.${r.int(1, 50)}.${r.int(10, 200)}`, srv = r.pick(['203.0.113.10', '198.51.100.25', '93.184.216.34']);
      const svc = r.pick([['443', 'HTTPS'], ['22', 'SSH'], ['80', 'HTTP'], ['25', 'SMTP']] as const);
      const eph = r.int(49152, 65000);
      const s1 = r.int(1000, 900000), s2 = r.int(1000, 900000);
      const rows = [
        `1  0.000  ${cli} -> ${srv}  TCP  ${eph} -> ${svc[0]} [SYN] Seq=${s1}`,
        `2  0.021  ${srv} -> ${cli}  TCP  ${svc[0]} -> ${eph} [SYN, ACK] Seq=${s2} Ack=${s1 + 1}`,
        `3  0.021  ${cli} -> ${srv}  TCP  ${eph} -> ${svc[0]} [ACK] Seq=${s1 + 1} Ack=${s2 + 1}`,
        `4  0.022  ${cli} -> ${srv}  TCP  ${eph} -> ${svc[0]} [PSH, ACK] Seq=${s1 + 1} Ack=${s2 + 1} Len=${r.int(80, 500)}`,
      ];
      const exhibit = `A capture on the client:\n\n${block('No Time   Source -> Destination        Info\n' + rows.join('\n'))}`;
      return chain(exhibit, [
        short('Which frame number completes the three-way handshake?', 'number', ['3'], 'SYN (1), SYN-ACK (2), ACK (3). After frame 3 both sides have agreed on sequence numbers and data can flow (frame 4).'),
        short(`Which service is PC1 using? (its name, e.g. FTP)`, 'text', [svc[1], svc[1].toLowerCase()], `The DESTINATION port of the client's first segment names the service: ${svc[0]} = ${svc[1]}. ${eph} is only the client's ephemeral source port, picked at random for this connection; the reply flips them.`),
        one(r, `What would the server send instead of frame 2 if nothing listened on port ${svc[0]}?`, 'A TCP RST (reset)', [
          ['An ICMP port unreachable', 'That is what a host sends for a closed UDP port. TCP answers a SYN to a closed port with RST.'],
          ['Nothing at all', 'Silence is what a firewall that drops the SYN causes. A host with a closed port actively refuses with RST.'],
          ['A SYN-ACK with Len=0', 'A SYN-ACK means the port is open and accepting the connection.'],
        ], 'A closed TCP port answers SYN with RST, ACK. No answer at all usually means a firewall or ACL dropped the SYN.'),
      ], { level: 3, shape: 'explain', concept: 'capture-read', tags: ['tcp'] });
    },
  },

  // ch06-tools: traceroute output
  'traceroute-read': {
    title: 'Read traceroute output',
    gen: (r) => {
      const dst = `172.16.${r.int(1, 200)}.${r.int(2, 250)}`;
      const hops = [`10.0.1.1`, `10.0.12.2`, `10.0.23.3`, `10.0.34.4`];
      const kind = r.pick(['silent-mid', 'stops'] as const);
      const stopAt = r.int(2, 3);
      const ms = () => `${r.int(1, 30)} msec`;
      const lines: string[] = [];
      if (kind === 'silent-mid') {
        hops.forEach((h, i) => lines.push(`  ${i + 1} ${i === 1 ? '*  *  *' : `${h} ${ms()} ${ms()} ${ms()}`}`));
        lines.push(`  5 ${dst} ${ms()} ${ms()} ${ms()}`);
      } else {
        for (let i = 0; i < stopAt; i++) lines.push(`  ${i + 1} ${hops[i]} ${ms()} ${ms()} ${ms()}`);
        for (let i = stopAt; i < stopAt + 3; i++) lines.push(`  ${i + 1} *  *  *`);
      }
      const exhibit = `R0# traceroute ${dst}\nType escape sequence to abort.\nTracing the route to ${dst}\n${block(lines.join('\n'))}`;
      const last = kind === 'stops' ? hops[stopAt - 1] : dst;
      const cause =
        kind === 'silent-mid'
          ? one(r, 'What does hop 2 tell you?', 'That router does not send Time Exceeded replies; the path itself works', [
              ['Packets are lost at hop 2, so nothing reaches the destination', 'Later hops and the destination answer, so packets clearly pass hop 2. Only its replies are missing.'],
              ['Hop 2 is a layer 2 switch, which never answers traceroute', 'Switches do not decrement TTL, so they never appear in traceroute at all.'],
              ['The destination is unreachable from this source address', `The last line shows ${dst} answering: it is reachable.`],
            ], 'Each line is a router answering an expiring probe. Stars in the middle with answers after them mean that one router stays quiet; traffic still passes.')
          : one(r, 'What is the most likely problem?', `Packets die after ${hops[stopAt - 1]}: no onward route there, or an ACL drops them`, [
              [`${hops[stopAt - 1]} is down, so nothing after it answers`, `${hops[stopAt - 1]} answered, so it is up. The trouble is what comes after it.`],
              ['The destination is just slow to answer traceroute probes', 'Slowness shows as high msec values, not stars on every later hop.'],
              ['Traceroute probes cannot pass through more than two routers', 'Every line that answered is a router: that is exactly how traceroute works.'],
            ], `The last router that answered is ${hops[stopAt - 1]}. Start there: check its routing table for ${dst} and any ACL on the way out, then the next hop.`);
      return chain(exhibit, [
        short('What is the address of the last device that answered?', 'ip', [last], kind === 'stops' ? `Hop ${stopAt} (${hops[stopAt - 1]}) is the last line with an address; every later probe timed out.` : `The final hop, ${dst}, answered: the trace reached the destination.`),
        cause,
        order('Put the way traceroute works in order.', [
          'R0 sends probes with TTL 1',
          'The first router lowers TTL to 0, drops the probe and returns ICMP Time Exceeded',
          'R0 sends probes with TTL 2, then 3, and so on',
          'The destination answers (port unreachable or echo reply) and the trace ends',
        ], 'Traceroute uses TTL on purpose: each router that drops an expiring probe reveals itself with ICMP Time Exceeded. The destination answers differently, which ends the trace.'),
      ], { level: 3, shape: 'explain', concept: 'traceroute-read', tags: ['tools'] });
    },
  },

  // ch08-dhcp-dns: DHCP across a relay
  'dhcp-walk': {
    title: 'DHCP through a relay',
    gen: (r) => {
      const v = r.pick([10, 20, 30, 40]);
      const gw = `10.${v}.0.1`, server = `10.99.${r.int(1, 9)}.${r.int(10, 50)}`;
      const exhibit = `PCs in VLAN ${v} (10.${v}.0.0/24) get addresses from a DHCP server at **${server}** in another subnet. R1 G0/0.${v} is ${gw}/24, the PCs' gateway. The server has pools for 10.10.0.0/24, 10.20.0.0/24, 10.30.0.0/24 and 10.40.0.0/24.`;
      const pools = [10, 20, 30, 40].map((x) => `The 10.${x}.0.0/24 pool`);
      return chain(exhibit, [
        order('Put the DHCP exchange in order.', ['DISCOVER (client broadcast)', 'OFFER (server proposes an address)', 'REQUEST (client asks for that address)', 'ACK (server confirms the lease)'], 'DORA: Discover, Offer, Request, Acknowledge. The client keeps using broadcasts until it has an address.'),
        short(`What command on R1 G0/0.${v} lets the PCs' DISCOVER reach ${server}?`, 'text', [`ip helper-address ${server}`], `Routers do not forward broadcasts. ip helper-address ${server} turns the DISCOVER into a unicast to the server, sourced from ${gw}.`),
        one(r, 'How does the server know which pool to use?', pools[[10, 20, 30, 40].indexOf(v)], pools.filter((p) => !p.includes(`10.${v}.`)).map((p) => [p, `The relay writes its own interface address (${gw}) in the giaddr field; ${gw} is in 10.${v}.0.0/24, not this pool.`] as [string, string]), `R1 puts ${gw} in the giaddr field. The server picks the pool whose subnet contains giaddr: 10.${v}.0.0/24.`),
      ], { level: 3, shape: 'order', concept: 'dhcp-walk', tags: ['dhcp'] });
    },
  },

  // ch09-vpn: what an IPsec tunnel puts on the wire
  'ipsec-packet': {
    title: 'What an IPsec tunnel packet looks like',
    gen: (r) => {
      const h1 = `10.1.${r.int(1, 50)}.${r.int(10, 200)}`, h2 = `10.2.${r.int(1, 50)}.${r.int(10, 200)}`;
      const p1 = `203.0.113.${r.int(2, 250)}`, p2 = `198.51.100.${r.int(2, 250)}`;
      const port = r.pick([443, 22, 3389, 1433]);
      const exhibit = `Site A host **${h1}** opens TCP port ${port} on site B host **${h2}**. R1 (public ${p1}) and R2 (public ${p2}) run a site-to-site IPsec tunnel (ESP, tunnel mode) between them.`;
      return chain(exhibit, [
        { type: 'match', prompt: 'On the Internet between R1 and R2, what does each header carry?', pairs: [['Outer source IP', p1], ['Outer destination IP', p2], ['Inner source IP (encrypted)', h1], ['Inner destination IP (encrypted)', h2]], explain: `Tunnel mode wraps the whole original packet (${h1} -> ${h2}) inside ESP and a new IP header between the tunnel endpoints (${p1} -> ${p2}). Only the outer header is routed on the Internet.` },
        some(r, 'Which can someone sniffing the Internet link see? (Choose two.)', [`The tunnel endpoints ${p1} and ${p2}`, 'That the packet is ESP (IP protocol 50)'], [
          [`The real hosts ${h1} and ${h2}`, 'The original IP header is inside the encrypted payload.'],
          [`The TCP port ${port}`, 'The TCP header is inside the encrypted payload too.'],
          ['The application data', 'ESP encrypts the data; that is the point of the tunnel.'],
        ], 'An observer sees the outer header (endpoint addresses, protocol ESP) and packet sizes and timing. Everything from the original IP header on is encrypted.'),
        one(r, `Why can the private addresses ${h1} and ${h2} cross the Internet at all?`, 'They are hidden inside packets addressed to the public tunnel endpoints', [
          ['ISPs route private addresses for customers who buy a VPN service', 'ISPs drop RFC 1918 destinations; nothing on the Internet routes them.'],
          ['NAT on R1 translates them to its public address on the way out', 'No NAT is needed: the tunnel carries them encrypted, and R2 unwraps the original packet.'],
          ['ESP adds a route for them to the ISP routers along the path', 'ESP does not route; the outer IP header does, to the public endpoint.'],
        ], 'Internet routers only see the outer header (public addresses). R2 decrypts and forwards the inner packet into site B.'),
      ], { level: 3, shape: 'predict', concept: 'ipsec-packet', tags: ['vpn'] });
    },
  },

  // ch08-dhcp-dns: a DNS fault from evidence
  'dns-fault': {
    title: 'Troubleshoot: DNS',
    gen: (r) => {
      const name = r.pick(['intranet', 'files', 'wiki', 'crm']) + '.corp.example';
      const right = `10.20.${r.int(1, 50)}.${r.int(10, 200)}`;
      const wrongIp = `10.20.${r.int(51, 99)}.${r.int(10, 200)}`;
      const dnsSrv = '10.0.0.53';
      const fault = r.pick(['stale-a', 'no-record', 'wrong-dns', 'no-dns'] as const);
      const pcDns = fault === 'wrong-dns' ? '8.8.8.8' : fault === 'no-dns' ? '(none)' : dnsSrv;
      const ns =
        fault === 'stale-a' ? `Server:  ${dnsSrv}\nName:    ${name}\nAddress: ${wrongIp}`
        : fault === 'no-record' ? `Server:  ${dnsSrv}\n*** ${dnsSrv} can't find ${name}: Non-existent domain`
        : fault === 'wrong-dns' ? `Server:  dns.google\nAddress: 8.8.8.8\n*** dns.google can't find ${name}: Non-existent domain`
        : `*** Default servers are not available\nServer:  UnKnown\nAddress: 127.0.0.1`;
      const exhibit = `Users cannot open **${name}**. The server really is at **${right}**, and \`ping ${right}\` works from PC1.\n\nPC1 ipconfig /all: DNS Servers . . . : ${pcDns}\n\n${block(`C:\\> nslookup ${name}\n${ns}`)}`;
      const C = {
        'stale-a': ['The A record points to the wrong address', `DNS answers, but with ${wrongIp}`, `Update the A record for ${name} to ${right}`],
        'no-record': ['The internal DNS server has no record for the name', 'NXDOMAIN (Non-existent domain) from the internal server', `Add an A record for ${name} -> ${right} on ${dnsSrv}`],
        'wrong-dns': ['PC1 asks a public DNS server that cannot know internal names', 'Server: dns.google, and the answer is NXDOMAIN', `Set PC1's DNS server to ${dnsSrv} (fix the DHCP pool's dns-server)`],
        'no-dns': ['PC1 has no DNS server configured', '"Default servers are not available"', `Give PC1 a DNS server: ${dnsSrv} (dns-server in the DHCP pool)`],
      } as const;
      const [cause, sign, fix] = C[fault];
      const others = (Object.keys(C) as (keyof typeof C)[]).filter((k) => k !== fault);
      return chain(exhibit, [
        one(r, 'What is the cause?', cause, others.map((k) => [C[k][0], `If it were this, nslookup would show ${C[k][1]}.`] as [string, string]), `The evidence: ${sign}. Ping by IP works, so the network is fine; only name resolution fails.`),
        fault === 'stale-a'
          ? short(`The A record for ${name} must be corrected. Which address should it hold?`, 'ip', [right], `${fix}. Then ipconfig /flushdns on the PC, because it may have cached the old answer, and test with nslookup again.`)
          : fault === 'no-record'
            ? short(`Which DNS record type do you add on ${dnsSrv} so ${name} resolves to an IPv4 address?`, 'text', ['A', 'a record'], `${fix}. An A record maps a name to an IPv4 address (AAAA for IPv6). Test again with nslookup.`)
            : short('Which command inside the router\'s DHCP pool gives PCs the right DNS server?', 'text', [`dns-server ${dnsSrv}`], `${fix}. PCs pick it up at their next renewal (ipconfig /renew to force it).`),
      ], { level: 4, shape: 'diagnose', concept: 'dns-fault', tags: ['dns'] });
    },
  },

  // ch07-ospfv3: OSPFv3 adjacency faults
  'ospfv3-fault': {
    title: 'Troubleshoot: OSPFv3',
    gen: (r) => {
      const fault = r.pick(['not-enabled', 'area', 'no-rid', 'passive'] as const);
      const ifn = r.pick(['G0/1', 'G0/2']);
      const area = fault === 'area' ? '1' : '0';
      const cfg = [
        'ipv6 unicast-routing',
        ...(fault === 'no-rid' ? [] : ['interface Loopback0', ' ip address 1.1.1.1 255.255.255.255']),
        `interface ${ifn}`,
        ' ipv6 address 2001:db8:12::1/64',
        ...(fault === 'not-enabled' ? [] : [` ipv6 ospf 1 area ${area}`]),
        'ipv6 router ospf 1',
        ...(fault === 'passive' ? [` passive-interface ${ifn}`] : []),
      ];
      const log =
        fault === 'no-rid' ? '%OSPFv3-4-NORTRID: Process OSPFv3-1-IPv6 could not pick a router-id, please configure manually'
        : fault === 'area' ? `%OSPFv3-4-ERRRCV: Received invalid packet: mismatched area ID from backbone area from fe80::2, ${ifn}`
        : '(no OSPFv3 log messages)';
      const exhibit = `R1 and R2 share link ${ifn} (2001:db8:12::/64). R2 is correct, in area 0. R1 shows no OSPFv3 neighbor.\n\n${block(`R1# show running-config (relevant lines)\n${cfg.join('\n')}\n\nR1# show logging | include OSPFv3\n${log}`)}`;
      const C = {
        'not-enabled': ['OSPFv3 is not enabled on the interface', `no "ipv6 ospf 1 area 0" under ${ifn}`, `ipv6 ospf 1 area 0`],
        area: ['The interface is in the wrong area', '"mismatched area ID" in the log, and area 1 under the interface', `ipv6 ospf 1 area 0`],
        'no-rid': ['OSPFv3 has no router ID because R1 has no IPv4 address', 'NORTRID in the log, and no IPv4 address anywhere', 'router-id 1.1.1.1'],
        passive: ['The interface is passive, so no hellos are sent', `passive-interface ${ifn} under ipv6 router ospf 1`, `no passive-interface ${ifn}`],
      } as const;
      const [cause, , fix] = C[fault];
      const others = (Object.keys(C) as (keyof typeof C)[]).filter((k) => k !== fault);
      const where = fault === 'no-rid' || fault === 'passive' ? 'under ipv6 router ospf 1' : `under interface ${ifn}`;
      return chain(exhibit, [
        one(r, 'Why is there no neighbor?', cause, others.map((k) => [C[k][0], `If it were this, you would see ${C[k][1]}.`] as [string, string]), `The evidence: ${C[fault][1]}. OSPFv3 is enabled per interface, needs a 32-bit router ID (taken from an IPv4 address or set by hand), and both ends must agree on the area.`),
        short(`What command fixes it (${where})?${fault === 'no-rid' ? ' Use router ID 1.1.1.1.' : ''}`, 'text', fix.includes('area 0') ? [fix, `${fix}.0.0.0`] : [fix], `${fix} ${where}. Then check with show ipv6 ospf neighbor: R2 should reach FULL.`),
      ], { level: 4, shape: 'diagnose', concept: 'ospfv3-fault', tags: ['ospfv3'] });
    },
  },

  // ch10-security: WPA3 / 802.1X faults
  'wlan-auth-fault': {
    title: 'Troubleshoot: WPA3 and 802.1X logins',
    gen: (r) => {
      const ssid = r.pick(['CORP', 'STAFF', 'OFFICE']);
      const fault = r.pick(['radius-down', 'secret', 'psk', 'wpa3-only'] as const);
      const ent = fault === 'radius-down' || fault === 'secret';
      const log =
        fault === 'radius-down' ? `*radiusTransportThread: RADIUS server 10.0.0.20:1812 failed to respond to request for client ...\n*radiusTransportThread: RADIUS server 10.0.0.20:1812 marked DEAD`
        : fault === 'secret' ? `*radiusTransportThread: Invalid RADIUS message authenticator for response from server 10.0.0.20:1812`
        : fault === 'psk' ? `*Dot1x_NW_MsgTask: Client ... 4-way handshake failed: MIC error (message 2)`
        : `*apfMsConnTask: Client ... association rejected: AKM not supported (SAE required)`;
      const exhibit = `WLAN **${ssid}** uses ${ent ? 'WPA2/WPA3-Enterprise (802.1X, RADIUS 10.0.0.20)' : fault === 'wpa3-only' ? 'WPA3-Personal only (SAE), no transition mode' : 'WPA2-Personal (PSK)'}. ${fault === 'wpa3-only' ? 'Older laptops cannot join; new phones can.' : 'Clients cannot join.'}\n\n${block(`(WLC) > show msglog\n${log}`)}`;
      const C = {
        'radius-down': ['The RADIUS server does not answer', 'RADIUS "failed to respond" and "marked DEAD"', 'Restore reachability to the RADIUS server (routing, firewall, service running)'],
        secret: ['The RADIUS shared secret differs between WLC and server', '"Invalid RADIUS message authenticator"', 'Set the same shared secret on the WLC and on the RADIUS server'],
        psk: ['The client uses the wrong passphrase', 'a 4-way handshake MIC error', 'Give the user the right passphrase (or change it on the WLAN and the clients)'],
        'wpa3-only': ['Older clients do not support WPA3 SAE', '"AKM not supported (SAE required)" only for old clients', 'Enable WPA2/WPA3 transition mode (or update the old clients)'],
      } as const;
      const [cause, sign, fix] = C[fault];
      const others = (Object.keys(C) as (keyof typeof C)[]).filter((k) => k !== fault);
      return chain(exhibit, [
        one(r, 'What is the cause?', cause, others.map((k) => [C[k][0], `If it were this, the log would show ${C[k][1]}.`] as [string, string]), `The evidence: ${sign}. ${ent ? 'In 802.1X the WLC is the authenticator and relays EAP to RADIUS; if WLC and RADIUS cannot talk, nobody logs in.' : 'Personal mode checks the passphrase in the 4-way handshake (WPA2) or SAE (WPA3).'}`),
        fault === 'radius-down'
          ? short('Which UDP port must be open from the WLC to the RADIUS server for authentication?', 'number', ['1812'], `${fix}. RADIUS authentication uses UDP 1812 (accounting 1813); test reachability from the WLC and check the RADIUS service.`)
          : fault === 'secret'
            ? short('Which value must be identical on the WLC and the RADIUS server? (two words)', 'text', ['shared secret', 'the shared secret', 'secret'], `${fix}. The shared secret signs every RADIUS message; if it differs, the WLC rejects the answers as invalid.`)
            : fault === 'psk'
              ? short('Which value did the client get wrong? (one word)', 'text', ['passphrase', 'psk', 'password', 'key'], `${fix}. A MIC error in message 2 means the client derived different keys, which happens when its passphrase differs from the WLAN's.`)
              : short('Which WLAN security mode lets both the old laptops and the new phones join? (one word: WPA2/WPA3 ... mode)', 'text', ['transition', 'transition mode', 'wpa2/wpa3 transition'], `${fix}. In transition mode each client uses WPA3-SAE if it can and WPA2-PSK if it cannot.`),
      ], { level: 4, shape: 'diagnose', concept: 'wlan-auth-fault', tags: ['wireless'] });
    },
  },

  // ch11-ai: an AI agent changing the network safely
  'agent-workflow': {
    title: 'Safe workflow for an AI agent that changes the network',
    gen: (r) => {
      const task = r.pick([
        ['add VLAN 30 to the access switches', 'vlan 30 / name SALES'],
        ['change the NTP server on all routers', 'ntp server 10.0.0.123'],
        ['add a line to the edge ACL', 'permit tcp any host 203.0.113.10 eq 443'],
        ['raise the OSPF cost on a backup link', 'ip ospf cost 100'],
      ]);
      const exhibit = `An AI agent with access to your devices through an API is asked to **${task[0]}** (\`${task[1]}\`).`;
      return chain(exhibit, [
        order('Put a safe workflow in order.', [
          'Collect the current config and state (show commands, read only)',
          'Propose the exact change as a diff, with a rollback plan',
          'A human reviews and approves the change',
          'Apply it to one device first and verify',
          'Roll out to the rest and verify again',
        ], 'Read first, propose a reviewable diff, get human approval, then change in small verified steps. Each step limits how far a wrong change can spread.'),
        one(r, 'Which permission fits the agent best?', 'Read-only by default; changes only through approved steps, all logged', [
          ['Full admin on every device, so it never gets stuck', 'An agent that can change anything can break anything, including by acting on a wrong guess.'],
          ['No device access at all; it only writes text for a person', 'Then it cannot collect real state, and its proposal is a guess.'],
          ['Write access everywhere but no logging, to keep it fast', 'Without a log nobody can audit or undo what the agent did.'],
        ], 'Least privilege: the agent reads freely, writes only what a human approved, and leaves an audit trail.'),
      ], { level: 3, shape: 'order', concept: 'agent-workflow', tags: ['ai'] });
    },
  },

  // ch11-ai: what makes a good prompt for network work
  'prompt-quality': {
    title: 'Compare two prompts for a network task',
    gen: (r) => {
      const t = r.pick([
        { a: 'Why is OSPF broken?', goal: 'find why the OSPF neighbor on R1 G0/1 is stuck in EXSTART', data: 'show ip ospf interface g0/1 and show interfaces g0/1 output', ask: 'Explain the likely cause, give the exact IOS commands to fix it, and the show commands to verify.' },
        { a: 'Write an ACL for the web server.', goal: 'write an extended ACL that lets only 10.1.1.0/24 reach the web server 10.9.9.9 on HTTPS', data: 'the current ACL and the interface it is applied to', ask: 'Give the ACL lines in order, where to apply it and in which direction, and how to test it.' },
        { a: 'DHCP does not work, help.', goal: 'find why users in VLAN 20 get 169.254 addresses', data: 'show ip dhcp pool, show run | section dhcp and the SVI config', ask: 'Explain the likely cause, give the exact IOS commands to fix it, and the show commands to verify.' },
      ]);
      const a = `"${t.a}"`;
      const b = `"Goal: ${t.goal}. Here is ${t.data}: <pasted>. ${t.ask} Say if anything is missing."`;
      const exhibit = `Two prompts to an AI assistant:\n\n**Prompt A:** ${a}\n\n**Prompt B:** ${b}`;
      return chain(exhibit, [
        one(r, 'Which prompt will give a more useful answer, and why?', 'B: it states the goal, gives the real device output, and asks for verify steps', [
          ['A: shorter prompts give more focused answers, so less is better', 'Short is fine, but without the device output the model can only guess generic causes.'],
          ['B: longer prompts are always better, whatever they contain', 'Length is not the point; B is better because of WHAT it adds (goal, data, verification).'],
          ['Both are equal, because the model already knows networking', 'The model knows networking in general, not your devices. Only the pasted output tells it about them.'],
        ], 'Good prompts give context (the goal), evidence (real output), and the form of answer you want (fix + verify). Then you still check the answer against the device.'),
        some(r, 'Before pasting output into a public AI tool, what should you remove or check? (Choose two.)', ['Passwords, secrets and SNMP communities', 'Whether company policy allows sharing this data'], [
          ['Interface names', 'Interface names are not sensitive and the model needs them.'],
          ['The show command you used', 'The command helps the model read the output.'],
          ['Line numbers in the ACL', 'Line numbers are part of the logic it must reason about.'],
        ], 'Strip credentials (passwords, keys, communities) and follow data policy. Keep the technical details the model needs.'),
      ], { level: 3, shape: 'compare', concept: 'prompt-quality', tags: ['ai'] });
    },
  },
};
