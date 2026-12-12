// Lab task generators for the ccna-routing lab (FRR routers R1-R3, PC1, SRV1).
// Each seed gives a different task (addresses, routers, costs, IDs) with auto-checks
// that run read-only commands through the lab helper. Tasks build on the lab's
// running state, so each one says what it assumes and hints how to get there.
import type { Rng } from './rng.js';
import type { PracticeItem } from './types.js';

type Gen = (r: Rng) => Omit<PracticeItem, 'id'>;
const LAB = 'ccna-routing';
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

// Direct links: [routerA, ifA, ipA, routerB, ifB, ipB]
const LINKS = [
  ['R1', 'eth1', '10.0.12.1', 'R2', 'eth1', '10.0.12.2'],
  ['R2', 'eth2', '10.0.23.1', 'R3', 'eth1', '10.0.23.2'],
  ['R1', 'eth2', '10.0.13.1', 'R3', 'eth2', '10.0.13.2'],
] as const;
/** A random direct neighbour pair: from router `a`, reach router `b` via next hop `nh`. */
const pair = (r: Rng) => {
  const l = r.pick(LINKS);
  return r.next() < 0.5 ? { a: l[0], aIf: l[1], aIp: l[2], b: l[3], bIf: l[4], nh: l[5] } : { a: l[3], aIf: l[4], aIp: l[5], b: l[0], bIf: l[1], nh: l[2] };
};
const lan = (r: Rng) => `10.${r.int(100, 199)}.${r.int(0, 255)}`;

const lab = (prompt: string, checks: NonNullable<PracticeItem['checks']>, hints: string[], level: number, tags: string[]): Omit<PracticeItem, 'id'> => ({
  type: 'lab', lab: LAB, prompt, checks, hints, level, tags,
});
const PING = '[1-9] (packets )?received|Success rate is [1-9]';

