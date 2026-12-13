// Scenario generators for the modules that had only hand-written items:
// read-the-output and predict-the-outcome drills for switching, services,
// security, wireless and automation. Same rules as generators.ts: a seed
// always rebuilds the same item, and every answer is auto-checkable.
import type { Rng } from './rng.js';
import type { PracticeItem } from './types.js';

type Gen = (r: Rng) => Omit<PracticeItem, 'id'>;

const mcq = (r: Rng, prompt: string, right: string, wrong: string[], explain: string, tags?: string[]): Omit<PracticeItem, 'id'> => {
  const opts = r.shuffle([right, ...r.shuffle([...new Set(wrong)].filter((w) => w !== right)).slice(0, 3)]);
  return { type: 'mcq', prompt, options: opts, answer: opts.indexOf(right), explain, tags };
};
const block = (s: string) => '```\n' + s + '\n```';
const macOf = (r: Rng) => Array.from({ length: 3 }, () => r.int(0, 0xffff).toString(16).padStart(4, '0')).join('.');
const hex = (n: number, w: number) => n.toString(16).padStart(w, '0');

export const generators2: Record<string, { title: string; gen: Gen }> = {
  // ch01-interfaces
  'interface-errors': {
    title: 'Diagnose interface counters',
    gen: (r) => {
      const intf = `GigabitEthernet0/${r.int(1, 24)}`;
      const cases = [
        { cause: 'Duplex mismatch (this side half duplex)', ev: 'the late collision count on a half-duplex port', duplex: 'Half-duplex, 100Mb/s', crc: r.int(0, 20), late: r.int(150, 3000), runts: r.int(0, 30), coll: r.int(500, 9000), giants: 0, drops: 0, explain: 'Late collisions happen only on a half-duplex port whose neighbour sends at full duplex (it never waits). Fix the duplex/speed settings, preferably auto on both ends.' },
        { cause: 'Bad cable or interference (physical layer)', ev: 'the CRC count on a full-duplex port with no collisions', duplex: 'Full-duplex, 1000Mb/s', crc: r.int(800, 25000), late: 0, runts: r.int(0, 40), coll: 0, giants: 0, drops: 0, explain: 'A CRC error means the frame arrived damaged. With full duplex there are no collisions, so the damage happened on the wire: cable, connector, SFP or interference.' },
        { cause: 'Frames bigger than this port accepts (MTU or jumbo mismatch)', ev: 'the giants count', duplex: 'Full-duplex, 1000Mb/s', crc: 0, late: 0, runts: 0, coll: 0, giants: r.int(200, 9000), drops: 0, explain: 'Giants are frames over the maximum size. The neighbour sends jumbo frames (or a bigger MTU) that this port does not accept.' },
        { cause: 'Congestion: more traffic than the link can send', ev: 'the Total output drops count', duplex: 'Full-duplex, 1000Mb/s', crc: 0, late: 0, runts: 0, coll: 0, giants: 0, drops: r.int(5000, 90000), explain: 'Output drops happen when the outgoing queue is full: the link is too busy. It is a capacity problem, not a cable problem.' },
        { cause: 'Nothing wrong: the counters are clean', ev: 'the zero error counters', duplex: 'Full-duplex, 1000Mb/s', crc: 0, late: 0, runts: 0, coll: 0, giants: 0, drops: 0, explain: 'Zero errors, zero drops and full duplex: the interface is healthy. Look elsewhere.' },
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
      const evQ = mcq(r, 'Which part of the output is the strongest evidence for that?', c.ev, cases.map((x) => x.ev).concat('the 5 minute input rate'), `${c.ev[0].toUpperCase()}${c.ev.slice(1)}: ${c.explain}`);
      const evNote = new Map(cases.map((x) => [x.ev, `That would point to: ${x.cause.toLowerCase()}. Is that counter non-zero here?`]));
      evQ.notes = evQ.options!.map((o) => (o === c.ev ? '' : evNote.get(o) ?? 'Rates show load, not faults.'));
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
      return mcq(
        r,
        `${sw ? 'SW1 Gi0/1' : 'R1 G0/0'} is hard-coded to \`speed ${speed}\` and \`duplex ${forcedDuplex}\` (autonegotiation off). The PC NIC on the other end is left on auto. What does the PC end up with?`,
        right,
        [`Speed ${speed} Mb/s, ${fallback === 'full' ? 'half' : 'full'} duplex`, `Speed 1000 Mb/s, full duplex`, 'The link stays down'],
        `The auto side senses the speed from the signal (parallel detection), but duplex cannot be sensed, so at 10/100 it falls back to half duplex.${mismatch ? ' Here that is a duplex mismatch: expect late collisions on the half side and CRC errors on the full side.' : ' Here both ends happen to agree.'}`,
        ['interfaces'],
      );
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
      return mcq(r, q, right, wrong, explain, ['virtualization']);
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
      return mcq(
        r,
        `SW1: \`channel-group 1 mode ${a}\` on Gi0/1-2. SW2: \`channel-group 1 mode ${b}\` on its two links. All other settings match. Result?`,
        right,
        ['Forms, using LACP', 'Forms, using PAgP', 'Does not form (both sides only wait)', 'Does not form (on only works with on)', 'Does not form (LACP and PAgP do not talk to each other)', 'Forms, with no negotiation protocol'],
        why,
        ['etherchannel'],
      );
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
      return mcq(r, `${block(out)}\n\nWhat does the flag on **${ports[badPort]}** tell you?`, meaning[f], Object.values(meaning).concat('Bundled and forwarding'), 'P = bundled, s = suspended (mismatch), I = stand-alone (no negotiation partner), D = down.', ['etherchannel']);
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
      if (q === 0) return mcq(r, `On SW1, \`${cmd}\`:\n\n${block(out)}\n\nWhich interface on **the neighbor** connects to SW1?`, remote.replace('Gig ', 'Gi'), [local.replace('Gig ', 'Gi'), 'Gi0/1 on SW1', 'It cannot be told from this output'], `"Local Intf" is SW1's own port; "Port ID" is the neighbor's port.`, ['cdp']);
      if (q === 1) return mcq(r, `On SW1, \`${cmd}\`:\n\n${block(out)}\n\nWhich SW1 interface leads to ${dev}?`, local.replace('Gig ', 'Gi'), [remote.replace('Gig ', 'Gi'), 'Gi0/0', 'Vlan1'], `"Local Intf" is the port on the device where you ran the command.`, ['cdp']);
      return mcq(r, `You need neighbor discovery with a **${r.pick(['non-Cisco IP phone', 'Juniper switch', 'Linux server running lldpd', 'multi-vendor network'])}**. What do you enable?`, 'LLDP (`lldp run`), the open IEEE 802.1AB standard', ['CDP (`cdp run`), it works with every vendor', 'Nothing: CDP is on by default and sees all devices', 'SNMP'], 'CDP is Cisco-proprietary (on by default); LLDP is the standard (off by default on IOS).', ['lldp']);
    },
  },
  // ch05-edge
  'stp-guard': {
    title: 'PortFast, BPDU guard and root guard outcomes',
    gen: (r) => {
      const sc = r.pick([
        { cfg: 'spanning-tree portfast\nspanning-tree bpduguard enable', ev: 'a user plugs in a small switch that sends BPDUs', right: 'The port goes err-disabled', explain: 'BPDU guard shuts the port (err-disabled) on any BPDU. Recover with shutdown/no shutdown or errdisable recovery.' },
        { cfg: 'spanning-tree portfast', ev: 'a PC is plugged in', right: 'The port goes straight to forwarding', explain: 'PortFast skips listening/learning on edge ports.' },
        { cfg: 'spanning-tree guard root', ev: 'a new switch with a better (lower) bridge ID is connected and sends superior BPDUs', right: 'The port goes root-inconsistent (blocking) until the superior BPDUs stop', explain: 'Root guard keeps the root where you designed it; it recovers on its own when superior BPDUs stop.' },
        { cfg: 'spanning-tree guard root', ev: 'the downstream switch sends normal inferior BPDUs', right: 'Nothing changes: the port keeps forwarding', explain: 'Root guard only reacts to superior BPDUs.' },
        { cfg: 'spanning-tree portfast\nspanning-tree bpdufilter enable', ev: 'a switch is plugged in and a loop forms', right: 'BPDUs are ignored and the port keeps forwarding, so the loop is not blocked', explain: 'BPDU filter (interface level) stops sending and ignores BPDUs: dangerous, a loop goes undetected.' },
      ]);
      return mcq(r, `Access port Gi0/${r.int(2, 24)}:\n\n${block(sc.cfg)}\n\nThen ${sc.ev}. What happens?`, sc.right, ['The port goes err-disabled', 'The port goes straight to forwarding', 'The port goes root-inconsistent (blocking) until the superior BPDUs stop', 'Nothing changes: the port keeps forwarding', 'The port goes through listening and learning (30 s) first'], sc.explain, ['stp']);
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
        return { type: 'short', kind: 'ip', prompt: `\`show ip nat translations\` on R1:\n\n${block(out)}\n\nWhat is the **${term}** address (IP only)?`, answer: [val], explain: 'Inside local = the host\'s real private IP. Inside global = what the Internet sees for it. Outside global = the real remote IP.', tags: ['nat'] };
      return mcq(r, `\`show ip nat translations\` on R1:\n\n${block(out)}\n\nThe server ${outGlobal} sends its reply. What destination IP is on that packet when it arrives at R1's outside interface?`, inGlobal, [inLocal, outGlobal, '255.255.255.255'], `Return traffic is addressed to the inside global ${inGlobal}${pat ? `:${gp}` : ''}; R1 translates it back to ${inLocal}${pat ? `:${lp}` : ''}.`, ['nat']);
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
        return mcq(r, `R1 has \`${sc.cfg.split('\n').pop()}\` but \`show ip nat translations\` stays empty while users browse. Pings to the Internet from R1 itself work. What is the most likely missing piece?`, '`ip nat inside` / `ip nat outside` on the interfaces', ['A default route on the PCs', '`ip routing`', '`service nat enable`'], 'NAT only happens on traffic going from an `ip nat inside` interface to an `ip nat outside` interface. Also check that ACL 1 matches the inside hosts.', ['nat']);
      return mcq(r, `What does this R1 config do?\n\n${block(sc.cfg)}`, sc.right, sc.wrong, 'Static = fixed 1:1. Dynamic = 1:1 from a pool, first come first served. Overload (PAT) = many:1 using ports.', ['nat']);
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
        return mcq(r, `${proto} on VLAN 10. R1: ${ip1}, priority ${p1}. R2: ${ip2}, priority ${p2}. Both boot at the same time. Which router becomes ${role}?`, best, [best === 'R1' ? 'R2' : 'R1', 'Both (they load-balance)', 'Neither until preempt is configured'], `Highest priority wins${p1 === p2 ? '; on a tie, the highest interface IP wins' : ''}.`, ['fhrp']);
      const preempt = r.next() < 0.5 || proto === 'VRRP';
      const hiP = Math.max(p1, p2) === Math.min(p1, p2) ? p1 + 10 : Math.max(p1, p2), loP = Math.min(p1, p2);
      const hi = r.pick(['R1', 'R2']);
      const lo = hi === 'R1' ? 'R2' : 'R1';
      const right = preempt ? `${hi} takes over again` : `${lo} stays ${role}`;
      return mcq(
        r,
        `${proto}: ${hi} (priority ${hiP}) is ${role}, ${lo} (priority ${loP}) is backup. ${hi} reloads, ${lo} takes over, then ${hi} comes back.${proto === 'VRRP' ? ' Preemption is left at its default.' : preempt ? ` ${hi} has \`standby 1 preempt\`.` : ' Nobody has preempt configured.'} What happens?`,
        right,
        [`${hi} takes over again`, `${lo} stays ${role}`, 'Both become active (split brain)', 'The virtual IP goes down until an admin intervenes'],
        proto === 'VRRP' ? 'VRRP preempts by default, so the higher priority router takes back the master role.' : preempt ? 'With preempt, the higher priority router takes the active role back.' : 'HSRP does not preempt by default: the current active keeps the role.',
        ['fhrp'],
      );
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
      return mcq(r, `${block(cfg)}\n\n${seen} different devices (MACs) send frames on ${intf} through a small hub. What happens when the ${seen === 1 ? 'first' : seen === 2 ? 'second' : seen === 3 ? 'third' : 'fourth'} MAC appears?`, right, [...Object.values(res), 'Nothing: all MACs are within the maximum and are learned'], `Maximum ${max}, ${seen} MACs: ${violated ? `violation, mode ${mode}.` : 'no violation.'} shutdown = err-disable (default); restrict = drop + log + count; protect = drop only.`, ['port-security']);
    },
  },
  'dhcp-snoop-dai': {
    title: 'DHCP snooping, DAI, storm control',
    gen: (r) => {
      const sc = r.pick([
        { q: 'DHCP snooping is on for VLAN 10. A rogue DHCP server on an **untrusted** access port sends a DHCPOFFER. What happens?', right: 'The switch drops the OFFER', wrong: ['It is forwarded to the clients', 'The port becomes trusted', 'The real server is disabled'], explain: 'Server messages (OFFER, ACK) are only allowed on trusted ports, e.g. the uplink toward the real server.' },
        { q: 'DHCP snooping is on. A PC on an untrusted port sends a **DHCPDISCOVER**. What happens?', right: 'It is forwarded normally (clients may send DISCOVER/REQUEST on untrusted ports)', wrong: ['The switch drops it', 'The port goes err-disabled', 'It is answered by the switch'], explain: 'Untrusted ports may send client messages; only server messages are blocked.' },
        { q: 'DAI is on for VLAN 10 and uses the DHCP snooping binding table. A host sends a gratuitous ARP claiming the gateway IP with its own MAC. What happens?', right: 'The ARP is dropped because the IP-MAC pair is not in the binding table', wrong: ['All hosts update their ARP caches', 'The gateway is shut down', 'The switch learns a new binding'], explain: 'DAI checks ARP on untrusted ports against snooping bindings: this stops ARP spoofing / man-in-the-middle.' },
        { q: `\`storm-control broadcast level ${r.pick([1, 5, 10])}.00\` is on Gi0/5 with the default action. Broadcast traffic exceeds the level. What happens?`, right: 'Broadcast traffic above the level is dropped until it falls below', wrong: ['The port goes err-disabled', 'All traffic is dropped forever', 'Nothing, it only logs'], explain: 'Default action is to filter the excess; `storm-control action shutdown` would err-disable the port instead.' },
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
      if (q === 1) return mcq(r, `${block(pretty)}\n\nWhat JSON type is the value of \`interfaces\`?`, 'Array (of objects)', ['Object', 'String', 'Number'], '`[ ... ]` is an array; each element `{ ... }` is an object.', ['json']);
      if (q === 2) return mcq(r, `${block(pretty)}\n\nWhat is \`interfaces[0].enabled\`?`, String(up), [String(!up), '"true"', 'null'], 'Booleans are lowercase true/false, without quotes.', ['json']);
      const bad = r.pick([
        [`{"hostname": "${host}", "vlans": [${vl.join(', ')}],}`, 'trailing comma before }'],
        [`{'hostname': '${host}'}`, 'single quotes'],
        [`{"hostname": "${host}" "vlans": [${vl[0]}]}`, 'missing comma between pairs'],
        [`{hostname: "${host}"}`, 'unquoted key'],
      ]);
      return mcq(r, `What is wrong with this JSON?\n\n${block(bad[0])}`, bad[1] === 'trailing comma before }' ? 'A trailing comma' : bad[1] === 'single quotes' ? 'Strings and keys must use double quotes' : bad[1] === 'missing comma between pairs' ? 'A comma is missing between key/value pairs' : 'The key is not in double quotes', ['A trailing comma', 'Strings and keys must use double quotes', 'A comma is missing between key/value pairs', 'The key is not in double quotes', 'Nothing, it is valid'], `Problem: ${bad[1]}.`, ['json']);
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
