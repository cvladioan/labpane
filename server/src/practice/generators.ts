// Generators: each builds a fresh, auto-checkable practice item from a seed.
// The same seed always gives the same item, so an attempt can be re-checked later.
import { rng, type Rng } from './rng.js';
import type { PracticeItem } from './types.js';
import { intToIp, ipToInt, maskOf, wildcardOf, networkOf, broadcastOf, usableHosts, inSubnet } from './ipv4.js';
import { expand6, compress6, eui64 } from './ipv6.js';
import { generators2 } from './generators2.js';
import { labGenerators } from './generators-lab.js';
import { tsGenerators } from './generators-ts.js';
import { generators3 } from './generators3.js';
import { GEN_LEVEL } from './levels.js';
import { enrich, noted } from './enrich.js';

type Gen = (r: Rng) => Omit<PracticeItem, 'id'>;

const privIp = (r: Rng) => {
  const kind = r.int(0, 2);
  if (kind === 0) return `10.${r.int(0, 255)}.${r.int(0, 255)}.${r.int(1, 254)}`;
  if (kind === 1) return `172.${r.int(16, 31)}.${r.int(0, 255)}.${r.int(1, 254)}`;
  return `192.168.${r.int(0, 255)}.${r.int(1, 254)}`;
};
const prefixWeighted = (r: Rng) => r.pick([16, 19, 20, 21, 22, 23, 24, 25, 26, 26, 27, 27, 28, 28, 29, 29, 30]);
const mcq = (r: Rng, prompt: string, right: string, wrong: string[], explain: string): Omit<PracticeItem, 'id'> => {
  const opts = r.shuffle([right, ...[...new Set(wrong)].filter((w) => w !== right).slice(0, 3)]);
  return { type: 'mcq', prompt, options: opts, answer: opts.indexOf(right), explain };
};
const macOf = (r: Rng) => Array.from({ length: 3 }, () => r.int(0, 0xffff).toString(16).padStart(4, '0')).join('.');
const sumOf = (b: string) => {
  const parts = [...b].map((c, i) => (c === '1' ? 128 >> i : 0)).filter(Boolean);
  return `${parts.length ? parts.join(' + ') : '0'} = ${parts.reduce((a, x) => a + x, 0)}`;
};
const hex2 = (n: number) => n.toString(16).padStart(2, '0');

function macForward(r: Rng, vlans: boolean): Omit<PracticeItem, 'id'> {
      const ports = ['Fa0/1', 'Fa0/2', 'Fa0/3', 'Fa0/4', 'Fa0/5'];
      const vlanOf: Record<string, number> = {};
      for (const p of ports) vlanOf[p] = vlans ? r.pick([10, 10, 20]) : 1;
      const macs = ports.map(() => macOf(r));
      const table = ports.filter(() => r.next() < 0.6).map((p) => ({ mac: macs[ports.indexOf(p)], port: p, vlan: vlanOf[p] }));
      const inPort = r.pick(ports);
      const v = vlanOf[inPort];
      const inV = vlans ? ` in VLAN ${v}` : '';
      const onV = vlans ? `, VLAN ${v}` : '';
      const candidates = ports.filter((p) => p !== inPort && vlanOf[p] === v);
      const kind = r.pick(['known', 'unknown', 'broadcast'] as const);
      let dst: string, out: string[];
      const known = table.filter((e) => e.vlan === v && e.port !== inPort);
      if (kind === 'known' && known.length) {
        const e = r.pick(known);
        dst = e.mac;
        out = [e.port];
      } else if (kind === 'broadcast') {
        dst = 'ffff.ffff.ffff';
        out = candidates;
      } else {
        dst = macOf(r);
        out = candidates;
      }
      const rows = table.map((e) => `| ${e.vlan} | ${e.mac} | ${e.port} |`).join('\n') || '| | (empty) | |';
      const vlanRows = vlans ? `Access ports: ${ports.map((p) => `${p}: VLAN ${vlanOf[p]}`).join(', ')}.` : `PCs on ports ${ports.join(', ')} (one LAN, no VLANs configured).`;
      const src = macs[ports.indexOf(inPort)];
      const step1 = {
        type: 'short' as const, kind: 'list' as const,
        prompt: `A frame arrives on **${inPort}** from **${src}** to destination MAC **${dst}**. Out which port(s) does the switch send it? (comma-separated, or "none")`,
        answer: out.length ? [out.join(',')] : ['none'],
        explain: dst === 'ffff.ffff.ffff' ? `Broadcast: flooded to every other port${inV}, never back out ${inPort}${vlans ? ' and never into another VLAN' : ''}.` : out.length === 1 && table.some((e) => e.mac === dst) ? `Known unicast: ${dst} is in the table on ${out[0]}${inV}, so the frame goes only there.` : `Unknown unicast: ${dst} is not in the table${vlans ? ` for VLAN ${v}` : ''}, so it is flooded to every other port${inV}${out.length ? '' : ' (there are none)'}.${vlans ? ' Entries in other VLANs do not count.' : ''}`,
      };
      const base = { prompt: `${vlanRows}\n\nMAC table:\n\n| VLAN | MAC | Port |\n|---|---|---|\n${rows}`, shape: 'predict' as const, concept: 'mac-forward', tags: ['switching'] };
      const learned = table.some((e) => e.mac === src);
      // Step 2: learning. The reply to the sender is known unicast now, whatever happened to step 1.
      const step2 = {
        type: 'short' as const, kind: 'list' as const,
        prompt: `A frame now comes back **to ${src}** (from another port${inV}). Out which port(s) does the switch send it?`,
        answer: [inPort],
        explain: `Switches learn from the SOURCE MAC of every frame. The frame in step 1 came from ${src} on ${inPort}, so ${learned ? 'its entry was refreshed' : 'it was added to the table'}: frames to ${src} now go only out ${inPort}, never flooded.`,
      };
      return { ...step1, ...base, parts: [step1, step2] };
}

