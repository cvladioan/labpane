// Scenario generators for the modules that had only hand-written items:
// read-the-output and predict-the-outcome drills for switching, services,
// security, wireless and automation. Same rules as generators.ts: a seed
// always rebuilds the same item, and every answer is auto-checkable.
import type { Rng } from './rng.js';
import { noted } from './enrich.js';
import type { PracticeItem } from './types.js';

type Gen = (r: Rng) => Omit<PracticeItem, 'id'>;

const mcq = (r: Rng, prompt: string, right: string, wrong: string[], explain: string, tags?: string[]): Omit<PracticeItem, 'id'> => {
  const opts = r.shuffle([right, ...r.shuffle([...new Set(wrong)].filter((w) => w !== right)).slice(0, 3)]);
  return { type: 'mcq', prompt, options: opts, answer: opts.indexOf(right), explain, tags };
};
const block = (s: string) => '```\n' + s + '\n```';
const macOf = (r: Rng) => Array.from({ length: 3 }, () => r.int(0, 0xffff).toString(16).padStart(4, '0')).join('.');
const hex = (n: number, w: number) => n.toString(16).padStart(w, '0');

const VIRT_NOTES: Record<string, string> = {
 "Type 1 (bare-metal) hypervisor": "Type 1 runs directly on the hardware, with no host OS underneath.",
 "Type 2 (hosted) hypervisor": "Type 2 runs as an application on a normal OS (VirtualBox, VMware Workstation).",
 "Container runtime": "A container runtime runs containers on a host OS; it does not run guest operating systems.",
 "Virtual switch": "A virtual switch forwards frames between VMs; it does not run them.",
 "Cloud controller": "A cloud controller orchestrates many hosts; it is not what runs VMs on your laptop.",
 "A virtual machine": "A VM runs its own full guest OS with its own kernel.",
 "A type 1 hypervisor": "A hypervisor IS the layer that runs VMs; it shares nothing with a guest kernel.",
 "A physical server": "A physical server runs its own OS on its own hardware.",
 "The upstream physical router": "Two VMs in the same VLAN on one host need no router, and their traffic need not leave the server.",
 "The default gateway": "The gateway is only used between subnets; same-host VM traffic is switched.",
 "A VRF": "A VRF separates routing tables on a router; it does not forward frames between VMs.",
 "One routing table per interface": "A VRF can hold many interfaces; the split is per customer or service, not per interface.",
 "Faster routing": "VRFs are about separation, not speed.",
 "A virtual switch for VMs": "That is a vSwitch, inside a hypervisor. A VRF is a routing table on a router.",
 "Virtual machines": "Each VM boots a full OS: slower to start and heavier than containers.",
 "Physical servers": "Racking 50 servers takes days, not seconds.",
 "Type 2 hypervisor VMs": "Still full VMs, with a host OS underneath adding more overhead.",
 "Containers": "Containers share the host kernel, so a kernel flaw affects them all.",
 "Processes on one OS": "Processes share one OS and memory space: the weakest isolation here.",
 "VLANs on a vSwitch": "VLANs separate traffic, not workloads' CPU, memory and kernel."
};

