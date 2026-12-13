// Generators: each builds a fresh, auto-checkable practice item from a seed.
// The same seed always gives the same item, so an attempt can be re-checked later.
import { rng, type Rng } from './rng.js';
import type { PracticeItem } from './types.js';
import { intToIp, ipToInt, maskOf, wildcardOf, networkOf, broadcastOf, usableHosts, inSubnet } from './ipv4.js';
import { expand6, compress6, eui64 } from './ipv6.js';
import { generators2 } from './generators2.js';
import { labGenerators } from './generators-lab.js';
import { tsGenerators } from './generators-ts.js';
import { GEN_LEVEL } from './levels.js';
import { enrich } from './enrich.js';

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
const hex2 = (n: number) => n.toString(16).padStart(2, '0');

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
      if (q === 0) return { type: 'short', kind: 'ip', prompt: `Write **/${p}** as a dotted-decimal subnet mask.`, answer: [maskOf(p)], explain: `/${p} = ${p} one-bits = ${maskOf(p)}.` };
      if (q === 1) return { type: 'short', kind: 'prefix', prompt: `What prefix length is the mask **${maskOf(p)}**?`, answer: [`/${p}`, String(p)], explain: `${maskOf(p)} has ${p} one-bits, so /${p}.` };
      return { type: 'short', kind: 'ip', prompt: `What wildcard mask matches a whole **/${p}** subnet (as used in ACLs and OSPF network statements)?`, answer: [wildcardOf(p)], explain: `Wildcard = 255.255.255.255 - mask ${maskOf(p)} = ${wildcardOf(p)}.` };
    },
  },
  'hosts-to-prefix': {
    title: 'Smallest subnet for N hosts',
    gen: (r) => {
      const hosts = r.pick([2, 5, 6, 12, 14, 20, 28, 30, 45, 60, 62, 100, 120, 126, 200, 250, 254, 300, 500, 1000]);
      let p = 30;
      while (usableHosts(p) < hosts) p--;
      return { type: 'short', kind: 'prefix', prompt: `A LAN needs **${hosts}** usable host addresses. What is the longest prefix (smallest subnet) that fits?`, answer: [`/${p}`, String(p)], explain: `/${p} gives ${usableHosts(p)} usable hosts${p < 30 ? `; /${p + 1} would give only ${usableHosts(p + 1)}` : ''}.`, tags: ['subnetting'] };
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
      return mcq(r, `Which subnet contains **${ip}**?`, right, chosen.filter((s) => s !== target).map((s) => `${s}/${p}`), `Block size for /${p} is ${size}; ${ip} falls in ${target} - ${broadcastOf(target, p)}.`);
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
        parts: [rangeQ, { ...q, prompt: 'What does it ARP for first?' }],
      };
    },
  },
  'binary-octet': {
    title: 'Binary and decimal octets',
    gen: (r) => {
      const n = r.pick([0, 128, 192, 224, 240, 248, 252, 254, 255, r.int(1, 254), r.int(1, 254)]);
      const b = n.toString(2).padStart(8, '0');
      return r.next() < 0.5
        ? { type: 'short', kind: 'number', prompt: `Convert binary **${b}** to decimal.`, answer: [String(n)], explain: `${b} = ${n}.` }
        : { type: 'short', kind: 'text', prompt: `Convert **${n}** to an 8-bit binary number.`, answer: [b], explain: `${n} = ${b}.` };
    },
  },
  'mac-forward': {
    title: 'Switch forwarding decision (MAC table)',
    gen: (r) => {
      const ports = ['Fa0/1', 'Fa0/2', 'Fa0/3', 'Fa0/4', 'Fa0/5'];
      const vlanOf: Record<string, number> = {};
      for (const p of ports) vlanOf[p] = r.pick([10, 10, 20]);
      const macs = ports.map(() => macOf(r));
      const table = ports.filter(() => r.next() < 0.6).map((p) => ({ mac: macs[ports.indexOf(p)], port: p, vlan: vlanOf[p] }));
      const inPort = r.pick(ports);
      const v = vlanOf[inPort];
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
      const vlanRows = ports.map((p) => `${p}: VLAN ${vlanOf[p]}`).join(', ');
      return {
        type: 'short', kind: 'list',
        prompt: `Access ports: ${vlanRows}.\n\nMAC table:\n\n| VLAN | MAC | Port |\n|---|---|---|\n${rows}\n\nA frame arrives on **${inPort}** with destination MAC **${dst}**. Out which port(s) does the switch send it? (comma-separated, or "none")`,
        answer: out.length ? [out.join(',')] : ['none'],
        explain: dst === 'ffff.ffff.ffff' ? `Broadcast: flooded to every other port in VLAN ${v}.` : out.length === 1 && table.some((e) => e.mac === dst) ? `Known unicast in VLAN ${v}: forwarded only to ${out[0]}.` : `Unknown unicast: flooded to every other port in VLAN ${v}${out.length ? '' : ' (there are none)'}.`,
        tags: ['switching'],
      };
    },
  },
  'trunk-pass': {
    title: 'Does the frame cross the trunk, tagged or not?',
    gen: (r) => {
      const allowed = r.shuffle([10, 20, 30, 40, 99]).slice(0, r.int(2, 4)).sort((a, b) => a - b);
      const native = r.pick([1, 99, 999]);
      const vlan = r.pick([10, 20, 30, 40, 99]);
      const allowedAll = native === 99 ? allowed : allowed;
      const passes = allowedAll.includes(vlan);
      const right = !passes ? 'Dropped: the VLAN is not allowed on the trunk' : vlan === native ? 'Crosses untagged (it is the native VLAN)' : `Crosses with an 802.1Q tag, VLAN ${vlan}`;
      return mcq(
        r,
        `SW1 Gi0/1 is a trunk: \`switchport trunk allowed vlan ${allowed.join(',')}\`, \`switchport trunk native vlan ${native}\`. PC on an access port in **VLAN ${vlan}** sends a broadcast. What happens on Gi0/1?`,
        right,
        ['Dropped: the VLAN is not allowed on the trunk', 'Crosses untagged (it is the native VLAN)', `Crosses with an 802.1Q tag, VLAN ${vlan}`, 'Crosses with an 802.1Q tag, VLAN 1'],
        `Allowed: ${allowed.join(',')}; native ${native}. ${passes ? (vlan === native ? 'Native VLAN frames go untagged.' : 'Allowed non-native VLANs are tagged.') : `VLAN ${vlan} is not in the allowed list.`}`,
      );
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
          ...base, ...first,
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
      const lines = [
        { text: `deny tcp ${net}.0 0.0.0.255 host 192.168.30.50 eq 22`, m: (p: any) => p.proto === 'tcp' && p.src.startsWith(net + '.') && p.dst === '192.168.30.50' && p.port === 22, act: 'deny' },
        { text: `permit tcp ${net}.0 0.0.0.127 any eq 443`, m: (p: any) => p.proto === 'tcp' && p.src.startsWith(net + '.') && Number(p.src.split('.')[3]) < 128 && p.port === 443, act: 'permit' },
        { text: `permit udp any host 192.168.30.53 eq 53`, m: (p: any) => p.proto === 'udp' && p.dst === '192.168.30.53' && p.port === 53, act: 'permit' },
        { text: `deny ip host ${net}.66 any`, m: (p: any) => p.src === `${net}.66`, act: 'deny' },
        { text: `permit icmp any any echo`, m: (p: any) => p.proto === 'icmp', act: 'permit' },
      ];
      const order = r.shuffle(lines);
      const pk = r.pick([
        { proto: 'tcp', src: `${net}.${r.int(1, 126)}`, dst: '192.168.30.50', port: 22 },
        { proto: 'tcp', src: `${net}.${r.int(1, 200)}`, dst: '203.0.113.80', port: 443 },
        { proto: 'udp', src: `${net}.${r.int(1, 254)}`, dst: '192.168.30.53', port: 53 },
        { proto: 'tcp', src: `${net}.66`, dst: '203.0.113.80', port: 443 },
        { proto: 'icmp', src: `${net}.66`, dst: '192.168.30.50', port: 0 },
        { proto: 'tcp', src: `${net}.${r.int(130, 250)}`, dst: '192.168.30.50', port: 80 },
      ]);
      const idx = order.findIndex((l) => l.m(pk));
      const opts = order.map((l, i) => `Line ${(i + 1) * 10}: ${l.act}`).concat('No line matches: implicit deny');
      const right = idx >= 0 ? opts[idx] : opts[opts.length - 1];
      const desc = pk.proto === 'icmp' ? `ICMP echo from ${pk.src} to ${pk.dst}` : `${pk.proto.toUpperCase()} from ${pk.src} to ${pk.dst} port ${pk.port}`;
      return {
        type: 'mcq',
        prompt: `Extended ACL:\n\n\`\`\`\n${order.map((l, i) => `${(i + 1) * 10} ${l.text}`).join('\n')}\n\`\`\`\n\nPacket: **${desc}**. Which line decides it?`,
        options: opts, answer: opts.indexOf(right),
        explain: idx >= 0 ? `Lines are checked top-down; line ${(idx + 1) * 10} is the first match, so the packet is ${order[idx].act === 'deny' ? 'dropped' : 'permitted'}.` : 'No line matches, so the invisible "deny any" at the end drops it.',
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
      return mcq(r, `Does **${ip}** match \`${net} ${wildcardOf(p)}\`?`, inside ? 'Yes' : 'No', [inside ? 'No' : 'Yes', 'Only if the ACL is extended'], `${net} ${wildcardOf(p)} = ${net}/${p}, i.e. ${net} - ${broadcastOf(net, p)}.`);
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
      return mcq(r, `What type of IPv6 address is **${f()}**?`, t, ['Global unicast', 'Link-local', 'Unique local', 'Multicast', 'Loopback'].filter((x) => x !== t), 'Global unicast 2000::/3, link-local fe80::/10, unique local fc00::/7 (fd.. in practice), multicast ff00::/8, loopback ::1, unspecified ::.');
    },
  },
  'stp-root': {
    title: 'STP root bridge election',
    gen: (r) => {
      const vlan = r.pick([1, 10, 20]);
      const sw = ['SW1', 'SW2', 'SW3', 'SW4'].map((n) => ({ n, prio: r.pick([32768, 32768, 32768, 28672, 24576, 4096]) + vlan, mac: macOf(r) }));
      const root = [...sw].sort((a, b) => a.prio - b.prio || a.mac.localeCompare(b.mac))[0];
      return mcq(r, `VLAN ${vlan} bridge IDs:\n\n${sw.map((s) => `- ${s.n}: priority ${s.prio}, MAC ${s.mac}`).join('\n')}\n\nWhich switch becomes root bridge?`, root.n, sw.filter((s) => s !== root).map((s) => s.n), 'Lowest bridge ID wins: lowest priority first, then lowest MAC address as the tie-breaker.');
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
      return mcq(r, `Four routers come up at the same time on one Ethernet segment:\n\n${rs.map((x) => `- ${x.n}: priority ${x.prio}, router ID ${x.rid}`).join('\n')}\n\nWhich router becomes the **${askBdr ? 'BDR' : 'DR'}**?`, right, rs.map((x) => x.n).filter((x) => x !== right), 'Highest priority wins, then highest router ID. Priority 0 never becomes DR or BDR. (Elections are not pre-emptive: this assumes they start together.)');
    },
  },
  'ospf-cost': {
    title: 'OSPF interface cost',
    gen: (r) => {
      const ref = r.pick([100, 100, 1000, 10000]);
      const bw = r.pick([10, 100, 1000, 10000]);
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

Object.assign(generators, generators2);
for (const [k, g] of Object.entries({ ...labGenerators, ...tsGenerators })) {
  generators[k] = g;
  GEN_LEVEL[k] = g.level;
}

export function generate(type: string, seed: number): PracticeItem {
  const g = generators[type];
  if (!g) throw new Error(`Unknown generator ${type}`);
  return { id: `gen:${type}:${seed}`, ...enrich(type, g.gen(rng(seed)), rng(seed ^ 0x5bd1e995)) };
}