export const generators: Record<string, { title: string; gen: Gen }> = {
  'subnet-facts': {
    title: 'Subnet facts (network, broadcast, hosts)',
    gen: (r) => {
      const p = prefixWeighted(r);
      // A host address, never the subnet's own network or broadcast address.
      const ip = intToIp(ipToInt(networkOf(privIp(r), p)) + r.int(1, 2 ** (32 - p) - 2));
      const q = r.pick(['network', 'broadcast', 'first', 'last', 'hosts'] as const);
      const net = networkOf(ip, p), bc = broadcastOf(ip, p);
      const first = intToIp(ipToInt(net) + 1), last = intToIp(ipToInt(bc) - 1);
      const ask = { network: 'the network (subnet) address', broadcast: 'the broadcast address', first: 'the first usable host address', last: 'the last usable host address', hosts: 'the number of usable host addresses' }[q];
      const answer = { network: net, broadcast: bc, first, last, hosts: String(usableHosts(p)) }[q];
      return {
        type: 'short', kind: q === 'hosts' ? 'number' : 'ip',
        prompt: `Host **${ip}/${p}**. What is ${ask}?`,
        answer: [answer],
        explain: `/${p} = mask ${maskOf(p)}, block size ${2 ** (32 - p)} addresses. Subnet ${net}/${p}: hosts ${first} - ${last}, broadcast ${bc}, ${usableHosts(p)} usable hosts.`,
        tags: ['subnetting'],
      };
    },
  },
  'mask-prefix': {
    title: 'Prefix length, dotted mask and wildcard',
    gen: (r) => {
      const p = r.int(8, 30);
      const q = r.int(0, 2);
      if (q === 0) return { type: 'short', kind: 'ip', prompt: `Write **/${p}** as a dotted-decimal subnet mask.`, answer: [maskOf(p)], explain: `/${p} = ${p} one-bits, filled 8 per octet from the left: ${maskOf(p)}. A partial octet with k ones is 256 - 2^(8-k).` };
      if (q === 1) return { type: 'short', kind: 'prefix', prompt: `What prefix length is the mask **${maskOf(p)}**?`, answer: [`/${p}`, String(p)], explain: `Count the ones: 255 = 8 per full octet, and ${maskOf(p).split('.').find((o) => o !== '255') ?? '255'} = ${Number(maskOf(p).split('.').find((o) => o !== '255') ?? 255).toString(2).padStart(8, '0').replace(/0+$/, '').length} in the partial one. Total ${p}, so /${p}.` };
      return { type: 'short', kind: 'ip', prompt: `What wildcard mask matches a whole **/${p}** subnet (as used in ACLs and OSPF network statements)?`, answer: [wildcardOf(p)], explain: `Wildcard = 255.255.255.255 minus the mask ${maskOf(p)}, octet by octet = ${wildcardOf(p)}. The 0 bits mean "must match", the 1 bits mean "any value".` };
    },
  },
  'hosts-to-prefix': {
    title: 'Smallest subnet for N hosts',
    gen: (r) => {
      const hosts = r.pick([2, 5, 6, 12, 14, 20, 28, 30, 45, 60, 62, 100, 120, 126, 200, 250, 254, 300, 500, 1000]);
      let p = 30;
      while (usableHosts(p) < hosts) p--;
      return { type: 'short', kind: 'prefix', prompt: `A LAN needs **${hosts}** usable host addresses. What is the longest prefix (smallest subnet) that fits?`, answer: [`/${p}`, String(p)], explain: `${hosts} hosts + network + broadcast need ${2 ** (32 - p)} addresses (the next power of 2): /${p} gives ${usableHosts(p)} usable hosts${p < 30 ? `; /${p + 1} would give only ${usableHosts(p + 1)}` : ''}.`, tags: ['subnetting'] };
    },
  },
  'which-subnet': {
    title: 'Which subnet does this address belong to?',
    gen: (r) => {
      const base = `192.168.${r.int(0, 255)}.0`;
      const p = r.pick([26, 27, 28]);
      const size = 2 ** (32 - p);
      const subnets = Array.from({ length: 256 / size }, (_, i) => intToIp(ipToInt(base) + i * size));
      const chosen = r.shuffle(subnets).slice(0, 4);
      const target = r.pick(chosen);
      const ip = intToIp(ipToInt(target) + r.int(1, size - 2));
      const right = `${target}/${p}`;
      return { type: 'short', kind: 'prefix', prompt: `Type the subnet (network/prefix) that contains **${ip}/${p}**.`, answer: [right], explain: `Block size for /${p} is ${size}; ${ip} falls in ${target} - ${broadcastOf(target, p)}, so its subnet is ${right}.`, concept: 'which-subnet' };
    },
  },
  'local-or-remote': {
    title: 'Local or remote: ARP for the host or the gateway?',
    gen: (r) => {
      const p = r.pick([24, 25, 26, 27, 28, 29]);
      const size = 2 ** (32 - p);
      // The PC's own address is a host, never its subnet's network or broadcast address.
      const ip = intToIp(ipToInt(networkOf(privIp(r).split('.').slice(0, 3).join('.') + '.' + r.int(1, 126), p)) + r.int(1, size - 2));
      const net = networkOf(ip, p);
      const same = r.next() < 0.5;
      const gw = intToIp(ipToInt(net) + 1) === ip ? intToIp(ipToInt(net) + 2) : intToIp(ipToInt(net) + 1);
      // Never the PC itself or its gateway: either would make two answers right.
      let dst = ip;
      while (dst === ip || dst === gw) dst = intToIp(same ? ipToInt(net) + r.int(1, size - 2) : ipToInt(net) + size + r.int(1, size - 2));
      const local = inSubnet(dst, ip, p);
      const right = local ? `ARP for ${dst} itself` : `ARP for the default gateway ${gw}`;
      const q = mcq(
        r,
        `PC has **${ip}/${p}**, default gateway **${gw}**, empty ARP cache. It pings **${dst}**. What does it ARP for first?`,
        right,
        [local ? `ARP for the default gateway ${gw}` : `ARP for ${dst} itself`, `Nothing: it sends the ping to ffff.ffff.ffff`, `It sends a DNS query first`],
        `${ip}/${p} is in ${net}/${p} (${net} - ${broadcastOf(ip, p)}). ${dst} is ${local ? 'inside' : 'outside'} that range, so the destination is ${local ? 'local' : 'remote'}.`,
      );
      // Step 1: the mechanism (the PC's own range); step 2: the decision that follows from it.
      const range = `${net} - ${broadcastOf(ip, p)}`;
      const wrongRanges = [p - 1, p + 1, p - 2].filter((x) => x >= 8 && x <= 30).map((x) => `${networkOf(ip, x)} - ${broadcastOf(ip, x)}`).filter((x) => x !== range);
      const rangeQ = mcq(r, `Which addresses does the PC treat as local (its own subnet)?`, range, wrongRanges, `/${p} leaves ${32 - p} host bits: blocks of ${size}. ${ip} falls in ${range}.`);
      const pfxOf = new Map([p - 1, p + 1, p - 2].map((x) => [`${networkOf(ip, x)} - ${broadcastOf(ip, x)}`, x]));
      rangeQ.notes = rangeQ.options!.map((o) => (o === range ? '' : `That is the /${pfxOf.get(o)} block around ${ip}. The PC uses its own mask, /${p}: blocks of ${size}.`));
      return {
        ...q,
        prompt: `PC has **${ip}/${p}**, default gateway **${gw}**, empty ARP cache. It pings **${dst}**.`,
        shape: 'predict', concept: 'local-or-remote',
        parts: [rangeQ, { type: 'short', kind: 'ip', prompt: 'Which IP address does it ARP for first?', answer: [local ? dst : gw], explain: q.explain }],
      };
    },
  },
  'binary-octet': {
    title: 'Binary and decimal octets',
    gen: (r) => {
      const n = r.pick([0, 128, 192, 224, 240, 248, 252, 254, 255, r.int(1, 254), r.int(1, 254)]);
      const b = n.toString(2).padStart(8, '0');
      return r.next() < 0.5
        ? { type: 'short', kind: 'number', prompt: `Convert binary **${b}** to decimal.`, answer: [String(n)], explain: `Add the place values of the 1 bits (128 64 32 16 8 4 2 1): ${sumOf(b)}.` }
        : { type: 'short', kind: 'text', prompt: `Convert **${n}** to an 8-bit binary number.`, answer: [b], explain: `Take the biggest bit value that fits, then the rest: ${sumOf(b)}, so ${b}.` };
    },
  },
  'mac-forward': { title: 'Switch forwarding decision (MAC table, VLANs)', gen: (r) => macForward(r, true) },
  'mac-learn': { title: 'Switch learning and forwarding (one LAN)', gen: (r) => macForward(r, false) },
  'trunk-pass': {
    title: 'Does the frame cross the trunk, tagged or not?',
    gen: (r) => {
      const allowed = r.shuffle([10, 20, 30, 40, 99]).slice(0, r.int(2, 4)).sort((a, b) => a - b);
      const native = r.pick([1, 99, 999]);
      const vlan = r.pick([10, 20, 30, 40, 99]);
      const passes = allowed.includes(vlan);
      const DROP = 'Dropped: the VLAN is not allowed on the trunk', UNTAG = 'Crosses untagged (it is the native VLAN)', TAG = `Crosses with an 802.1Q tag, VLAN ${vlan}`, TAG1 = 'Crosses with an 802.1Q tag, VLAN 1';
      const right = !passes ? DROP : vlan === native ? UNTAG : TAG;
      const why: Record<string, string> = {
        [DROP]: `VLAN ${vlan} ${passes ? 'is in the allowed list' : 'is not in the allowed list'}${passes ? ', so the trunk carries it.' : '.'}`,
        [UNTAG]: `Only the native VLAN (${native}) crosses untagged${vlan === native ? '' : `; VLAN ${vlan} is not native`}.`,
        [TAG]: `Tagged crossing needs VLAN ${vlan} to be allowed and not native.`,
        [TAG1]: `The tag carries the frame's own VLAN (${vlan}), never VLAN 1 by default.`,
      };
      const q = mcq(r, 'What happens to the broadcast on Gi0/1?', right, [DROP, UNTAG, TAG, TAG1],
        `Allowed: ${allowed.join(',')}; native ${native}. ${passes ? (vlan === native ? 'Native VLAN frames go untagged.' : 'Allowed non-native VLANs are tagged with their own VLAN ID.') : `VLAN ${vlan} is not in the allowed list, so the trunk drops it.`}`);
      q.notes = q.options!.map((o) => (o === right ? '' : why[o]));
      const step2: Partial<PracticeItem> = !passes
        ? { type: 'short', kind: 'text', prompt: `Which interface command lets VLAN ${vlan} cross without removing the others?`, answer: [`switchport trunk allowed vlan add ${vlan}`], explain: `\`switchport trunk allowed vlan add ${vlan}\` adds it to the list. Without "add", the list would be replaced by VLAN ${vlan} alone and ${allowed.join(',')} would be cut off.` }
        : vlan === native
          ? { type: 'short', kind: 'number', prompt: `The far switch receives the untagged frame. Which native VLAN must it use so the frame stays in VLAN ${vlan}?`, answer: [String(vlan)], explain: `An untagged frame lands in the receiver's native VLAN. Both ends must use native ${vlan}, or the frame leaks into another VLAN (and CDP logs a native VLAN mismatch).` }
          : { type: 'short', kind: 'number', prompt: 'What VLAN ID does the 802.1Q tag carry?', answer: [String(vlan)], explain: `The tag carries the frame's own VLAN, ${vlan}. The far switch reads it and delivers the frame only to VLAN ${vlan} ports.` };
      return {
        ...q,
        prompt: `SW1 Gi0/1 is a trunk: \`switchport trunk allowed vlan ${allowed.join(',')}\`, \`switchport trunk native vlan ${native}\`. PC on an access port in **VLAN ${vlan}** sends a broadcast.`,
        parts: [{ type: 'short', kind: 'text', prompt: 'What happens to the broadcast on Gi0/1? (type dropped, untagged or tagged)', answer: [right === DROP ? 'dropped' : right === UNTAG ? 'untagged' : 'tagged'], explain: q.explain }, step2],
        shape: 'predict', concept: 'trunk-pass',
      };
    },
  },
  'longest-match': {
    title: 'Routing table lookup (longest prefix match)',
    gen: (r) => {
      const a = r.int(1, 200), b = r.int(0, 255);
      const routes = [
        { net: `10.${a}.0.0`, p: 16, nh: '10.0.12.2', code: 'O' },
        { net: `10.${a}.${b}.0`, p: 24, nh: '10.0.13.2', code: 'S' },
        { net: `10.${a}.${b}.${r.pick([0, 64, 128])}`, p: 26, nh: '10.0.14.2', code: 'O' },
        { net: `10.${a}.${b}.${r.pick([16, 32, 48])}`, p: 28, nh: '10.0.15.2', code: 'S' },
        { net: '0.0.0.0', p: 0, nh: '198.51.100.1', code: 'S*' },
      ].map((x) => ({ ...x, net: networkOf(x.net, x.p) }));
      const pickNet = r.pick(routes);
      // Only the default route covers a public (documentation) address.
      const dst = r.next() < 0.2 || pickNet.p === 0 ? `203.0.113.${r.int(1, 254)}` : intToIp(ipToInt(pickNet.net) + r.int(1, Math.min(2 ** (32 - pickNet.p) - 2, 250)));
      const match = routes.filter((x) => inSubnet(dst, x.net, x.p)).sort((x, y) => y.p - x.p)[0];
      const table = routes.map((x) => `${x.code.padEnd(3)} ${x.net}/${x.p} via ${x.nh}`).join('\n');
      const matching = routes.filter((x) => inSubnet(dst, x.net, x.p)).sort((x, y) => y.p - x.p);
      const explain = `Matching routes: ${matching.map((x) => `${x.net}/${x.p}`).join(', ')}. The longest prefix, ${match.net}/${match.p}, wins: next hop ${match.nh}. AD and metric only break ties between routes to the SAME prefix.`;
      const first = { type: 'short' as const, kind: 'ip' as const, prompt: `A packet arrives for **${dst}**. What next-hop address does R1 use?`, answer: [match.nh], explain };
      const base = { prompt: `R1's routing table:\n\n\`\`\`\n${table}\n\`\`\``, shape: 'predict' as const, concept: 'longest-match', tags: ['routing'] };
      // What if: the winning route disappears (link down). The next longest match takes over.
      const second = matching[1];
      if (match.p > 0 && second) {
        return {
          ...first, ...base,
          parts: [
            first,
            { type: 'short', kind: 'ip', prompt: `The ${match.code} route ${match.net}/${match.p} is removed (its link went down). Where does R1 now send the packet for **${dst}**?`, answer: [second.nh], explain: `Without ${match.net}/${match.p}, the longest remaining match is ${second.net}/${second.p}${second.p === 0 ? ' (the default route)' : ''}: next hop ${second.nh}. The table is searched again for every packet.` },
          ],
        };
      }
      return { ...base, ...first, prompt: `${base.prompt}\n\n${first.prompt}` };
    },
  },
  'admin-distance': {
    title: 'Administrative distance',
    gen: (r) => {
      const ad: Record<string, number> = { 'Connected': 0, 'Static': 1, 'eBGP': 20, 'EIGRP (internal)': 90, 'OSPF': 110, 'IS-IS': 115, 'RIP': 120, 'EIGRP (external)': 170, 'iBGP': 200 };
      const names = Object.keys(ad);
      if (r.next() < 0.5) {
        const n = r.pick(names.slice(1));
        return { type: 'short', kind: 'number', prompt: `What is the default administrative distance of **${n}** routes on Cisco IOS?`, answer: [String(ad[n])], explain: `${n}: ${ad[n]}. Lower is more trusted.` };
      }
      const two = r.shuffle(names.slice(1)).slice(0, 3);
      const best = two.sort((x, y) => ad[x] - ad[y])[0];
      return mcq(r, `R1 learns **10.5.0.0/16** from ${r.shuffle(two).join(', ')} (same prefix length). Which one goes into the routing table?`, best, two.filter((x) => x !== best).concat('All of them (load balancing)'), `Same prefix, so the lowest AD wins: ${two.map((x) => `${x} ${ad[x]}`).join(', ')}.`);
    },
  },
  'acl-match': {
    title: 'Which ACL line matches this packet?',
    gen: (r) => {
      const net = `10.${r.int(1, 50)}.${r.int(0, 255)}`;
      type Pk = { proto: string; src: string; dst: string; port: number };
      const inNet = (ip: string) => ip.startsWith(net + '.');
      const lines: { text: string; act: string; proto: string; src: (ip: string) => boolean; srcT: string; dst: (ip: string) => boolean; dstT: string; port?: number }[] = [
        { text: `deny tcp ${net}.0 0.0.0.255 host 192.168.30.50 eq 22`, act: 'deny', proto: 'tcp', src: inNet, srcT: `${net}.0/24`, dst: (d) => d === '192.168.30.50', dstT: 'host 192.168.30.50', port: 22 },
        { text: `permit tcp ${net}.0 0.0.0.127 any eq 443`, act: 'permit', proto: 'tcp', src: (ip) => inNet(ip) && Number(ip.split('.')[3]) < 128, srcT: `${net}.0 - ${net}.127 (wildcard 0.0.0.127)`, dst: () => true, dstT: 'any', port: 443 },
        { text: `permit udp any host 192.168.30.53 eq 53`, act: 'permit', proto: 'udp', src: () => true, srcT: 'any', dst: (d) => d === '192.168.30.53', dstT: 'host 192.168.30.53', port: 53 },
        { text: `deny ip host ${net}.66 any`, act: 'deny', proto: 'ip', src: (ip) => ip === `${net}.66`, srcT: `host ${net}.66`, dst: () => true, dstT: 'any' },
        { text: `permit icmp any any echo`, act: 'permit', proto: 'icmp', src: () => true, srcT: 'any', dst: () => true, dstT: 'any' },
      ];
      const miss = (l: (typeof lines)[0], p: Pk) =>
        l.proto !== 'ip' && l.proto !== p.proto ? `it matches only ${l.proto.toUpperCase()}, and this packet is ${p.proto.toUpperCase()}`
          : !l.src(p.src) ? `its source is ${l.srcT}, and ${p.src} is outside that`
          : !l.dst(p.dst) ? `its destination is ${l.dstT}, not ${p.dst}`
          : l.port !== undefined && l.port !== p.port ? `it matches port ${l.port}, and this packet goes to port ${p.port}` : '';
      const order = r.shuffle(lines);
      const pk: Pk = r.pick([
        { proto: 'tcp', src: `${net}.${r.int(1, 126)}`, dst: '192.168.30.50', port: 22 },
        { proto: 'tcp', src: `${net}.${r.int(1, 200)}`, dst: '203.0.113.80', port: 443 },
        { proto: 'udp', src: `${net}.${r.int(1, 254)}`, dst: '192.168.30.53', port: 53 },
        { proto: 'tcp', src: `${net}.66`, dst: '203.0.113.80', port: 443 },
        { proto: 'icmp', src: `${net}.66`, dst: '192.168.30.50', port: 0 },
        { proto: 'tcp', src: `${net}.${r.int(130, 250)}`, dst: '192.168.30.50', port: 80 },
      ]);
      const idx = order.findIndex((l) => !miss(l, pk));
      const opts = order.map((l, i) => `Line ${(i + 1) * 10}: ${l.act}`).concat('No line matches: implicit deny');
      const answer = idx >= 0 ? idx : opts.length - 1;
      const notes = opts.map((_, i) => {
        if (i === answer) return '';
        if (i === order.length) return `Line ${(idx + 1) * 10} matches first, so the implicit deny at the end is never reached.`;
        const why = miss(order[i], pk);
        if (!why) return `Line ${(i + 1) * 10} also matches, but line ${(idx + 1) * 10} is checked first. The first match decides; later lines are never read.`;
        return `Line ${(i + 1) * 10} does not match: ${why}.`;
      });
      const desc = pk.proto === 'icmp' ? `ICMP echo from ${pk.src} to ${pk.dst}` : `${pk.proto.toUpperCase()} from ${pk.src} to ${pk.dst} port ${pk.port}`;
      void opts; void answer; void notes;
      return {
        type: 'short', kind: 'text',
        prompt: `Extended ACL:\n\n\`\`\`\n${order.map((l, i) => `${(i + 1) * 10} ${l.text}`).join('\n')}\n\`\`\`\n\nPacket: **${desc}**. Which line decides it? (its sequence number, or "implicit" for the implicit deny)`,
        answer: idx >= 0 ? [String((idx + 1) * 10)] : ['implicit', 'implicit deny', 'none'], shape: 'predict', concept: 'acl-match',
        explain: idx >= 0 ? `Lines are checked top-down and the first match decides. ${order.slice(0, idx).map((l, i) => `Line ${(i + 1) * 10} misses (${miss(l, pk)}).`).join(' ')} Line ${(idx + 1) * 10} matches, so the packet is ${order[idx].act === 'deny' ? 'dropped' : 'permitted'}.` : `No line matches (${order.map((l, i) => `${(i + 1) * 10}: ${miss(l, pk)}`).join('; ')}), so the invisible "deny any" at the end drops it.`,
        tags: ['acl'],
      };
    },
  },
  'wildcard-match': {
    title: 'Does the address match the wildcard?',
    gen: (r) => {
      const p = r.pick([24, 25, 26, 27, 28, 30]);
      const net = networkOf(`10.${r.int(0, 255)}.${r.int(0, 255)}.${r.int(0, 255)}`, p);
      const size = 2 ** (32 - p);
      const inside = r.next() < 0.5;
      const ip = intToIp(ipToInt(net) + (inside ? r.int(0, size - 1) : size + r.int(0, 50)));
      const rng_ = `${net} - ${broadcastOf(net, p)}`;
      if (r.next() < 0.5)
        return { type: 'short', kind: 'ip', prompt: `What is the highest address matched by \`${net} ${wildcardOf(p)}\`?`, answer: [broadcastOf(net, p)], explain: `${net} ${wildcardOf(p)} = ${net}/${p}, i.e. ${rng_}. The 1 bits of the wildcard are "don't care", so they can all be 1: that gives the last address.`, shape: 'explain', concept: 'wildcard-match', tags: ['acl'] };
      return { type: 'short', kind: 'text', prompt: `Does **${ip}** match \`${net} ${wildcardOf(p)}\`? (yes or no)`, answer: [inside ? 'yes' : 'no'], explain: `${net} ${wildcardOf(p)} = ${net}/${p}, i.e. ${rng_}. Wildcard 0 bits must match, 1 bits are ignored, so ${ip} is ${inside ? 'inside' : 'outside'} that range.`, shape: 'predict', concept: 'wildcard-match', tags: ['acl'] };
    },
  },
  'ipv6-compress': {
    title: 'IPv6 compression and expansion',
    gen: (r) => {
      const groups = Array.from({ length: 8 }, () => (r.next() < 0.45 ? 0 : r.next() < 0.3 ? r.int(1, 0xff) : r.int(0, 0xffff)));
      groups[0] = r.pick([0x2001, 0xfe80, 0x2001, 0xfd00]);
      if (groups[0] === 0x2001) groups[1] = 0xdb8;
      const full = groups.map((g) => g.toString(16).padStart(4, '0')).join(':');
      const short = compress6(full);
      return r.next() < 0.6
        ? { type: 'short', kind: 'text', prompt: `Write **${full}** in its shortest valid form.`, answer: [short], explain: `Drop leading zeros in each group and replace the longest run of all-zero groups (leftmost on a tie) with "::": ${short}.`, tags: ['ipv6'] }
        : { type: 'short', kind: 'text', prompt: `Expand **${short}** to all 8 groups of 4 hex digits.`, answer: [full], explain: `"::" stands for as many 0000 groups as needed to make 8: ${full}.`, tags: ['ipv6'] };
    },
  },
  'eui64': {
    title: 'SLAAC with EUI-64',
    gen: (r) => {
      const mac = [r.pick([0x00, 0x0c, 0x50, 0xa0, 0x3c]), ...Array.from({ length: 5 }, () => r.int(0, 255))];
      const macStr = `${hex2(mac[0])}${hex2(mac[1])}.${hex2(mac[2])}${hex2(mac[3])}.${hex2(mac[4])}${hex2(mac[5])}`;
      const prefix = r.pick(['2001:db8:10:1', '2001:db8:acad:20', 'fe80:0:0:0']);
      const addr = compress6(expand6(`${prefix}:${eui64(macStr)}`)!);
      return { type: 'short', kind: 'ipv6', prompt: `Interface MAC **${macStr}**, prefix **${prefix.startsWith('fe80') ? 'fe80::/64 (link-local)' : `${compress6(expand6(prefix + '::')!)}/64`}**. What address does EUI-64 produce?`, answer: [addr], explain: `Split the MAC, insert FFFE in the middle, flip bit 7 of the first byte (${hex2(mac[0])} -> ${hex2(mac[0] ^ 2)}): interface ID ${eui64(macStr)}. Address ${addr}.`, tags: ['ipv6'] };
    },
  },
  'ipv6-type': {
    title: 'IPv6 address types',
    gen: (r) => {
      const types = [
        ['Global unicast', () => `2001:db8:${r.int(1, 0xffff).toString(16)}::${r.int(1, 0xff).toString(16)}`],
        ['Global unicast', () => `2${r.int(0, 0xfff).toString(16).padStart(3, '0')}:${r.int(1, 0xffff).toString(16)}::1`],
        ['Link-local', () => `fe80::${r.int(1, 0xffff).toString(16)}:${r.int(1, 0xffff).toString(16)}`],
        ['Unique local', () => `fd${r.int(0, 0xff).toString(16).padStart(2, '0')}:${r.int(1, 0xffff).toString(16)}::${r.int(1, 99)}`],
        ['Multicast', () => r.pick(['ff02::1', 'ff02::2', 'ff02::5', 'ff02::1:ff00:1', 'ff05::2'])],
        ['Loopback', () => '::1'],
        ['Unspecified', () => '::'],
      ] as const;
      const [t, f] = r.pick(types);
      const pre: Record<string, string> = { 'Global unicast': '2 or 3 (2000::/3)', 'Link-local': 'fe80 (fe80::/10)', 'Unique local': 'fc or fd (fc00::/7)', Multicast: 'ff (ff00::/8)', Loopback: 'exactly ::1', Unspecified: 'exactly :: (all zeros)' };
      const addr = f();
      const accept: Record<string, string[]> = { 'Global unicast': ['global unicast', 'global', 'gua', 'global unicast address'], 'Link-local': ['link-local', 'link local', 'lla'], 'Unique local': ['unique local', 'unique-local', 'ula'], Multicast: ['multicast'], Loopback: ['loopback'], Unspecified: ['unspecified'] };
      return { type: 'short', kind: 'text', prompt: `Type the IPv6 address type of **${addr}** (global unicast, link-local, unique local, multicast, loopback or unspecified).`, answer: accept[t], explain: `${addr} is ${t.toLowerCase()}: it starts with ${pre[t]}. Read the first hex digits: 2/3 global unicast, fe80 link-local, fc/fd unique local, ff multicast; ::1 loopback, :: unspecified.`, concept: 'ipv6-type' };
    },
  },
  'stp-root': {
    title: 'STP root bridge election',
    gen: (r) => {
      const vlan = r.pick([1, 10, 20]);
      const sw = ['SW1', 'SW2', 'SW3', 'SW4'].map((n) => ({ n, prio: r.pick([32768, 32768, 32768, 28672, 24576, 4096]) + vlan, mac: macOf(r) }));
      const best = (xs: typeof sw) => [...xs].sort((a, b) => a.prio - b.prio || a.mac.localeCompare(b.mac))[0];
      const root = best(sw);
      const why = (s: (typeof sw)[0], w: (typeof sw)[0]) => (s.prio === w.prio ? `Same priority as ${w.n} (${s.prio}), so the MAC decides: ${s.mac} is higher than ${w.mac}.` : `Priority ${s.prio} is higher than ${w.n}'s ${w.prio}. Priority is compared before the MAC.`);
      const list = (xs: typeof sw) => xs.map((s) => `- ${s.n}: priority ${s.prio}, MAC ${s.mac}`).join('\n');
      const explain = `Lowest bridge ID wins: lowest priority first, then lowest MAC as the tie-breaker. ${root.n} has priority ${root.prio}${sw.some((s) => s !== root && s.prio === root.prio) ? ` and the lowest MAC among those tied (${root.mac})` : ', the lowest'}. The priority shown includes the VLAN number (extended system ID: base + ${vlan}).`;
      const step1 = { type: 'short' as const, kind: 'text' as const, prompt: 'Which switch becomes root bridge? (name, e.g. SW1)', answer: [root.n], explain };
      void why;
      // What if: the admin lowers the priority of the switch that would lose by the most.
      const target = [...sw].filter((s) => s !== root).sort((a, b) => b.prio - a.prio || b.mac.localeCompare(a.mac))[0];
      const after = sw.map((s) => (s === target ? { ...s, prio: 4096 + vlan } : s));
      const root2 = best(after);
      const step2 = {
        type: 'short' as const, kind: 'text' as const, prompt: `The admin now runs \`spanning-tree vlan ${vlan} priority 4096\` on **${target.n}**. Which switch is root now? (name)`, answer: [root2.n], explain: `${target.n} now has priority ${4096 + vlan}. ${root2 === after.find((s) => s.n === target.n) ? `${after.some((s) => s.n !== target.n && s.prio === 4096 + vlan) ? 'That ties for the lowest priority and its MAC is lower' : 'That is the lowest'}, so ${target.n} becomes root. The election reruns as soon as a better BPDU appears.` : `${root2.n} still has a lower bridge ID (${root2.prio}, ${root2.mac}), so it stays root.`}`,
      };
      return { ...step1, prompt: `VLAN ${vlan} bridge IDs:\n\n${list(sw)}`, shape: 'predict', concept: 'stp-root', tags: ['stp'], parts: [step1, step2] };
    },
  },
  'stp-cost': {
    title: 'STP path cost',
    gen: (r) => {
      const cost: Record<string, number> = { '10 Mbps': 100, '100 Mbps': 19, '1 Gbps': 4, '10 Gbps': 2 };
      const hops = Array.from({ length: r.int(1, 3) }, () => r.pick(Object.keys(cost)));
      const total = hops.reduce((a, h) => a + cost[h], 0);
      return { type: 'short', kind: 'number', prompt: `SW4 reaches the root through ${hops.length} link(s): ${hops.join(' then ')} (short-mode STP costs). What is SW4's root path cost on that path?`, answer: [String(total)], explain: `Costs: 10M=100, 100M=19, 1G=4, 10G=2. ${hops.map((h) => cost[h]).join(' + ')} = ${total}.` };
    },
  },
  'ospf-rid': {
    title: 'OSPF router ID selection',
    gen: (r) => {
      const ifs = Array.from({ length: 3 }, () => `10.${r.int(0, 254)}.${r.int(0, 254)}.${r.int(1, 254)}`);
      const loops = r.next() < 0.6 ? Array.from({ length: r.int(1, 2) }, () => `${r.int(1, 9)}.${r.int(1, 9)}.${r.int(1, 9)}.${r.int(1, 9)}`) : [];
      const cfg = r.next() < 0.25 ? `${r.int(1, 99)}.${r.int(1, 99)}.${r.int(1, 99)}.${r.int(1, 99)}` : null;
      const hi = (xs: string[]) => [...xs].sort((a, b) => ipToInt(b) - ipToInt(a))[0];
      const rid = cfg ?? (loops.length ? hi(loops) : hi(ifs));
      return {
        type: 'short', kind: 'ip',
        prompt: `R1 has interfaces up: ${ifs.map((x, i) => `G0/${i} ${x}`).join(', ')}${loops.length ? `; loopbacks ${loops.map((x, i) => `Lo${i} ${x}`).join(', ')}` : '; no loopbacks'}${cfg ? `; and \`router-id ${cfg}\` under router ospf` : ''}. What is R1's OSPF router ID?`,
        answer: [rid],
        explain: 'Order: configured router-id, else the highest IP on an up loopback, else the highest IP on an up physical interface.',
      };
    },
  },
  'ospf-dr': {
    title: 'OSPF DR/BDR election',
    gen: (r) => {
      const rids: string[] = [];
      const rs = ['R1', 'R2', 'R3', 'R4'].map((n) => {
        const prio = r.pick([1, 1, 1, 0, 10, 255]);
        let rid = '';
        while (!rid || rids.includes(rid)) rid = `${r.int(1, 9)}.${r.int(1, 9)}.${r.int(1, 9)}.${r.int(1, 9)}`; // router IDs are unique
        rids.push(rid);
        return { n, prio, rid };
      });
      const elig = rs.filter((x) => x.prio > 0).sort((a, b) => b.prio - a.prio || ipToInt(b.rid) - ipToInt(a.rid));
      const askBdr = r.next() < 0.4 && elig.length > 1;
      const right = elig.length ? (askBdr ? elig[1].n : elig[0].n) : 'None';
      const win = rs.find((x) => x.n === right);
      const note = (o: string) => {
        const x = rs.find((y) => y.n === o);
        if (!x) return 'At least one router has a priority above 0, so an election happens.';
        if (x.prio === 0) return `${x.n} has priority 0: it never becomes DR or BDR.`;
        if (askBdr && x === elig[0]) return `${x.n} has the best priority/router ID, so it becomes the DR, not the BDR. The BDR is the runner-up.`;
        if (!win) return '';
        return x.prio === win.prio ? `Same priority as ${win.n} (${x.prio}), so the router ID decides: ${x.rid} is lower than ${win.rid}.` : `Priority ${x.prio} is lower than ${win.n}'s ${win.prio}. Priority is compared before the router ID.`;
      };
      const typed = <T extends Partial<PracticeItem>>(q: T): T => { const { options, notes: _n, answer, ...rest } = q; return { ...rest, type: 'short', kind: 'text', answer: [String(options![answer as number]).toLowerCase() === 'none' ? 'none' : options![answer as number]] } as unknown as T; };
      const it = noted(mcq(r, `Four routers come up at the same time on one Ethernet segment:\n\n${rs.map((x) => `- ${x.n}: priority ${x.prio}, router ID ${x.rid}`).join('\n')}\n\nWhich router becomes the **${askBdr ? 'BDR' : 'DR'}**?`, right, rs.map((x) => x.n).filter((x) => x !== right), `Highest priority wins, then highest router ID. Priority 0 never becomes DR or BDR. ${elig.length ? `Order here: ${elig.map((x) => `${x.n} (${x.prio}, ${x.rid})`).join(' > ')}.` : 'Every router has priority 0, so there is no DR and the routers stay in 2-WAY.'} (Elections are not pre-emptive: this assumes they start together.)`), note, { shape: 'predict', concept: 'ospf-dr', tags: ['ospf'] });
      if (!elig.length || r.next() < 0.5) return typed({ ...it, prompt: it.prompt.replace(/\?$/, '? (type the router name, or none)') });
      // What if: the DR goes down. The BDR is promoted; it is not a fresh election.
      const dr = elig[0], bdr = elig[1];
      if (!bdr) return typed({ ...it, prompt: it.prompt.replace(/\?$/, '? (type the router name, or none)') });
      const step2 = noted(mcq(r, `Later, **${dr.n}** (the DR) loses power. Which router is DR now?`, bdr.n, rs.map((x) => x.n).filter((x) => x !== bdr.n), `The BDR (${bdr.n}) takes over as DR at once; that is what the BDR is for. A new BDR is then elected among the rest. Nothing pre-empts: even a higher priority router joining later waits.`), (o) => (o === dr.n ? `${dr.n} is down, so it cannot be DR.` : rs.find((y) => y.n === o)?.prio === 0 ? `${o} has priority 0: never DR or BDR.` : `${o} is not the BDR. The BDR is promoted, there is no new DR election.`));
      const top = it.prompt.split('\n\nWhich router')[0];
      return { ...it, prompt: top, parts: [typed({ ...it, prompt: `Which router becomes the **${askBdr ? 'BDR' : 'DR'}**? (type the name)` }), typed({ ...step2, prompt: step2.prompt + ' (type the name)' })] };
    },
  },
  'ospf-cost': {
    title: 'OSPF interface cost',
    gen: (r) => {
      const ref = r.pick([100, 100, 1000, 10000, 40000, 100000]);
      const bw = r.pick([10, 100, 1000, 2500, 10000, 25000, 40000, 100000]);
      const cost = Math.max(1, Math.floor(ref / bw));
      const name = (m: number) => (m >= 1000 ? `${m / 1000} Gbps` : `${m} Mbps`);
      return { type: 'short', kind: 'number', prompt: `Reference bandwidth ${name(ref)}${ref === 100 ? ' (default)' : ''}. What OSPF cost does a **${name(bw)}** interface get?`, answer: [String(cost)], explain: `cost = reference / interface bandwidth = ${ref}/${bw}${cost === 1 && ref / bw < 1 ? ', rounded up to the minimum of 1' : ''} = ${cost}.` };
    },
  },
  'port-numbers': {
    title: 'Well-known ports and transports',
    gen: (r) => {
      const ports: [string, string, string][] = [
        ['SSH', '22', 'TCP'], ['Telnet', '23', 'TCP'], ['DNS queries', '53', 'UDP'], ['DHCP server', '67', 'UDP'], ['DHCP client', '68', 'UDP'], ['TFTP', '69', 'UDP'],
        ['HTTP', '80', 'TCP'], ['HTTPS', '443', 'TCP'], ['NTP', '123', 'UDP'], ['SNMP agent (get/set)', '161', 'UDP'], ['SNMP traps', '162', 'UDP'], ['Syslog', '514', 'UDP'],
        ['SMTP', '25', 'TCP'], ['TACACS+', '49', 'TCP'], ['RADIUS authentication', '1812', 'UDP'], ['FTP control', '21', 'TCP'], ['BGP', '179', 'TCP'],
      ];
      const [svc, port, tr] = r.pick(ports);
      return r.next() < 0.65
        ? { type: 'short', kind: 'number', prompt: `What destination port does **${svc}** use?`, answer: [port], explain: `${svc}: ${tr} ${port}.` }
        : mcq(r, `Which transport does **${svc}** use by default?`, tr, [tr === 'TCP' ? 'UDP' : 'TCP', 'Neither: it runs directly over IP'], `${svc}: ${tr} ${port}.`);
    },
  },
  'syslog-severity': {
    title: 'Syslog severity levels',
    gen: (r) => {
      const lv = ['Emergency', 'Alert', 'Critical', 'Error', 'Warning', 'Notice', 'Informational', 'Debugging'];
      const n = r.int(0, 7);
      return r.next() < 0.5
        ? { type: 'short', kind: 'number', prompt: `What number is syslog severity **${lv[n]}**?`, answer: [String(n)], explain: lv.map((x, i) => `${i} ${x}`).join(', ') + '. Mnemonic: "Every Awesome Cisco Engineer Will Need Ice cream Daily".' }
        : (n === 0
          ? mcq(r, '`logging trap 0` sends which messages to the syslog server?', 'Only severity 0 (Emergency)', ['Every severity from 0 to 7', 'Severity 1 to 7 (less severe)', 'Severity 0 and 1 only'], 'A level includes itself and everything more severe; nothing is more severe than 0.')
          : n === 7
          ? mcq(r, '`logging trap 7` sends which messages to the syslog server?', 'Every severity from 0 to 7', ['Only severity 7 (Debugging)', 'Severity 0 to 6 only', 'Nothing: 7 turns logging off'], 'Debugging (7) is the least severe level, so it includes everything.')
          : mcq(r, `\`logging trap ${n}\` sends which messages to the syslog server?`, `Severity 0 to ${n} (${lv[n]} and worse)`, [`Only severity ${n} messages`, `Severity ${n} to 7 (less severe)`, 'Every severity from 0 to 7'], 'A level includes itself and everything more severe (lower numbers).'));
    },
  },
};

Object.assign(generators, generators2, generators3);
for (const [k, g] of Object.entries({ ...labGenerators, ...tsGenerators })) {
  generators[k] = g;
  GEN_LEVEL[k] = g.level;
}

export function generate(type: string, seed: number): PracticeItem {
  const g = generators[type];
  if (!g) throw new Error(`Unknown generator ${type}`);
  return { id: `gen:${type}:${seed}`, ...enrich(type, g.gen(rng(seed)), rng(seed ^ 0x5bd1e995)) };
}