export const labGenerators: Record<string, { title: string; level: number; gen: Gen }> = {
  'lab-static-loopback': {
    title: 'Lab: loopback + static route to it',
    level: 3,
    gen: (r) => {
      const p = pair(r);
      const host = r.next() < 0.5;
      const net = lan(r);
      const addr = `${net}.1`;
      const pfx = host ? `${addr}/32` : `${net}.0/24`;
      return lab(
        `On **${p.b}**, add the address **${addr}/${host ? 32 : 24}** to interface \`lo\`. Then on **${p.a}** add a static route to **${pfx}** via ${p.b} (next hop ${p.nh}) and ping ${addr} from ${p.a}.`,
        [
          { node: p.b, command: 'show ip route', expect: `C>\\* ${esc(pfx)}|${esc(addr)}/${host ? 32 : 24}`, label: `${p.b} has ${addr} on its loopback` },
          { node: p.a, command: 'show ip route', expect: `S>\\* ${esc(pfx)} \\[1/0\\] via ${esc(p.nh)}`, label: `${p.a} routes ${pfx} via ${p.nh}` },
          { node: p.a, command: `ping ${addr}`, expect: PING, label: `${p.a} reaches ${addr}` },
        ],
        [`${p.b}: configure terminal / interface lo / ip address ${addr}/${host ? 32 : 24}`, `${p.a}: ip route ${pfx} ${p.nh}`, `The reply comes back from ${p.b} to ${p.aIp}, which ${p.b} has as connected, so no return route is needed.`],
        3,
        ['static'],
      );
    },
  },
  'lab-default-route': {
    title: 'Lab: default route',
    level: 3,
    gen: (r) => {
      const p = pair(r);
      return lab(
        `Give **${p.a}** a default route pointing at ${p.b} (next hop **${p.nh}**). Check it with **show ip route static**. Note: this lab's routers also have a management default learned from the kernel (K, AD 0), so your static default (AD 1) is listed but not selected: a nice live example of administrative distance.`,
        // The lab routers also learn a kernel default (AD 0) from the management network, so the static one is
        // installed but not selected: look for it in the static table instead of requiring S>*.
        [{ node: p.a, command: 'show ip route static', expect: `S\\S{0,2} +0\\.0\\.0\\.0/0 \\[1/0\\] via ${esc(p.nh)}`, label: `${p.a} has a static 0.0.0.0/0 via ${p.nh}` }],
        [`${p.a}: configure terminal / ip route 0.0.0.0/0 ${p.nh}`, 'IOS writes the same thing as ip route 0.0.0.0 0.0.0.0 ' + p.nh],
        3,
        ['static', 'default-route'],
      );
    },
  },
  'lab-floating-static': {
    title: 'Lab: floating static backup',
    level: 4,
    gen: (r) => {
      const net = lan(r);
      const ad = r.pick([5, 50, 120, 150, 200, 250]);
      return lab(
        `On **R3** add \`${net}.1/24\` to \`lo\`. On **R1**, route ${net}.0/24 directly to R3 (via 10.0.13.2) as the primary, and add a **floating** backup via R2 (10.0.12.2) with administrative distance **${ad}**. R2 also needs a route to ${net}.0/24 via R3 (10.0.23.2). The primary must stay in use.`,
        [
          { node: 'R1', command: 'show running-config', expect: `ip route ${esc(net)}\\.0/24 10\\.0\\.12\\.2 ${ad}`, label: `Backup via R2 configured with AD ${ad}` },
          { node: 'R1', command: 'show ip route', expect: `S>\\* ${esc(net)}\\.0/24 \\[1/0\\] via 10\\.0\\.13\\.2`, label: 'The direct route via R3 is the one in use' },
          { node: 'R2', command: 'show ip route', expect: `S>\\* ${esc(net)}\\.0/24 .*via 10\\.0\\.23\\.2`, label: `R2 forwards ${net}.0/24 to R3` },
          { node: 'R1', command: `ping ${net}.1`, expect: PING, label: `R1 reaches ${net}.1` },
        ],
        [`R3: interface lo / ip address ${net}.1/24`, `R1: ip route ${net}.0/24 10.0.13.2 and ip route ${net}.0/24 10.0.12.2 ${ad}`, `R2: ip route ${net}.0/24 10.0.23.2`, `Bonus: shut R1 eth2 and the backup should appear with [${ad}/0]. Bring it back up after.`],
        4,
        ['static', 'floating'],
      );
    },
  },
  'lab-ospf-rid': {
    title: 'Lab: set an OSPF router ID',
    level: 3,
    gen: (r) => {
      const rt = r.pick(['R1', 'R2', 'R3']);
      const rid = `${r.int(1, 99)}.${r.int(0, 255)}.${r.int(0, 255)}.${r.int(1, 254)}`;
      return lab(
        `OSPF should be running (area 0 on the router links). Set **${rt}**'s OSPF router ID to **${rid}** and make it take effect. Its neighbours must come back to FULL.`,
        [
          { node: rt, command: 'show ip ospf', expect: `Router ID: ${esc(rid)}`, label: `${rt}'s router ID is ${rid}` },
          { node: rt, command: 'show ip ospf neighbor', expect: 'Full/', label: `${rt} has a FULL neighbour again` },
        ],
        [`${rt}: configure terminal / router ospf / ospf router-id ${rid}`, 'Then in enable mode: clear ip ospf process', 'If OSPF is not running yet: router ospf / network 10.0.0.0/16 area 0 on every router'],
        3,
        ['ospf'],
      );
    },
  },
  'lab-ospf-advertise': {
    title: 'Lab: advertise a loopback in OSPF',
    level: 3,
    gen: (r) => {
      const rt = r.pick(['R2', 'R3']);
      const net = lan(r);
      const other = rt === 'R2' ? 'R3' : 'R2';
      return lab(
        `With OSPF running on the router links: on **${rt}**, add \`${net}.1/32\` to \`lo\` and advertise it in OSPF area 0. **R1** and **${other}** must learn it as an OSPF route (no static routes).`,
        [
          { node: 'R1', command: 'show ip route', expect: `O>\\* ${esc(net)}\\.1/32`, label: `R1 learned ${net}.1/32 from OSPF` },
          { node: other, command: 'show ip route', expect: `O>\\* ${esc(net)}\\.1/32`, label: `${other} learned it too` },
          { node: 'R1', command: `ping ${net}.1`, expect: PING, label: `R1 reaches ${net}.1` },
        ],
        [`${rt}: interface lo / ip address ${net}.1/32`, `${rt}: router ospf / network ${net}.1/32 area 0`],
        3,
        ['ospf'],
      );
    },
  },
  'lab-ospf-cost': {
    title: 'Lab: steer traffic with OSPF cost',
    level: 4,
    gen: (r) => {
      // With default costs the direct R1-R3 link wins (20 vs 30), so the task is always to push traffic the long way round.
      const fromR1 = r.next() < 0.5;
      const cost = r.int(30, 200);
      const rt = fromR1 ? 'R1' : 'R3';
      const lanNet = fromR1 ? '192.168.30.0' : '192.168.10.0';
      const nh = fromR1 ? '10.0.12.2' : '10.0.23.1';
      const host = fromR1 ? ['PC1', '192.168.30.50', 'SRV1'] : ['SRV1', '192.168.10.10', 'PC1'];
      return lab(
        `With OSPF on all links and no static routes: today **${rt}** reaches ${lanNet}/24 over the direct R1-R3 link. Make it go **via R2 (${nh})** instead by setting OSPF cost **${cost}** on ${rt} eth2. Confirm with traceroute from ${host[0]}.`,
        [
          { node: rt, command: 'show ip ospf interface eth2', expect: `Cost: ${cost}\\b`, label: `${rt} eth2 has OSPF cost ${cost}` },
          { node: rt, command: 'show ip route', expect: `O>\\* ${lanNet.replace(/\./g, '\\.')}/24 .*via ${nh.replace(/\./g, '\\.')}`, label: `${rt} now reaches ${lanNet}/24 via R2` },
          { node: host[0], command: `ping ${host[1]}`, expect: '[1-9] packets received', label: `${host[0]} still reaches ${host[2]}` },
        ],
        [`${rt}: interface eth2 / ip ospf cost ${cost}`, 'Path costs: direct = cost(eth2) + LAN (10); via R2 = 10 + 10 + LAN (10) = 30. Default cost per link here is 10.'],
        4,
        ['ospf'],
      );
    },
  },
  'lab-ospf-passive': {
    title: 'Lab: passive interface',
    level: 3,
    gen: (r) => {
      const rt = r.pick(['R1', 'R3']);
      return lab(
        `Stop **${rt}** sending OSPF hellos onto its LAN (eth3) while still advertising the LAN subnet. ${rt === 'R1' ? 'R3' : 'R1'} must still have an OSPF route to it.`,
        [
          { node: rt, command: 'show running-config', expect: 'passive-interface eth3|ip ospf passive', label: `${rt} eth3 is passive` },
          { node: rt === 'R1' ? 'R3' : 'R1', command: 'show ip route', expect: `O>\\* ${rt === 'R1' ? '192\\.168\\.10\\.0' : '192\\.168\\.30\\.0'}/24`, label: 'The LAN is still advertised' },
        ],
        [`${rt}: router ospf / passive-interface eth3 (on newer FRR: interface eth3 / ip ospf passive)`],
        3,
        ['ospf'],
      );
    },
  },
  'lab-interface-shut': {
    title: 'Lab: interface down and back',
    level: 3,
    gen: (r) => {
      const p = pair(r);
      const net = p.aIp.replace(/\.\d+$/, (m) => '.' + (Number(m.slice(1)) & ~3));
      return lab(
        `Shut **${p.a} ${p.aIf}** (the link to ${p.b}) and run the check **while it is down**: the connected route ${net}/30 must be gone and ${p.a} must no longer reach ${p.nh}. Then bring it back up with \`no shutdown\`.`,
        [
          { node: p.a, command: 'show ip route', expect: `C>\\* ${net.replace(/\./g, '\\.')}/30`, absent: true, label: `${net}/30 left ${p.a}'s routing table` },
          { node: p.a, command: `ping ${p.nh}`, expect: PING, absent: true, label: `${p.a} cannot reach ${p.b} at ${p.nh}` },
        ],
        [`${p.a}: configure terminal / interface ${p.aIf} / shutdown`, 'After the check passes: interface ' + p.aIf + ' / no shutdown, and watch the C route come back.'],
        3,
        ['interfaces'],
      );
    },
  },
};