export const generators2: Record<string, { title: string; gen: Gen }> = {
  // ch01-interfaces
  'interface-errors': {
    title: 'Diagnose interface counters',
    gen: (r) => {
      const intf = `GigabitEthernet0/${r.int(1, 24)}`;
      const cases = [
        { cause: 'Duplex mismatch (this side half duplex)', key: ['late collision', 'late collisions', 'late collision count'], ev: 'the late collision count on a half-duplex port', duplex: 'Half-duplex, 100Mb/s', crc: r.int(0, 20), late: r.int(150, 3000), runts: r.int(0, 30), coll: r.int(500, 9000), giants: 0, drops: 0, explain: 'Late collisions happen only on a half-duplex port whose neighbour sends at full duplex (it never waits). Fix the duplex/speed settings, preferably auto on both ends.' },
        { cause: 'Bad cable or interference (physical layer)', key: ['crc', 'crc errors', 'input errors'], ev: 'the CRC count on a full-duplex port with no collisions', duplex: 'Full-duplex, 1000Mb/s', crc: r.int(800, 25000), late: 0, runts: r.int(0, 40), coll: 0, giants: 0, drops: 0, explain: 'A CRC error means the frame arrived damaged. With full duplex there are no collisions, so the damage happened on the wire: cable, connector, SFP or interference.' },
        { cause: 'Frames bigger than this port accepts (MTU or jumbo mismatch)', key: ['giants'], ev: 'the giants count', duplex: 'Full-duplex, 1000Mb/s', crc: 0, late: 0, runts: 0, coll: 0, giants: r.int(200, 9000), drops: 0, explain: 'Giants are frames over the maximum size. The neighbour sends jumbo frames (or a bigger MTU) that this port does not accept.' },
        { cause: 'Congestion: more traffic than the link can send', key: ['total output drops', 'output drops'], ev: 'the Total output drops count', duplex: 'Full-duplex, 1000Mb/s', crc: 0, late: 0, runts: 0, coll: 0, giants: 0, drops: r.int(5000, 90000), explain: 'Output drops happen when the outgoing queue is full: the link is too busy. It is a capacity problem, not a cable problem.' },
        { cause: 'Nothing wrong: the counters are clean', key: [] as string[], ev: 'the zero error counters', duplex: 'Full-duplex, 1000Mb/s', crc: 0, late: 0, runts: 0, coll: 0, giants: 0, drops: 0, explain: 'Zero errors, zero drops and full duplex: the interface is healthy. Look elsewhere.' },
      ];
      const c = r.pick(cases);
      const input = c.crc + c.runts + c.giants + r.int(0, 5);
      const out = `${intf} is up, line protocol is up (connected)
  ${c.duplex}, media type is 10/100/1000BaseTX
  Input queue: 0/75/0/0 (size/max/drops/flushes); Total output drops: ${c.drops}
  5 minute input rate ${r.int(100, 90000)}000 bits/sec
     ${r.int(1e5, 9e6)} packets input
     ${c.runts} runts, ${c.giants} giants, 0 throttles
     ${input} input errors, ${c.crc} CRC, 0 frame, 0 overrun, 0 ignored
     ${r.int(1e5, 9e6)} packets output
     0 output errors, ${c.coll} collisions, 0 interface resets
     0 babbles, ${c.late} late collision, 0 deferred`;
      const causeQ = mcq(r, 'What is the most likely problem?', c.cause, cases.map((x) => x.cause).concat('Speed mismatch (line protocol would be down)'), c.explain, ['interfaces']);
      // Step 2: point at the evidence yourself (typed), instead of picking it from a list.
      const evQ = c.key.length
        ? { type: 'short' as const, kind: 'text' as const, prompt: 'Which counter in the output is the strongest evidence? (type its name as it appears in the output)', answer: c.key, explain: `${c.ev[0].toUpperCase()}${c.ev.slice(1)}: ${c.explain}` }
        : { type: 'short' as const, kind: 'number' as const, prompt: 'How many CRC errors does the port show?', answer: [String(c.crc)], explain: `0 CRC, 0 collisions, 0 late collisions, 0 giants and 0 output drops: nothing points to a fault. ${c.explain}` };
      const causeNote = new Map(cases.map((x) => [x.cause, `You would see ${x.ev} non-zero (or, for a clean port, all zero).`]));
      causeQ.notes = causeQ.options!.map((o) => (o === c.cause ? '' : causeNote.get(o) ?? 'A speed mismatch takes the line protocol down; this port is up/up.'));
      return { ...causeQ, prompt: `\`show interfaces ${intf}\`:\n\n${block(out)}`, shape: 'explain', concept: 'interface-errors', parts: [causeQ, evQ] };
    },
  },
  'autoneg-result': {
    title: 'Speed and duplex autonegotiation outcome',
    gen: (r) => {
      // 10/100 only: 1000BASE-T needs autonegotiation, so a gigabit link with negotiation truly off may not come up at all.
      const speed = r.pick([10, 100]);
      const forcedDuplex = r.pick(['full', 'half']);
      const sw = r.next() < 0.5;
      // One side hard-coded, the other auto. Auto side senses speed; duplex falls back to half at 10/100, full at 1000.
      const fallback = speed >= 1000 ? 'full' : 'half';
      const right = `Speed ${speed} Mb/s, ${fallback} duplex`;
      const mismatch = fallback !== forcedDuplex;
      return noted(mcq(
        r,
        `${sw ? 'SW1 Gi0/1' : 'R1 G0/0'} is hard-coded to \`speed ${speed}\` and \`duplex ${forcedDuplex}\` (autonegotiation off). The PC NIC on the other end is left on auto. What does the PC end up with?`,
        right,
        [`Speed ${speed} Mb/s, ${fallback === 'full' ? 'half' : 'full'} duplex`, `Speed 1000 Mb/s, full duplex`, 'The link stays down'],
        `The auto side senses the speed from the signal (parallel detection), but duplex cannot be sensed, so at 10/100 it falls back to half duplex.${mismatch ? ' Here that is a duplex mismatch: expect late collisions on the half side and CRC errors on the full side.' : ' Here both ends happen to agree.'}`,
        ['interfaces'],
      ), (o) => (o.includes('1000') ? `The forced side runs ${speed} Mb/s; the auto side detects that from the signal and cannot pick a faster speed.` : o.includes('stays down') ? 'The speed can be sensed from the signal (parallel detection), so the link comes up. Only duplex cannot be sensed.' : `Duplex cannot be sensed from the signal. With no negotiation partner the auto side assumes half duplex at 10/100, whatever the forced side uses.`), { shape: 'predict', concept: 'autoneg-result' });
    },
  },
  // ch01-virtualization
  'virt-scenario': {
    title: 'VMs, containers, hypervisors and VRFs',
    gen: (r) => {
      const qs: [string, string, string[], string][] = [
        ['A server runs ESXi directly on the hardware, with no host OS. What is it?', 'Type 1 (bare-metal) hypervisor', ['Type 2 (hosted) hypervisor', 'Container runtime', 'Virtual switch'], 'Type 1 runs on the hardware (ESXi, Hyper-V, KVM); type 2 runs as an app on an OS (VirtualBox, Workstation).'],
        ['You run VirtualBox on your Windows laptop. What kind of hypervisor is it?', 'Type 2 (hosted) hypervisor', ['Type 1 (bare-metal) hypervisor', 'Container runtime', 'Cloud controller'], 'Type 2 runs on top of a host OS.'],
        ['Which shares the host OS kernel instead of running its own OS?', 'A container', ['A virtual machine', 'A type 1 hypervisor', 'A physical server'], 'Containers package an app and its libraries; VMs each run a full guest OS.'],
        ['Two VMs on the same host talk to each other. What forwards their frames?', 'A virtual switch in the hypervisor', ['The upstream physical router', 'The default gateway', 'A VRF'], 'The vSwitch connects vNICs; traffic between VMs on one host may never leave the server.'],
        ['What do VRFs give you on one router?', 'Separate routing tables, so overlapping IP ranges can coexist', ['One routing table per interface', 'Faster routing', 'A virtual switch for VMs'], 'Each VRF is its own routing instance (v1.1 topic, still handy at work).'],
        ['You need to start 50 copies of a web app in seconds with minimal overhead. Best fit?', 'Containers', ['Virtual machines', 'Physical servers', 'Type 2 hypervisor VMs'], 'Containers start fast and are lightweight because they share the kernel.'],
        ['Which one gives stronger isolation between workloads?', 'Virtual machines', ['Containers', 'Processes on one OS', 'VLANs on a vSwitch'], 'Each VM has its own kernel; a kernel bug in a container host affects all containers.'],
      ];
      const [q, right, wrong, explain] = r.pick(qs);
      return noted(mcq(r, q, right, wrong, explain, ['virtualization']), (o) => VIRT_NOTES[o] ?? '', { shape: 'justify', concept: 'virt-scenario' });
    },
  },
  // ch04-etherchannel
  'etherchannel-modes': {
    title: 'EtherChannel negotiation (LACP / PAgP / on)',
    gen: (r) => {
      const modes = ['active', 'passive', 'desirable', 'auto', 'on'];
      const a = r.pick(modes), b = r.pick(modes);
      const proto = (m: string) => (m === 'active' || m === 'passive' ? 'LACP' : m === 'on' ? 'none' : 'PAgP');
      let right: string, why: string;
      if (a === 'on' || b === 'on') {
        right = a === b ? 'Forms, with no negotiation protocol' : 'Does not form (on only works with on)';
        why = '`on` sends no LACP/PAgP, so the other end must also be `on`.';
      } else if (proto(a) !== proto(b)) {
        right = 'Does not form (LACP and PAgP do not talk to each other)';
        why = `${a} is ${proto(a)}, ${b} is ${proto(b)}.`;
      } else if ((a === 'passive' && b === 'passive') || (a === 'auto' && b === 'auto')) {
        right = 'Does not form (both sides only wait)';
        why = `${a}/${b}: neither side starts the negotiation.`;
      } else {
        right = `Forms, using ${proto(a)}`;
        why = `At least one side (${a === 'active' || a === 'desirable' ? a : b}) actively negotiates ${proto(a)}.`;
      }
      const typed = right.startsWith('Forms, using') ? proto(a) : right.startsWith('Forms, with no') ? 'on' : 'none';
      return {
        type: 'short', kind: 'text',
        prompt: `SW1: \`channel-group 1 mode ${a}\` on Gi0/1-2. SW2: \`channel-group 1 mode ${b}\` on its two links. All other settings match. Does a channel form, and how? Type **LACP**, **PAgP**, **on** (forms with no protocol) or **none** (no channel).`,
        answer: [typed],
        explain: `${right}. ${why} LACP pairs: active with active or passive. PAgP pairs: desirable with desirable or auto. on only with on.`,
        tags: ['etherchannel'], shape: 'predict', concept: 'etherchannel-modes',
      };
    },
  },
  'etherchannel-summary': {
    title: 'Read show etherchannel summary',
    gen: (r) => {
      const ports = [r.int(1, 4), r.int(5, 8)].map((n) => `Gi0/${n}`);
      const badPort = r.pick([0, 1, -1]);
      const flags = ports.map((p, i) => (i === badPort ? `${p}(${r.pick(['s', 'I', 'D'])})` : `${p}(P)`));
      const poFlag = 'SU'; // at least one member is always (P), so the port-channel is up
      const proto = r.pick(['LACP', 'PAgP']);
      const out = `Flags:  D - down        P - bundled in port-channel
        I - stand-alone s - suspended
        S - Layer2      U - in use      R - Layer3

Group  Port-channel  Protocol    Ports
------+-------------+-----------+--------------------------
1      Po1(${poFlag})       ${proto}        ${flags.join(' ')}`;
      if (badPort === -1 || r.next() < 0.4) {
        const n = flags.filter((f) => f.endsWith('(P)')).length;
        return { type: 'short', kind: 'number', prompt: `${block(out)}\n\nHow many physical links are actually bundled (carrying traffic) in Po1?`, answer: [String(n)], explain: `Only (P) ports are bundled. ${flags.join(', ')}.`, tags: ['etherchannel'] };
      }
      const f = flags[badPort].slice(-2, -1);
      const meaning: Record<string, string> = { s: 'Suspended: its settings do not match the bundle (speed, duplex, VLANs, trunk mode)', I: 'Stand-alone: it gets no LACP/PAgP from the other side, so it works as a normal port', D: 'Down: the physical link is down' };
      const why: Record<string, string> = { s: 'That would show (s): the port negotiated but its settings differ from the other members.', I: 'That would show (I): no LACP/PAgP partner answered, so the port runs alone.', D: 'That would show (D): the link itself is down (cable, shutdown, far end off).' };
      const n = flags.filter((x) => x.endsWith('(P)')).length;
      const flagQ = noted(mcq(r, `What does the flag on **${ports[badPort]}** tell you?`, meaning[f], Object.values(meaning).concat('Bundled and forwarding'), `The flag is (${f}). P = bundled, s = suspended (settings mismatch: check speed, duplex, allowed VLANs and trunk mode against the other members), I = stand-alone (no negotiation partner: check the mode on the far end), D = down (check the cable and shutdown).`, ['etherchannel']), (o) => (o.startsWith('Bundled') ? 'Bundled ports show (P). This one shows a different letter.' : why[Object.entries(meaning).find(([, v]) => v === o)![0]]), { shape: 'explain', concept: 'etherchannel-summary' });
      const count = { type: 'short' as const, kind: 'number' as const, prompt: 'How many physical links are carrying traffic in Po1?', answer: [String(n)], explain: `Only (P) members carry traffic: ${n}. Po1 stays up (SU) while at least one member is bundled, so a half-broken bundle can go unnoticed.` };
      return { ...flagQ, prompt: block(out), parts: [flagQ, count] };
    },
  },
  'cdp-lldp-read': {
    title: 'Read show cdp / lldp neighbors',
    gen: (r) => {
      const dev = r.pick(['SW2', 'R1', 'R2', 'CORE1', 'AP-3F', 'SW-ACC4']);
      const plat = dev.startsWith('R') ? 'ISR4331' : dev.startsWith('AP') ? 'AIR-AP28' : 'WS-C2960X';
      const cap = dev.startsWith('R') ? 'R S I' : dev.startsWith('AP') ? 'T B I' : 'S I';
      const local = `Gig 1/0/${r.int(1, 48)}`, remote = `Gig 0/${r.int(0, 3)}`;
      const lldp = r.next() < 0.4;
      const out = lldp
        ? `Device ID      Local Intf     Hold-time  Capability      Port ID\n${dev.padEnd(15)}${local.replace('Gig ', 'Gi').padEnd(15)}120        ${dev.startsWith('R') ? 'R' : dev.startsWith('AP') ? 'W' : 'B'}               ${remote.replace('Gig ', 'Gi')}`
        : `Device ID   Local Intrfce   Holdtme   Capability   Platform    Port ID\n${dev.padEnd(12)}${local.padEnd(16)}${r.int(120, 179)}       ${cap.padEnd(13)}${plat.padEnd(12)}${remote}`;
      const q = r.int(0, 2);
      const cmd = lldp ? 'show lldp neighbors' : 'show cdp neighbors';
      const ex = { shape: 'explain' as const, concept: 'cdp-lldp-read' };
      const L = local.replace('Gig ', 'Gi'), R = remote.replace('Gig ', 'Gi');
      if (q === 0) return { type: 'short', kind: 'text', prompt: `On SW1, \`${cmd}\`:\n\n${block(out)}\n\nWhich interface on **${dev}** connects to SW1?`, answer: [R, remote], explain: `"Port ID" is the neighbor's own port (${R}), learned from its advertisement. "Local Intf" (${L}) is SW1's port, a common mix-up.`, tags: ['cdp'], ...ex };
      if (q === 1) return { type: 'short', kind: 'text', prompt: `On SW1, \`${cmd}\`:\n\n${block(out)}\n\nWhich SW1 interface leads to ${dev}?`, answer: [L, local], explain: `"Local Intf" is the port on the device where you ran the command: ${L}. The Port ID (${R}) is ${dev}'s own port.`, tags: ['cdp'], ...ex };
      return noted(mcq(r, `You need neighbor discovery with a **${r.pick(['non-Cisco IP phone', 'Juniper switch', 'Linux server running lldpd', 'multi-vendor network'])}**. What do you enable?`, 'LLDP (`lldp run`), the open IEEE 802.1AB standard', ['CDP (`cdp run`), it works with every vendor', 'Nothing: CDP is on by default and sees all devices', 'SNMP'], 'CDP is Cisco-proprietary (on by default); LLDP is the standard (off by default on IOS).', ['lldp']), (o) => (/CDP/.test(o) && !/Nothing/.test(o) ? 'CDP is Cisco-proprietary: other vendors do not send or read it.' : /Nothing/.test(o) ? 'CDP is on by default, but only Cisco devices speak it, so this neighbor stays invisible.' : 'SNMP reads data from a device you already know; it does not discover directly connected neighbors.'), { shape: 'justify', concept: 'cdp-lldp-read' });
    },
  },
  // ch05-edge
  'stp-guard': {
    title: 'PortFast, BPDU guard and root guard outcomes',
    gen: (r) => {
      const sc = r.pick([
        { cfg: 'spanning-tree portfast\nspanning-tree bpduguard enable', ev: 'a user plugs in a small switch that sends BPDUs', right: 'The port goes err-disabled and stays down until it is recovered', explain: 'BPDU guard shuts the port (err-disabled) on any BPDU. Recover with shutdown/no shutdown or errdisable recovery.' },
        { cfg: 'spanning-tree portfast', ev: 'a PC is plugged in', right: 'The port goes straight to forwarding without listening and learning', explain: 'PortFast skips listening/learning on edge ports.' },
        { cfg: 'spanning-tree guard root', ev: 'a new switch with a better (lower) bridge ID is connected and sends superior BPDUs', right: 'The port goes root-inconsistent (blocking) until the superior BPDUs stop', explain: 'Root guard keeps the root where you designed it; it recovers on its own when superior BPDUs stop.' },
        { cfg: 'spanning-tree guard root', ev: 'the downstream switch sends normal inferior BPDUs', right: 'Nothing changes: the port keeps forwarding exactly as before', explain: 'Root guard only reacts to superior BPDUs.' },
        { cfg: 'spanning-tree portfast\nspanning-tree bpdufilter enable', ev: 'a switch is plugged in and a loop forms', right: 'BPDUs are ignored and the port keeps forwarding, so the loop is not blocked', explain: 'BPDU filter (interface level) stops sending and ignores BPDUs: dangerous, a loop goes undetected.' },
      ]);
      return mcq(r, `Access port Gi0/${r.int(2, 24)}:\n\n${block(sc.cfg)}\n\nThen ${sc.ev}. What happens?`, sc.right, ['The port goes err-disabled and stays down until it is recovered', 'The port goes straight to forwarding without listening and learning', 'The port goes root-inconsistent (blocking) until the superior BPDUs stop', 'Nothing changes: the port keeps forwarding exactly as before', 'The port goes through listening and learning (30 s) first'], sc.explain, ['stp']);
    },
  },
  // ch08-nat
  'nat-terms': {
    title: 'NAT translations and address terms',
    gen: (r) => {
      const inLocal = `192.168.${r.int(1, 50)}.${r.int(10, 200)}`;
      const inGlobal = `203.0.113.${r.int(2, 250)}`;
      const outGlobal = r.pick(['8.8.8.8', '198.51.100.20', '1.1.1.1', '93.184.216.34']);
      const pat = r.next() < 0.5;
      const lp = r.int(49152, 65000), gp = pat ? r.int(1024, 9000) : lp;
      const proto = r.pick(['tcp', 'udp']);
      const dport = proto === 'tcp' ? r.pick([443, 80, 22]) : 53;
      const out = `Pro Inside global         Inside local          Outside local         Outside global
${proto} ${(inGlobal + ':' + gp).padEnd(22)}${(inLocal + ':' + lp).padEnd(22)}${(outGlobal + ':' + dport).padEnd(22)}${outGlobal}:${dport}`;
      const term = r.pick(['inside local', 'inside global', 'outside global'] as const);
      const val = { 'inside local': inLocal, 'inside global': inGlobal, 'outside global': outGlobal }[term];
      if (r.next() < 0.5)
        return { type: 'short', kind: 'ip', prompt: `\`show ip nat translations\` on R1:\n\n${block(out)}\n\nWhat is the **${term}** address (IP only)?`, answer: [val], explain: `${term} = ${val}. Inside/outside says WHOSE address it is (our host or the remote one); local/global says WHERE you see it (inside our network or out on the Internet). Inside local ${inLocal} = our host as seen inside; inside global ${inGlobal} = our host as the Internet sees it; outside global ${outGlobal} = the remote host's real address.`, shape: 'explain', concept: 'nat-terms', tags: ['nat'] };
      return { type: 'short', kind: 'ip', prompt: `\`show ip nat translations\` on R1:\n\n${block(out)}\n\nThe server ${outGlobal} sends its reply. What destination IP is on that packet when it arrives at R1's outside interface?`, answer: [inGlobal], explain: `Return traffic is addressed to the inside global ${inGlobal}${pat ? `:${gp}` : ''}, the address the server saw as the source; R1 translates it back to ${inLocal}${pat ? `:${lp}` : ''}. The server never sees the private inside local address.`, shape: 'predict', concept: 'nat-terms', tags: ['nat'] };
    },
  },
  'nat-config': {
    title: 'Which NAT config does what',
    gen: (r) => {
      const sc = r.pick([
        { cfg: 'ip nat inside source list 1 interface g0/1 overload', right: 'PAT: all hosts allowed by ACL 1 share the g0/1 address, told apart by port', wrong: ['Static NAT: one host gets one fixed public address', 'Dynamic NAT: hosts take addresses from a pool, one each', 'Nothing is translated until a static entry is added'] },
        { cfg: `ip nat inside source static 192.168.1.${r.int(10, 99)} 203.0.113.${r.int(10, 99)}`, right: 'Static NAT: one host gets one fixed public address (reachable from outside)', wrong: ['PAT: all hosts allowed by ACL 1 share the g0/1 address, told apart by port', 'Dynamic NAT: hosts take addresses from a pool, one each', 'It translates outside addresses to inside ones only'] },
        { cfg: 'ip nat pool PUB 203.0.113.10 203.0.113.14 netmask 255.255.255.248\nip nat inside source list 1 pool PUB', right: 'Dynamic NAT: up to 5 hosts at a time, one public address each', wrong: ['PAT: all hosts allowed by ACL 1 share the g0/1 address, told apart by port', 'Static NAT: one host gets one fixed public address', 'Unlimited hosts share the pool using ports'] },
      ]);
      if (r.next() < 0.35)
        return noted(mcq(r, `R1 has \`${sc.cfg.split('\n').pop()}\` but \`show ip nat translations\` stays empty while users browse. Pings to the Internet from R1 itself work. What is the most likely missing piece?`, '`ip nat inside` / `ip nat outside` on the interfaces', ['A default route configured on each of the PCs', '`ip routing` in global configuration mode', '`service nat enable` to start the NAT process'], 'NAT only happens on traffic going from an `ip nat inside` interface to an `ip nat outside` interface. An empty table means no packet ever matched that path. Also check that ACL 1 matches the inside hosts.', ['nat']), (o) => (/default route/.test(o) ? 'PCs use a default gateway, not routes; and a PC problem would not leave R1\'s NAT table empty while users browse.' : /ip routing/.test(o) ? 'Routers route by default (ip routing is on), and R1 already reaches the Internet.' : 'There is no such command. NAT starts as soon as inside/outside interfaces and a rule exist.'), { shape: 'diagnose', concept: 'nat-config' });
      const kindOf = (o: string) => (o.startsWith('PAT') || /Unlimited/.test(o) ? 'overload' : o.startsWith('Static') ? 'static' : o.startsWith('Dynamic') ? 'pool' : 'other');
      const tell: Record<string, string> = { overload: 'PAT needs the keyword overload: many hosts share one address by port.', static: 'Static NAT is `ip nat inside source static <local> <global>`: no ACL, no pool.', pool: 'Dynamic NAT uses `pool <name>` without overload: one public address per host.', other: '' };
      return noted(mcq(r, `What does this R1 config do?\n\n${block(sc.cfg)}`, sc.right, sc.wrong, 'Static = fixed 1:1. Dynamic = 1:1 from a pool, first come first served. Overload (PAT) = many:1 using ports.', ['nat']), (o) => (o.startsWith('Nothing') ? 'Dynamic rules (an ACL plus a pool or interface) translate on their own as soon as matching traffic flows; no static entry is needed.' : o.startsWith('It translates outside') ? '`ip nat inside source` rewrites the inside host\'s source address on the way out and reverses it for the replies.' : `${tell[kindOf(o)]} Compare that with the config.`), { shape: 'explain', concept: 'nat-config' });
    },
  },
  // ch08-fhrp
  'fhrp-active': {
    title: 'HSRP/VRRP: who is active, virtual MAC',
    gen: (r) => {
      const proto = r.pick(['HSRPv1', 'HSRPv2', 'VRRP']);
      const group = r.int(1, proto === 'HSRPv1' ? 255 : 255);
      const q = r.int(0, 2);
      if (q === 0) {
        const mac = proto === 'HSRPv1' ? `0000.0c07.ac${hex(group, 2)}` : proto === 'HSRPv2' ? `0000.0c9f.f${hex(group, 3)}` : `0000.5e00.01${hex(group, 2)}`;
        return { type: 'short', kind: 'mac', prompt: `What virtual MAC address does **${proto} group ${group}** use? (format xxxx.xxxx.xxxx)`, answer: [mac], explain: `HSRPv1 0000.0c07.acXX, HSRPv2 0000.0c9f.fXXX, VRRP 0000.5e00.01XX, where X is the group number in hex (${group} = 0x${hex(group, 2)}).`, tags: ['fhrp'] };
      }
      const p1 = r.pick([90, 100, 100, 110, 120, 150]), p2 = r.pick([90, 100, 100, 110, 120, 150]);
      const ip1 = `10.1.1.${r.int(2, 3)}`, ip2 = ip1.endsWith('.2') ? '10.1.1.3' : '10.1.1.2';
      const best = p1 !== p2 ? (p1 > p2 ? 'R1' : 'R2') : ip1 > ip2 ? 'R1' : 'R2';
      const role = proto === 'VRRP' ? 'master' : 'active';
      if (q === 1)
        return { type: 'short', kind: 'text', prompt: `${proto} on VLAN 10. R1: ${ip1}, priority ${p1}. R2: ${ip2}, priority ${p2}. Both boot at the same time. Which router becomes ${role}? (R1 or R2)`, answer: [best], explain: `Highest priority wins${p1 === p2 ? `; on a tie (${p1}), the highest interface IP wins, so ${best} (${best === 'R1' ? ip1 : ip2})` : `: ${best} with ${Math.max(p1, p2)}`}. Preemption only matters when a router joins later.`, shape: 'predict', concept: 'fhrp-active', tags: ['fhrp'] };
      const preempt = r.next() < 0.5 || proto === 'VRRP';
      const hiP = Math.max(p1, p2) === Math.min(p1, p2) ? p1 + 10 : Math.max(p1, p2), loP = Math.min(p1, p2);
      const hi = r.pick(['R1', 'R2']);
      const lo = hi === 'R1' ? 'R2' : 'R1';
      const right = preempt ? `${hi} takes over again` : `${lo} stays ${role}`;
      return noted(mcq(
        r,
        `${proto}: ${hi} (priority ${hiP}) is ${role}, ${lo} (priority ${loP}) is backup. ${hi} reloads, ${lo} takes over, then ${hi} comes back.${proto === 'VRRP' ? ' Preemption is left at its default.' : preempt ? ` ${hi} has \`standby 1 preempt\`.` : ' Nobody has preempt configured.'} What happens?`,
        right,
        [`${hi} takes over again`, `${lo} stays ${role}`, 'Both become active (split brain)', 'The virtual IP goes down until an admin intervenes'],
        proto === 'VRRP' ? 'VRRP preempts by default, so the higher priority router takes back the master role.' : preempt ? 'With preempt, the higher priority router takes the active role back.' : 'HSRP does not preempt by default: the current active keeps the role.',
        ['fhrp'],
      ), (o) => (o.includes('takes over again') ? (proto === 'VRRP' ? '' : `HSRP does not preempt unless configured; ${hi} comes back as standby.`) : o.includes('stays') ? (proto === 'VRRP' ? 'VRRP preempts by default.' : `${hi} has preempt, so its higher priority takes the role back.`) : o.includes('split brain') ? 'Both routers still see each other\'s hellos, so one stays standby. Split brain only happens when hellos are lost.' : 'The backup took over within the hold time; the virtual IP never needed an admin.'), { shape: 'predict', concept: 'fhrp-active' });
    },
  },
  // ch08-legacy (v1.1)
  'qos-ntp': {
    title: 'DSCP values and NTP strata (v1.1)',
    gen: (r) => {
      if (r.next() < 0.6) {
        const x = r.int(1, 4), y = r.int(1, 3);
        if (r.next() < 0.3) return { type: 'short', kind: 'number', prompt: 'What decimal DSCP value is **EF** (voice)?', answer: ['46'], explain: 'EF = 46. AFxy = 8x + 2y. CSx = 8x.', tags: ['qos'] };
        return { type: 'short', kind: 'number', prompt: `What decimal DSCP value is **AF${x}${y}**?`, answer: [String(8 * x + 2 * y)], explain: `AFxy = 8x + 2y = 8*${x} + 2*${y} = ${8 * x + 2 * y}. Higher y = higher drop probability within the class.`, tags: ['qos'] };
      }
      const s = r.int(1, 13);
      return { type: 'short', kind: 'number', prompt: `R1 syncs from a server that reports **stratum ${s}**. What stratum does R1 become?`, answer: [String(s + 1)], explain: 'Each hop away from the reference clock adds 1. Stratum 16 means unsynchronized.', tags: ['ntp'] };
    },
  },
  // ch09-l2sec
  'port-security': {
    title: 'Port security violations',
    gen: (r) => {
      const max = r.int(1, 3);
      const mode = r.pick(['shutdown', 'restrict', 'protect']);
      const seen = max + r.int(0, 1);
      const intf = `Gi0/${r.int(2, 24)}`;
      const cfg = `interface ${intf}\n switchport mode access\n switchport port-security\n switchport port-security maximum ${max}\n switchport port-security violation ${mode}${mode === 'shutdown' ? '' : ''}\n switchport port-security mac-address sticky`;
      const violated = seen > max;
      const res: Record<string, string> = {
        shutdown: 'The port goes err-disabled and the violation counter goes up',
        restrict: 'Frames from the new MAC are dropped, a syslog/SNMP message is sent and the counter goes up',
        protect: 'Frames from the new MAC are dropped silently (no log, no counter)',
      };
      const right = violated ? res[mode] : 'Nothing: all MACs are within the maximum and are learned';
      void right;
      const nth = seen === 1 ? 'first' : seen === 2 ? 'second' : seen === 3 ? 'third' : 'fourth';
      const state = violated && mode === 'shutdown' ? 'err-disabled' : 'up';
      const counts = violated && mode !== 'protect';
      return {
        type: 'short', kind: 'text', level: 2, shape: 'predict', concept: 'port-security', tags: ['port-security'],
        prompt: `${block(cfg)}\n\n${seen} different devices (MACs) send frames on ${intf} through a small hub. The ${nth} MAC appears.`,
        answer: state === 'up' ? ['up'] : ['err-disabled', 'errdisabled', 'err-disable'],
        explain: `Maximum ${max}, ${seen} MACs: ${violated ? `a violation in mode ${mode}.` : 'no violation.'} shutdown = err-disable (default); restrict = drop + log + count; protect = drop only.`,
        parts: [
          { type: 'short', kind: 'text', prompt: `What state is ${intf} in afterwards? (up or err-disabled)`, answer: state === 'up' ? ['up'] : ['err-disabled', 'errdisabled', 'err-disable'], explain: violated ? (mode === 'shutdown' ? `Mode shutdown (the default) err-disables the port on the first violation, cutting off every device on it.` : `Mode ${mode} only drops the frames from the extra MAC; the port stays up for the others.`) : `${seen} MAC${seen > 1 ? 's' : ''} with a maximum of ${max}: no violation, so the port stays up and learns ${seen > 1 ? 'them' : 'it'} as sticky.` },
          { type: 'short', kind: 'text', prompt: 'Does the violation counter go up? (yes or no)', answer: [counts ? 'yes' : 'no'], explain: !violated ? 'No violation happened, so nothing is counted.' : mode === 'protect' ? 'protect drops silently: no counter and no log, which makes it hard to notice.' : `${mode} counts every violation${mode === 'restrict' ? ' and sends a syslog/SNMP message' : ' and logs it'}; the count shows in show port-security interface.` },
        ],
      } as Omit<PracticeItem, 'id'>;
    },
  },
  'dhcp-snoop-dai': {
    title: 'DHCP snooping, DAI, storm control',
    gen: (r) => {
      const sc = r.pick([
        { q: 'DHCP snooping is on for VLAN 10. A rogue DHCP server on an **untrusted** access port sends a DHCPOFFER. What happens?', right: 'The switch drops the OFFER', wrong: ['It is forwarded to the clients', 'The port becomes trusted', 'The real server is disabled'], explain: 'Server messages (OFFER, ACK) are only allowed on trusted ports, e.g. the uplink toward the real server.' },
        { q: 'DHCP snooping is on. A PC on an untrusted port sends a **DHCPDISCOVER**. What happens?', right: 'It is forwarded normally (clients may send DISCOVER/REQUEST on untrusted ports)', wrong: ['The switch drops it, because clients may only send on trusted ports', 'The port goes err-disabled and stays down until it is recovered', 'It is answered by the switch with a DHCP Offer of its own'], explain: 'Untrusted ports may send client messages; only server messages are blocked.' },
        { q: 'DAI is on for VLAN 10 and uses the DHCP snooping binding table. A host sends a gratuitous ARP claiming the gateway IP with its own MAC. What happens?', right: 'The ARP is dropped because the IP-MAC pair is not in the binding table', wrong: ['All hosts in VLAN 10 update their ARP caches', 'The gateway\'s switch port is shut down as a precaution', 'The switch learns a new binding for the gateway IP'], explain: 'DAI checks ARP on untrusted ports against snooping bindings: this stops ARP spoofing / man-in-the-middle.' },
        { q: `\`storm-control broadcast level ${r.pick([1, 5, 10])}.00\` is on Gi0/5 with the default action. Broadcast traffic exceeds the level. What happens?`, right: 'Broadcast traffic above the level is dropped until it falls below', wrong: ['The port goes err-disabled and stays down until it is recovered', 'All traffic on the port is dropped until an admin clears it', 'Nothing is dropped: the switch only logs a message'], explain: 'Default action is to filter the excess; `storm-control action shutdown` would err-disable the port instead.' },
        { q: 'Which feature blocks rogue IPv6 Router Advertisements from host ports?', right: 'RA guard', wrong: ['DHCP snooping', 'BPDU guard', 'Port security'], explain: 'RA guard stops a host from posing as an IPv6 router (bad default gateway / prefix).' },
        { q: 'DHCP snooping was enabled, but now no client gets an address. The DHCP server sits behind the uplink Gi0/1. What is the likely fix?', right: '`ip dhcp snooping trust` on Gi0/1', wrong: ['`no ip dhcp snooping` on the access ports', '`switchport port-security` on Gi0/1', 'Enable DAI'], explain: 'All ports are untrusted by default, so the real server\'s OFFERs were being dropped.' },
      ]);
      return mcq(r, sc.q, sc.right, sc.wrong, sc.explain, ['l2-security']);
    },
  },
  // ch10-rf
  'wifi-channels': {
    title: 'Wi-Fi bands, channels and AP modes',
    gen: (r) => {
      const q = r.int(0, 3);
      if (q === 0) {
        const set = r.pick([[1, 6, 11]]), wrongs = [[1, 5, 9], [2, 7, 12], [1, 4, 8], [3, 6, 9]];
        return mcq(r, 'Three 2.4 GHz APs cover the same floor. Which channels avoid overlap?', set.join(', '), wrongs.map((w) => w.join(', ')), 'In the 2.4 GHz band only 1, 6 and 11 do not overlap (20 MHz channels, 5 MHz spacing).', ['wireless']);
      }
      if (q === 1) {
        const ch = r.pick([1, 6, 11, 36, 40, 44, 48, 52, 100, 149, 157, 161]);
        return mcq(r, `An AP is on channel **${ch}**. Which band is it?`, ch <= 14 ? '2.4 GHz' : '5 GHz', ['2.4 GHz', '5 GHz', '6 GHz', '900 MHz'], 'Channels 1-14 are 2.4 GHz; 36 and up are 5 GHz (6 GHz uses its own numbering with Wi-Fi 6E).', ['wireless']);
      }
      if (q === 2) {
        const m = r.pick([
          ['A remote office AP should tunnel to a WLC over the WAN but keep switching local traffic locally if the WAN fails.', 'FlexConnect'],
          ['An AP should only scan the air for rogues and attacks, serving no clients.', 'Monitor mode'],
          ['A normal office AP serving clients and tunnelling all traffic to the WLC with CAPWAP.', 'Local mode'],
          ['An AP should capture frames and send them to a Wireshark PC.', 'Sniffer mode'],
        ]);
        return mcq(r, m[0], m[1], ['FlexConnect', 'Monitor mode', 'Local mode', 'Sniffer mode', 'Bridge mode'], 'Local = normal (CAPWAP to WLC); FlexConnect = local switching at branches; Monitor = IDS/rogue scan; Sniffer = capture.', ['wireless']);
      }
      const t = r.pick([
        ['Which protocol carries control and data between a lightweight AP and its WLC?', 'CAPWAP', ['LWAPP over TCP', 'GRE', 'IPsec']],
        ['Which UDP ports does CAPWAP use (control / data)?', '5246 / 5247', ['5240 / 5241', '161 / 162', '1812 / 1813']],
        ['An autonomous AP differs from a lightweight AP because it...', 'is configured and managed on its own, with no WLC', ['needs a WLC to work', 'only works in monitor mode', 'cannot do WPA2']],
      ]);
      return mcq(r, t[0] as string, t[1] as string, t[2] as string[], 'Lightweight APs use CAPWAP to a WLC: UDP 5246 control (encrypted), 5247 data.', ['wireless']);
    },
  },
  // ch10-security
  'wlan-security': {
    title: 'WPA2 / WPA3 and authentication choices',
    gen: (r) => {
      const sc = r.pick([
        ['A home office needs Wi-Fi with one shared passphrase and the strongest current protection.', 'WPA3-Personal (SAE)', ['WPA2-Personal (PSK) with TKIP', 'WEP', 'WPA3-Enterprise with RADIUS']],
        ['A company wants each employee to log in with their own AD credentials on Wi-Fi.', 'WPA2/WPA3-Enterprise (802.1X with a RADIUS server)', ['WPA2-Personal with a long PSK', 'Open network with MAC filtering', 'WEP with a 128-bit key']],
        ['Which encryption does WPA2 use?', 'AES-CCMP', ['RC4', 'TKIP only', 'GCMP-256 only']],
        ['What does SAE in WPA3-Personal protect against that WPA2-PSK does not?', 'Offline dictionary attacks on a captured handshake', ['Rogue APs', 'Jamming', 'MAC spoofing']],
        ['In 802.1X, what is the WLC/AP role?', 'Authenticator (passes EAP between client and RADIUS)', ['Supplicant', 'Authentication server', 'Certificate authority']],
        ['Which of these is the weakest and must not be used?', 'WEP', ['WPA2-Enterprise', 'WPA3-Personal', 'WPA3-Enterprise']],
        ['A guest SSID should let visitors in after accepting terms on a web page. What do you set up?', 'A guest WLAN with web authentication (captive portal)', ['802.1X with RADIUS', 'WPA3-Enterprise', 'MAC filtering']],
      ] as [string, string, string[]][]);
      return mcq(r, sc[0], sc[1], sc[2], 'Personal = one passphrase (PSK/SAE). Enterprise = 802.1X/EAP with per-user credentials via RADIUS. WPA2 = AES-CCMP; WPA3 adds SAE and PMF.', ['wireless']);
    },
  },
  // ch11-sdn
  'rest-api': {
    title: 'REST verbs, status codes and planes',
    gen: (r) => {
      const q = r.int(0, 2);
      if (q === 0) {
        const v = r.pick([['create a new VLAN on the controller', 'POST'], ['read the device inventory', 'GET'], ['replace a whole interface config', 'PUT'], ['remove a site', 'DELETE'], ['change only the description of a device', 'PATCH']]);
        return mcq(r, `Which HTTP method would you use to **${v[0]}** through a REST API?`, v[1], ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'], 'CRUD: Create = POST, Read = GET, Update = PUT (replace) / PATCH (partial), Delete = DELETE.', ['rest']);
      }
      if (q === 1) {
        const c = r.pick([['200', 'OK'], ['201', 'Created'], ['204', 'No Content'], ['400', 'Bad Request'], ['401', 'Unauthorized'], ['403', 'Forbidden'], ['404', 'Not Found'], ['500', 'Internal Server Error']]);
        return mcq(r, `A REST call returns **${c[0]}**. What does it mean?`, c[1], r.shuffle(['OK', 'Created', 'No Content', 'Bad Request', 'Unauthorized', 'Forbidden', 'Not Found', 'Internal Server Error'].filter((x) => x !== c[1])).slice(0, 3), '2xx success, 4xx client error (401 = no/bad credentials, 403 = authenticated but not allowed), 5xx server error.', ['rest']);
      }
      const p = r.pick([['OSPF exchanging LSAs', 'Control plane'], ['A switch forwarding a frame using its MAC table', 'Data plane'], ['An admin logging in with SSH', 'Management plane'], ['SNMP polling interface counters', 'Management plane'], ['STP electing a root bridge', 'Control plane'], ['A router rewriting the MAC header on a packet', 'Data plane']]);
      return mcq(r, `Which plane: **${p[0]}**?`, p[1], ['Control plane', 'Data plane', 'Management plane', 'Application plane'], 'Control = building tables (routing, STP, ARP). Data = forwarding traffic. Management = configuring/monitoring the device.', ['sdn']);
    },
  },
  // ch11-data
  'json-read': {
    title: 'Read JSON',
    gen: (r) => {
      const host = r.pick(['SW1', 'R1', 'CORE1', 'EDGE2']);
      const vl = r.shuffle([10, 20, 30, 40, 99]).slice(0, r.int(2, 4)).sort((a, b) => a - b);
      const up = r.next() < 0.5;
      const obj = { hostname: host, mgmt_ip: `10.0.0.${r.int(2, 250)}`, vlans: vl, interfaces: [{ name: 'Gi0/1', enabled: up, mtu: 1500 }], snmp: null };
      const pretty = JSON.stringify(obj, null, 2);
      const q = r.int(0, 3);
      if (q === 0) return { type: 'short', kind: 'number', prompt: `${block(pretty)}\n\nHow many VLANs are in the \`vlans\` array?`, answer: [String(vl.length)], explain: `\`vlans\` is an array of ${vl.length} numbers: ${vl.join(', ')}.`, tags: ['json'] };
      if (q === 1) return { type: 'short', kind: 'text', prompt: `${block(pretty)}\n\nWhat JSON type is the value of \`interfaces\`? (object, array, string, number, boolean or null)`, answer: ['array'], explain: '`[ ... ]` is an array: an ordered list. Each element here, `{ ... }`, is an object with name/value pairs. `snmp` is null, `hostname` a string, `mtu` a number.', shape: 'explain', concept: 'json-read', tags: ['json'] };
      if (q === 2) return { type: 'short', kind: 'text', prompt: `${block(pretty)}\n\nWhat is the value of \`interfaces[0].enabled\`?`, answer: [String(up)], explain: `\`interfaces[0]\` is the first object in the array (counting from 0); its \`enabled\` key holds the boolean ${up}. Booleans are lowercase true/false without quotes; "true" in quotes would be a string.`, shape: 'explain', concept: 'json-read', tags: ['json'] };
      const bad = r.pick([
        [`{"hostname": "${host}", "vlans": [${vl.join(', ')}],}`, 'trailing comma before }'],
        [`{'hostname': '${host}'}`, 'single quotes'],
        [`{"hostname": "${host}" "vlans": [${vl[0]}]}`, 'missing comma between pairs'],
        [`{hostname: "${host}"}`, 'unquoted key'],
      ]);
      return mcq(r, `What is wrong with this JSON?\n\n${block(bad[0])}`, bad[1] === 'trailing comma before }' ? 'A trailing comma' : bad[1] === 'single quotes' ? 'Strings and keys must use double quotes' : bad[1] === 'missing comma between pairs' ? 'A comma is missing between key/value pairs' : 'The key is not in double quotes', ['A trailing comma', 'Strings and keys must use double quotes', 'A comma is missing between key/value pairs', 'The key is not in double quotes', 'Nothing, it is valid'], `Problem: ${bad[1]}. Valid JSON needs double quotes around every key and string, commas between pairs, and no comma after the last item.`, ['json']);
    },
  },
  // ch11-ai
  'ai-ops': {
    title: 'AI agents in network operations: safe or not',
    gen: (r) => {
      const sc = r.pick([
        ['An AI agent runs `show ip ospf neighbor` on all routers every 5 minutes and summarises problems.', 'Fine to automate: read-only and low risk', ['Needs human approval first: it changes the network', 'Not acceptable: AI must not touch devices', 'Fine only if the agent has privilege 15']],
        ['An AI agent wants to push `no router ospf 1` to fix a loop it believes it found.', 'Needs human approval first: it changes the network', ['Fine to automate: read-only and low risk', 'Fine, agents are usually right', 'Fine outside business hours']],
        ['An AI assistant drafts an ACL from your description; you will paste it into production.', 'Review and test it in a lab first: generated config can be wrong', ['Paste it directly, it was generated for this network', 'Ask the AI to double-check and then paste', 'Only check the first line']],
        ['A model forecasts that link utilisation on the WAN will hit 95% next Tuesday.', 'Predictive AI', ['Generative AI', 'Agentic AI pushing changes', 'Rule-based automation']],
        ['An assistant writes a plain-English summary of 2,000 syslog lines.', 'Generative AI', ['Predictive AI', 'SNMP', 'NetFlow']],
        ['You are about to paste a full running-config into a public chatbot.', 'Remove secrets (passwords, keys, SNMP communities, public IPs) first or use an approved tool', ['Fine, configs are not sensitive', 'Fine if you ask the bot not to store it', 'Only remove the hostname']],
        ['An agent should open tickets, collect show outputs and propose a fix for interface-down alerts.', 'Good design: read-only tools, a proposal, a human approves the change', ['Give it enable access so it can fix things itself', 'Not possible: agents cannot use tools', 'Let it reload the switch automatically']],
      ] as [string, string, string[]][]);
      return mcq(r, sc[0], sc[1], sc[2], 'Read-only actions can be automated; changes need review and approval; validate generated config; protect sensitive data; predictive = forecasting, generative = producing text/config.', ['ai']);
    },
  },
};
