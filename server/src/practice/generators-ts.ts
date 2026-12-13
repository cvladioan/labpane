// Level 4: troubleshooting generators. Each one builds a broken scenario from a seed
// (realistic IOS output with one fault planted) and asks for the cause or the fix.
import type { Rng } from './rng.js';
import type { PracticeItem } from './types.js';
import { intToIp, ipToInt, maskOf, networkOf } from './ipv4.js';

type Gen = (r: Rng) => Omit<PracticeItem, 'id'>;
const mcq = (r: Rng, prompt: string, right: string, wrong: string[], explain: string, tags?: string[]): Omit<PracticeItem, 'id'> => {
  const opts = r.shuffle([right, ...r.shuffle([...new Set(wrong)].filter((w) => w !== right)).slice(0, 3)]);
  return { type: 'mcq', prompt, options: opts, answer: opts.indexOf(right), explain, tags, level: 4 };
};
const block = (s: string) => '```\n' + s + '\n```';

export const tsGenerators: Record<string, { title: string; level: number; gen: Gen }> = {
  'ts-host-config': {
    title: 'Troubleshoot: host IP settings',
    level: 4,
    gen: (r) => {
      const p = r.pick([24, 25, 26, 27]);
      const net = networkOf(`192.168.${r.int(1, 200)}.${r.int(0, 255)}`, p);
      const base = ipToInt(net);
      const size = 2 ** (32 - p);
      const gw = intToIp(base + 1);
      const host = intToIp(base + r.int(2, size - 3));
      const fault = r.pick(['gateway', 'mask', 'ip', 'dns', 'none'] as const);
      let ip = host, mask = maskOf(p), dg = gw;
      const dns = '10.10.10.53';
      let shownDns = dns;
      if (fault === 'gateway') dg = intToIp(base + size + 1); // gateway in another subnet
      const shortP = p === 24 ? 16 : p - r.int(2, 4);
      if (fault === 'mask') mask = maskOf(shortP);
      // For the mask fault: a server in another VLAN that the too-short mask wrongly makes look local.
      const wide = ipToInt(networkOf(host, shortP));
      const srvInt = base + size < wide + 2 ** (32 - shortP) ? base + size + 10 : base - size + 10;
      const server = intToIp(srvInt);
      if (fault === 'ip') ip = intToIp(base + size + r.int(2, 20));
      if (fault === 'dns') shownDns = '0.0.0.0';
      const rows = `IPv4 Address. . . . : ${ip}\nSubnet Mask . . . . : ${mask}\nDefault Gateway . . : ${dg}\nDNS Servers . . . . : ${shownDns}`;
      const why: Record<typeof fault, string> = {
        gateway: `The gateway must be inside ${net}/${p}; ${dg} is not.`,
        mask: `${mask} is /${shortP}; the router uses /${p}.`,
        ip: `${ip} is not inside ${net}/${p}, the VLAN 10 subnet.`,
        dns: 'DNS Servers shows 0.0.0.0, so no names can be resolved.',
        none: 'Every setting matches the router.',
      };
      const sign: Record<typeof fault, string> = {
        gateway: `the gateway outside ${net}/${p}`, mask: `a mask other than ${maskOf(p)}`, ip: `an IP outside ${net}/${p}`, dns: 'DNS Servers 0.0.0.0', none: 'every setting matching the router',
      };
      const labels: Record<typeof fault, string> = {
        gateway: 'The default gateway is the wrong address (not the router\'s VLAN 10 interface)',
        mask: 'The subnet mask is wrong, so the PC thinks remote hosts are local',
        ip: 'The PC\'s IP address is in the wrong subnet for this VLAN',
        dns: 'No DNS server, so names fail but IP addresses work',
        none: 'The PC settings are fine: look further on (switch, router, server)',
      };
      const others = r.shuffle((Object.keys(labels) as (typeof fault)[]).filter((f) => f !== fault)).slice(0, 3);
      const options = r.shuffle([fault, ...others]);
      const cause = {
        type: 'mcq' as const,
        prompt: 'What is the most likely problem?',
        options: options.map((f) => labels[f]),
        answer: options.indexOf(fault),
        notes: options.map((f) => (f === fault ? '' : `If it were this, ipconfig would show ${sign[f]}. Look again at the output.`)),
        explain: `Subnet ${net}/${p} (mask ${maskOf(p)}), gateway ${gw}. ${why[fault]}`,
      };
      const fix = {
        gateway: { type: 'short' as const, kind: 'ip' as const, prompt: 'What should the default gateway be?', answer: [gw], explain: `The router's VLAN 10 interface, ${gw}, is the only gateway inside ${net}/${p}.` },
        mask: { type: 'short' as const, kind: 'ip' as const, prompt: 'What should the subnet mask be?', answer: [maskOf(p)], explain: `The router uses /${p} = ${maskOf(p)}. With /${shortP}, ${server} looks local, so the PC ARPs for it instead of using the gateway.` },
        ip: { type: 'short' as const, kind: 'ip' as const, prompt: 'Which network address must the PC\'s IP fall in?', answer: [net], explain: `VLAN 10 is ${net}/${p}; the PC needs a free host address from that range (not ${gw}).` },
        dns: { type: 'short' as const, kind: 'text' as const, prompt: 'Which command-line tool, on Windows or Linux, confirms that names do not resolve? (tool name)', answer: ['nslookup', 'dig'], explain: 'nslookup www.example.com fails while ping to an IP address works: a pure DNS fault. Then set the DNS server (here 10.10.10.53) or fix the DHCP option.' },
        none: { type: 'short' as const, kind: 'ip' as const, prompt: 'Which address do you ping first to move the search beyond the PC?', answer: [gw], explain: `The settings are right, so test the path: ping the gateway ${gw}, then beyond it, to find where it breaks.` },
      }[fault];
      return {
        ...cause,
        prompt: `PC on VLAN 10. The router's VLAN 10 interface is **${gw}/${p}**. \`ipconfig\` on the PC:\n\n${block(rows)}\n\n${fault === 'mask' ? `Websites open fine, but the user cannot reach the file server **${server}** in VLAN 20 (behind the same router).` : 'The user cannot open a website by name.'}`,
        parts: [cause, fix],
        level: 4, shape: 'diagnose', concept: 'ts-host-config', tags: ['addressing'],
      } as Omit<PracticeItem, 'id'>;
    },
  },
  'ts-vlan-trunk': {
    title: 'Troubleshoot: VLANs and trunks',
    gen: (r) => {
      const v = r.pick([10, 20, 30]);
      const other = v === 10 ? 20 : 10;
      const port = `Gi0/${r.int(2, 12)}`;
      const fault = r.pick(['access-vlan', 'not-allowed', 'native', 'vlan-missing', 'trunk-down'] as const);
      const vlanBrief = `VLAN Name        Status    Ports
---- ----------- --------- ------------------------------
1    default     active    Gi0/13, Gi0/14
${fault === 'vlan-missing' ? '' : `${v}   STAFF${v}     active    ${fault === 'access-vlan' ? '' : port}\n`}${other}   STAFF${other}     active    Gi0/20${fault === 'access-vlan' ? `, ${port}` : ''}`;
      const allowed = fault === 'not-allowed' ? `1,${other},99` : `1,10,20,30,99`;
      // show interfaces trunk lists only trunking ports, so a failed trunk shows up as an empty table plus an access port.
      const trunk = fault === 'trunk-down'
        ? `(no output)\n\nSW1# show interfaces Gi0/1 switchport | include Mode\nAdministrative Mode: dynamic auto\nOperational Mode: static access`
        : `Port   Mode  Encapsulation  Status        Native vlan
Gi0/1  on    802.1q         trunking      ${fault === 'native' ? '1' : '99'}

Port   Vlans allowed on trunk
Gi0/1  ${allowed}`;
      const right = {
        'access-vlan': `${port} is in VLAN ${other} instead of VLAN ${v}`,
        'not-allowed': `VLAN ${v} is not allowed on the trunk Gi0/1`,
        native: 'Native VLAN mismatch on the trunk (this side 1, the other side 99)',
        'vlan-missing': `VLAN ${v} does not exist on SW1, so its ports are inactive`,
        'trunk-down': 'Gi0/1 is not trunking (dynamic auto, and the other side did not ask for a trunk)',
      }[fault];
      const q = mcq(
        r,
        `PC1 on SW1 ${port} should be in VLAN ${v} and reach its gateway across trunk Gi0/1 (the other switch uses native VLAN 99). It cannot.\n\n\`show vlan brief\`\n${block(vlanBrief)}\n\`show interfaces trunk\`\n${block(trunk)}\nWhat is the fault?`,
        right,
        [`${port} is in VLAN ${other} instead of VLAN ${v}`, `VLAN ${v} is not allowed on the trunk Gi0/1`, 'Native VLAN mismatch on the trunk (this side 1, the other side 99)', `VLAN ${v} does not exist on SW1, so its ports are inactive`, 'Gi0/1 is not trunking (dynamic auto, and the other side did not ask for a trunk)'],
        `${right}. Check access VLAN membership (show vlan brief), then the trunk: trunking status, allowed list, native VLAN on both ends.`,
        ['vlans', 'trunks'],
      );
      const fix = {
        'access-vlan': { prompt: `Which interface command on ${port} fixes it?`, answer: [`switchport access vlan ${v}`] },
        'not-allowed': { prompt: 'Which interface command on Gi0/1 fixes it without removing other VLANs?', answer: [`switchport trunk allowed vlan add ${v}`] },
        native: { prompt: 'Which interface command on Gi0/1 fixes it?', answer: ['switchport trunk native vlan 99'] },
        'vlan-missing': { prompt: 'Which global command on SW1 fixes it?', answer: [`vlan ${v}`] },
        'trunk-down': { prompt: 'Which interface command on Gi0/1 fixes it?', answer: ['switchport mode trunk'] },
      }[fault];
      return { ...q, fixCmd: fix } as typeof q;
    },
    level: 4,
  },
  'ts-stp': {
    title: 'Troubleshoot: spanning tree output',
    level: 4,
    gen: (r) => {
      const prioLocal = r.pick([32768, 28672]);
      const rootPrio = r.pick([4096, 8192, 24576]);
      const vlan = r.pick([1, 10, 20]);
      const isRoot = r.next() < 0.3;
      const rp = `Gi0/${r.int(1, 2)}`, alt = rp === 'Gi0/1' ? 'Gi0/2' : 'Gi0/1';
      const out = `VLAN${String(vlan).padStart(4, '0')}
  Spanning tree enabled protocol rstp
  Root ID    Priority    ${isRoot ? prioLocal + vlan : rootPrio + vlan}
             Address     ${isRoot ? '0011.2233.4455' : 'aabb.cc00.0100'}
             ${isRoot ? 'This bridge is the root' : `Cost        4\n             Port        1 (${rp})`}
  Bridge ID  Priority    ${prioLocal + vlan}  (priority ${prioLocal} sys-id-ext ${vlan})
             Address     0011.2233.4455

Interface  Role Sts Cost  Type
Gi0/1      ${isRoot ? 'Desg FWD' : rp === 'Gi0/1' ? 'Root FWD' : 'Altn BLK'} 4     P2p
Gi0/2      ${isRoot ? 'Desg FWD' : rp === 'Gi0/2' ? 'Root FWD' : 'Altn BLK'} 4     P2p
Gi0/5      Desg FWD 19    P2p Edge`;
      const q = r.int(0, 2);
      if (q === 0) return mcq(r, `\`show spanning-tree vlan ${vlan}\` on SW3:\n\n${block(out)}\n\nIs SW3 the root bridge for VLAN ${vlan}, and how can you tell?`, isRoot ? 'Yes: "This bridge is the root" and all ports are designated' : `No: the root ID differs from its own bridge ID and ${rp} is its root port`, ['Yes: "This bridge is the root" and all ports are designated', `No: the root ID differs from its own bridge ID and ${rp} is its root port`, 'Yes, because it has the lowest MAC on the network', 'Cannot tell without show cdp neighbors'], 'Compare Root ID with Bridge ID; a root bridge has no root port.', ['stp']);
      if (q === 1 && !isRoot) return { type: 'short', kind: 'text', prompt: `\`show spanning-tree vlan ${vlan}\` on SW3:\n\n${block(out)}\n\nWhich port is blocking to prevent a loop?`, answer: [alt], explain: `${alt} shows Altn BLK: the alternate port, a ready backup path to the root that discards until ${rp} (the root port) fails. Gi0/5 is an edge port to a host.`, tags: ['stp'], level: 4 };
      const lower = Math.max(0, rootPrio - 4096);
      if (isRoot) return { type: 'short', kind: 'text', prompt: `\`show spanning-tree vlan ${vlan}\` on SW3:\n\n${block(out)}\n\nIs SW3 already the root bridge for VLAN ${vlan}? (yes or no)`, answer: ['yes'], explain: '"This bridge is the root", the Root ID equals its own Bridge ID, and every port is designated: SW3 is root already, no command needed.', tags: ['stp'], level: 4 };
      return { type: 'short', kind: 'text', prompt: `\`show spanning-tree vlan ${vlan}\` on SW3:\n\n${block(out)}\n\nYou want SW3 to be root for VLAN ${vlan}. Write one command that does it.`, answer: [`spanning-tree vlan ${vlan} priority ${lower}`, `spanning-tree vlan ${vlan} root primary`, ...[0, 4096, 8192, 12288, 16384, 20480].filter((x) => x < rootPrio && x !== lower).map((x) => `spanning-tree vlan ${vlan} priority ${x}`)], explain: `The root's priority is ${rootPrio} (+${vlan} sys-id). Any multiple of 4096 below it wins, for example priority ${lower}, or let the macro pick: spanning-tree vlan ${vlan} root primary.`, tags: ['stp'], level: 4 };
    },
  },
  'ts-routing': {
    title: 'Troubleshoot: why does the ping fail?',
    level: 4,
    gen: (r) => {
      const fault = r.pick(['no-return', 'no-route', 'wrong-nh', 'interface-down', 'pc-gw'] as const);
      const out1 = `R1# show ip route
C   192.168.10.0/24 is directly connected, G0/0
C   10.0.12.0/30 is directly connected, G0/1${fault === 'interface-down' ? '' : ''}
${fault === 'no-route' || fault === 'wrong-nh' ? '' : 'S   192.168.30.0/24 [1/0] via 10.0.12.2'}

R1# show running-config | include ip route
${fault === 'no-route' ? '' : `ip route 192.168.30.0 255.255.255.0 ${fault === 'wrong-nh' ? '10.0.12.6' : '10.0.12.2'}`}`;
      const out2 = `R2# show ip route
C   10.0.12.0/30 is directly connected, G0/1
C   192.168.30.0/24 is directly connected, G0/0
${fault === 'no-return' ? '' : 'S   192.168.10.0/24 [1/0] via 10.0.12.1'}`;
      const ifs = `R2# show ip interface brief
Interface  IP-Address    Status                Protocol
G0/0       192.168.30.1  ${fault === 'interface-down' ? 'administratively down' : 'up                   '} ${fault === 'interface-down' ? 'down' : 'up'}
G0/1       10.0.12.2     up                    up`;
      const right = {
        'no-return': 'R2 has no route back to 192.168.10.0/24, so the replies are lost',
        'no-route': 'R1 has no route at all to 192.168.30.0/24 in its configuration',
        'wrong-nh': 'R1\'s static route uses next hop 10.0.12.6, which R1 cannot reach, so the route is not installed',
        'interface-down': 'R2 G0/0 (the server LAN) is shut down',
        'pc-gw': 'The routers are fine: check PC1\'s default gateway',
      }[fault];
      const q = mcq(
        r,
        `PC1 (192.168.10.10) cannot ping SRV (192.168.30.50). R1 G0/1 10.0.12.1/30 connects to R2 G0/1 10.0.12.2/30.\n\n${block(out1)}\n${block(out2)}\n${block(ifs)}\nWhat is the cause?`,
        right,
        ['R2 has no route back to 192.168.10.0/24, so the replies are lost', 'R1 has no route at all to 192.168.30.0/24 in its configuration', 'R1\'s static route uses next hop 10.0.12.6, which R1 cannot reach, so the route is not installed', 'R2 G0/0 (the server LAN) is shut down', 'The routers are fine: check PC1\'s default gateway'],
        `${right}. Walk the packet both ways: every router on the path needs a route to the destination AND the reply needs a route back.`,
        ['routing'],
      );
      const fix = {
        'no-return': { prompt: 'Which command on R2 fixes it?', answer: ['ip route 192.168.10.0 255.255.255.0 10.0.12.1'] },
        'no-route': { prompt: 'Which command on R1 fixes it?', answer: ['ip route 192.168.30.0 255.255.255.0 10.0.12.2'] },
        'wrong-nh': { prompt: 'Which static route should R1 have instead?', answer: ['ip route 192.168.30.0 255.255.255.0 10.0.12.2'] },
        'interface-down': { prompt: 'Which command under R2 G0/0 fixes it?', answer: ['no shutdown'] },
        'pc-gw': undefined,
      }[fault];
      return fix ? ({ ...q, fixCmd: fix } as typeof q) : q;
    },
  },
  'ts-ospf-neighbor': {
    title: 'Troubleshoot: OSPF neighbours',
    level: 4,
    gen: (r) => {
      const fault = r.pick(['hello', 'area', 'subnet', 'passive', 'mtu', 'rid', 'auth'] as const);
      const h = r.pick([10, 5]);
      const a = { area: 0, hello: h, dead: h * 4, ip: '10.0.12.1/30', rid: '1.1.1.1', passive: false, mtu: 1500 };
      const b = { area: 0, hello: h, dead: h * 4, ip: '10.0.12.2/30', rid: '2.2.2.2', passive: false, mtu: 1500 };
      if (fault === 'hello') { b.hello = h === 10 ? 5 : 10; b.dead = b.hello * 4; }
      if (fault === 'area') b.area = r.pick([1, 10]);
      if (fault === 'subnet') b.ip = '10.0.12.6/30';
      if (fault === 'passive') b.passive = true;
      if (fault === 'mtu') b.mtu = r.pick([1400, 9000]);
      if (fault === 'rid') b.rid = '1.1.1.1';
      const show = (n: string, x: typeof a) => `${n}# show ip ospf interface g0/1
GigabitEthernet0/1 is up, line protocol is up
  Internet Address ${x.ip}, Area ${x.area}
  Router ID ${x.rid}, Network Type BROADCAST, Cost: 1
  Timer intervals configured, Hello ${x.hello}, Dead ${x.dead}${x.passive ? '\n  No Hellos (Passive interface)' : ''}
  IP MTU ${x.mtu}${fault === 'auth' && n === 'R2' ? '\n  Simple password authentication enabled' : ''}`;
      const state = fault === 'mtu' ? 'R1# show ip ospf neighbor\nNeighbor ID  Pri  State        Dead Time  Address    Interface\n2.2.2.2      1    EXSTART/DR   00:00:35   10.0.12.2  Gi0/1' : 'R1# show ip ospf neighbor\n(no output)';
      const right = {
        hello: 'Hello/dead timers do not match',
        area: 'The interfaces are in different areas',
        subnet: 'The two interfaces are in different subnets',
        passive: 'R2\'s interface is passive, so it sends no hellos',
        mtu: 'MTU mismatch: the neighbours get stuck in EXSTART/EXCHANGE',
        rid: 'Both routers have the same router ID',
        auth: 'Authentication is on only on R2',
      }[fault];
      const q = mcq(
        r,
        `R1 and R2 should be OSPF neighbours on G0/1.\n\n${block(show('R1', a))}\n${block(show('R2', b))}\n${block(state)}\nWhy is there no FULL adjacency?`,
        right,
        Object.values({ hello: 'Hello/dead timers do not match', area: 'The interfaces are in different areas', subnet: 'The two interfaces are in different subnets', passive: 'R2\'s interface is passive, so it sends no hellos', mtu: 'MTU mismatch: the neighbours get stuck in EXSTART/EXCHANGE', rid: 'Both routers have the same router ID', auth: 'Authentication is on only on R2' }),
        `${right}. Neighbours must agree on: area, subnet/mask, hello/dead timers, authentication, MTU (else EXSTART), and have unique router IDs; passive interfaces send no hellos.`,
        ['ospf'],
      );
      const fix = {
        hello: { prompt: `Which interface command on R2 G0/1 makes its hellos match R1's?`, answer: [`ip ospf hello-interval ${h}`] },
        area: { prompt: 'Which interface command on R2 G0/1 puts it in area 0 of OSPF process 1?', answer: ['ip ospf 1 area 0'] },
        subnet: { prompt: 'Which interface command on R2 G0/1 puts it in R1\'s /30 with the address 10.0.12.2?', answer: ['ip address 10.0.12.2 255.255.255.252'] },
        passive: { prompt: 'Which router-ospf command on R2 lets G0/1 send hellos again?', answer: ['no passive-interface g0/1', 'no passive-interface gigabitethernet0/1'] },
        mtu: { prompt: 'Which interface command on R2 G0/1 makes its IP MTU match R1\'s?', answer: ['ip mtu 1500'] },
        rid: { prompt: 'Which router-ospf command on R2 gives it a unique router ID (use 2.2.2.2)?', answer: ['router-id 2.2.2.2'] },
        auth: { prompt: 'Which interface command on R2 G0/1 turns its OSPF authentication off so it matches R1?', answer: ['no ip ospf authentication'] },
      }[fault];
      return { ...q, fixCmd: fix } as typeof q;
    },
  },
  'ts-dhcp': {
    title: 'Troubleshoot: DHCP',
    level: 4,
    gen: (r) => {
      const fault = r.pick(['no-helper', 'helper-wrong-if', 'excluded-all', 'snooping', 'wrong-pool'] as const);
      const cfg = `R1# show running-config | section interface|dhcp
ip dhcp excluded-address 192.168.20.1 192.168.20.${fault === 'excluded-all' ? '254' : '10'}
ip dhcp pool VLAN20
 network ${fault === 'wrong-pool' ? '192.168.21.0' : '192.168.20.0'} 255.255.255.0
 default-router 192.168.20.1
interface G0/0.20
 encapsulation dot1Q 20
 ip address 192.168.20.1 255.255.255.0${fault === 'no-helper' || fault === 'helper-wrong-if' ? '' : ''}`;
      const relay = fault === 'no-helper' || fault === 'helper-wrong-if';
      const prompt = relay
        ? `PCs in VLAN 20 get 169.254.x.x addresses. The DHCP server is **10.9.9.9** in the data centre, not on R1.\n\n${block(`R1# show running-config interface G0/0.20\ninterface G0/0.20\n encapsulation dot1Q 20\n ip address 192.168.20.1 255.255.255.0\n!\ninterface G0/1\n ip address 10.0.12.1 255.255.255.252${fault === 'helper-wrong-if' ? '\n ip helper-address 10.9.9.9' : ''}`)}\nWhat is wrong?`
        : `PCs in VLAN 20 get 169.254.x.x addresses. R1 is the DHCP server.\n\n${block(cfg)}\n${fault === 'snooping' ? block('SW1# show ip dhcp snooping\nSwitch DHCP snooping is enabled\nDHCP snooping is configured on following VLANs: 20\nInterface    Trusted\n---------    -------\nGi0/1        no') + '\n(Gi0/1 is SW1\'s uplink to R1.)\n' : ''}What is wrong?`;
      const right = relay
        ? (fault === 'helper-wrong-if' ? 'ip helper-address is on G0/1; it must be on G0/0.20, the interface facing the clients' : 'There is no ip helper-address on G0/0.20, so DISCOVER broadcasts never leave the VLAN')
        : {
            'no-helper': 'Nothing in this output: check the switch and the client VLAN',
            'helper-wrong-if': 'Nothing in this output: check the switch and the client VLAN',
            'excluded-all': 'Every address in the pool is excluded',
            snooping: 'SW1\'s uplink to R1 is untrusted, so DHCP snooping drops the OFFERs',
            'wrong-pool': 'The pool network (192.168.21.0) does not match the interface subnet',
          }[fault];
      const fix = {
        'no-helper': { prompt: 'Which command on G0/0.20 fixes it?', answer: ['ip helper-address 10.9.9.9'] },
        'helper-wrong-if': { prompt: 'After removing the helper from G0/1, which command on G0/0.20 fixes it?', answer: ['ip helper-address 10.9.9.9'] },
        'excluded-all': { prompt: 'After removing the bad exclusion, which global command excludes only 192.168.20.1 to .10?', answer: ['ip dhcp excluded-address 192.168.20.1 192.168.20.10'] },
        snooping: { prompt: 'Which interface command on SW1 Gi0/1 fixes it?', answer: ['ip dhcp snooping trust'] },
        'wrong-pool': { prompt: 'Which command inside pool VLAN20 fixes it?', answer: ['network 192.168.20.0 255.255.255.0', 'network 192.168.20.0 /24'] },
      }[fault];
      const q = mcq(r, prompt, right, ['There is no ip helper-address on G0/0.20, so DISCOVER broadcasts never leave the VLAN', 'ip helper-address is on G0/1; it must be on G0/0.20, the interface facing the clients', 'Every address in the pool is excluded', 'SW1\'s uplink to R1 is untrusted, so DHCP snooping drops the OFFERs', 'The pool network (192.168.21.0) does not match the interface subnet', 'The default-router is wrong'], `${right}. 169.254.x.x (APIPA) means no OFFER reached the client.`, ['dhcp']);
      return { ...q, fixCmd: fix } as typeof q;
    },
  },
  'ts-nat': {
    title: 'Troubleshoot: NAT/PAT',
    level: 4,
    gen: (r) => {
      const fault = r.pick(['no-inside', 'acl', 'swapped', 'no-overload'] as const);
      const net = `192.168.${r.int(1, 50)}`;
      // A pool without overload is a real limit; "interface X" without overload gets overload added by IOS.
      const n = fault === 'no-overload' ? r.int(2, 4) : 0;
      const cfg = `interface G0/0
 ip address ${net}.1 255.255.255.0
 ${fault === 'no-inside' ? '' : fault === 'swapped' ? 'ip nat outside' : 'ip nat inside'}
interface G0/1
 ip address 203.0.113.2 255.255.255.252
 ${fault === 'swapped' ? 'ip nat inside' : 'ip nat outside'}
access-list 1 permit ${fault === 'acl' ? `${net.replace(/\.\d+$/, '.' + (Number(net.split('.')[2]) + 1))}.0` : `${net}.0`} 0.0.0.255
${fault === 'no-overload' ? `ip nat pool PUB 198.51.100.1 198.51.100.${n} netmask 255.255.255.248\nip nat inside source list 1 pool PUB` : 'ip nat inside source list 1 interface G0/1 overload'}`;
      const right = {
        'no-inside': 'G0/0 is missing ip nat inside',
        acl: 'ACL 1 does not match the inside hosts\' subnet',
        swapped: 'inside and outside are swapped on the interfaces',
        'no-overload': 'overload is missing, so each host needs its own pool address',
      }[fault];
      const fix = {
        'no-inside': { prompt: 'Which interface command on G0/0 fixes it?', answer: ['ip nat inside'] },
        acl: { prompt: 'Write the ACL 1 line that matches the inside hosts (after removing the wrong one).', answer: [`access-list 1 permit ${net}.0 0.0.0.255`] },
        swapped: { prompt: 'G0/1 gets ip nat outside. Which NAT command does G0/0 need instead?', answer: ['ip nat inside'] },
        'no-overload': { prompt: 'Write the corrected NAT rule that lets all hosts share the pool.', answer: ['ip nat inside source list 1 pool PUB overload'] },
      }[fault];
      const q = mcq(r, `Hosts in ${net}.0/24 ${fault === 'no-overload' ? `reach the Internet only ${n} at a time; the rest fail until a translation times out` : 'cannot reach the Internet; `show ip nat translations` is empty'}.\n\n${block(cfg)}\nWhat is the fault?`, right, ['G0/0 is missing ip nat inside', 'ACL 1 does not match the inside hosts\' subnet', 'inside and outside are swapped on the interfaces', 'overload is missing, so each host needs its own pool address', 'There is no default route'], `${right}.`, ['nat']);
      return { ...q, fixCmd: fix } as typeof q;
    },
  },
  'ts-acl': {
    title: 'Troubleshoot: ACL order and placement',
    level: 4,
    gen: (r) => {
      const host = `10.1.${r.int(1, 9)}.${r.int(10, 99)}`;
      const subnet = host.replace(/\.\d+$/, '.0');
      const svc = r.pick([['www', 80], ['https', 443], ['22', 22]] as [string, number][]);
      const fault = r.pick(['order', 'implicit', 'direction', 'wildcard'] as const);
      const lines =
        fault === 'order'
          ? [`deny ip ${subnet} 0.0.0.255 any`, `permit tcp host ${host} any eq ${svc[0]}`, 'permit ip any any']
          : fault === 'implicit'
            ? [`permit tcp host ${host} any eq ${svc[0]}`]
            : fault === 'wildcard'
              ? [`permit tcp ${host} 0.0.0.255 any eq ${svc[0]}`, `deny ip ${subnet} 0.0.0.255 any`, 'permit ip any any']
              : [`permit tcp host ${host} any eq ${svc[0]}`, `deny ip ${subnet} 0.0.0.255 any`, 'permit ip any any'];
      const where = fault === 'direction' ? 'out on G0/0 (the LAN interface where the hosts are)' : 'in on G0/0 (the LAN interface where the hosts are)';
      const goal = `Only ${host} in ${subnet}/24 may use port ${svc[1]}; the rest of the subnet is blocked; everyone else is allowed.`;
      const right = {
        order: `The deny for the whole subnet comes first, so ${host} never reaches its permit`,
        implicit: 'The implicit deny at the end blocks everyone else',
        direction: 'It is applied outbound on the LAN interface, so the hosts\' outgoing traffic is not filtered',
        wildcard: `The first line uses ${host} with wildcard 0.0.0.255, which matches the whole subnet`,
      }[fault];
      const ports = [`eq ${svc[0]}`, `eq ${svc[1]}`];
      const fix = {
        order: { prompt: `Write the line, with sequence number 5, that lets ${host} through before the deny.`, answer: ports.map((q) => `5 permit tcp host ${host} any ${q}`) },
        implicit: { prompt: 'Which line, added at the end, lets everyone else through?', answer: ['permit ip any any'] },
        direction: { prompt: 'Which interface command on G0/0 applies WEB in the right direction?', answer: ['ip access-group web in'] },
        wildcard: { prompt: 'Write the corrected first line (one host only).', answer: ports.flatMap((q) => [`permit tcp host ${host} any ${q}`, `permit tcp ${host} 0.0.0.0 any ${q}`]) },
      }[fault];
      const q = mcq(r, `Goal: ${goal}\n\n${block(`ip access-list extended WEB\n ${lines.join('\n ')}`)}\nApplied ${where}. Why does it not meet the goal?`, right, [`The deny for the whole subnet comes first, so ${host} never reaches its permit`, 'The implicit deny at the end blocks everyone else', 'It is applied outbound on the LAN interface, so the hosts\' outgoing traffic is not filtered', `The first line uses ${host} with wildcard 0.0.0.255, which matches the whole subnet`, 'Extended ACLs must be placed close to the destination'], `${right}. ACLs are read top-down, first match wins, with an implicit deny any at the end; direction is from the router's point of view.`, ['acl']);
      return { ...q, fixCmd: fix } as typeof q;
    },
  },
  'ts-ipv6': {
    title: 'Troubleshoot: IPv6 connectivity',
    level: 4,
    gen: (r) => {
      const pfx = `2001:db8:${r.int(1, 99).toString(16)}:${r.int(1, 99).toString(16)}`;
      const fault = r.pick(['no-unicast-routing', 'wrong-prefix', 'gw-global', 'no-route', 'ra-suppress'] as const);
      // The filter keeps the interface lines, and the static route's next hop sits on R1's G0/1 link.
      const out = `R1# show running-config | include ipv6|^interface
${fault === 'no-unicast-routing' ? '' : 'ipv6 unicast-routing\n'}interface G0/0
 ipv6 address ${pfx}::1/64${fault === 'ra-suppress' ? '\n ipv6 nd ra suppress all' : ''}
interface G0/1
 ipv6 address 2001:db8:0:12::1/64
${fault === 'no-route' ? '' : `ipv6 route 2001:db8:ffff::/48 2001:db8:0:12::2`}

PC1> ipconfig
${fault === 'ra-suppress' ? 'Link-local IPv6 Address . . : fe80::a1\nDefault Gateway . . :' : `IPv6 Address . . . : ${fault === 'wrong-prefix' ? pfx.replace(/:[0-9a-f]+$/, ':ab') : pfx}::a1/64
Default Gateway . . : ${fault === 'gw-global' ? `${pfx}::99` : 'fe80::1'}`}`;
      const right = {
        'no-unicast-routing': 'ipv6 unicast-routing is missing, so R1 does not route IPv6 or send RAs',
        'wrong-prefix': 'PC1\'s address is in a different /64 than R1 G0/0',
        'gw-global': `PC1's gateway ${pfx}::99 is not R1 (R1 is ${pfx}::1 / its link-local)`,
        'no-route': 'R1 has no route to 2001:db8:ffff::/48',
        'ra-suppress': 'RAs are suppressed on G0/0, so PC1 gets no prefix and no gateway',
      }[fault];
      return mcq(r, `PC1 cannot reach the server at 2001:db8:ffff::10 (R1's link-local on G0/0 is fe80::1).\n\n${block(out)}\nWhat is the cause?`, right, Object.values({ a: 'ipv6 unicast-routing is missing, so R1 does not route IPv6 or send RAs', b: 'PC1\'s address is in a different /64 than R1 G0/0', c: `PC1's gateway ${pfx}::99 is not R1 (R1 is ${pfx}::1 / its link-local)`, d: 'R1 has no route to 2001:db8:ffff::/48', e: 'RAs are suppressed on G0/0, so PC1 gets no prefix and no gateway' }), `${right}.`, ['ipv6']);
    },
  },
  'ts-errdisable': {
    title: 'Troubleshoot: err-disabled ports',
    level: 4,
    gen: (r) => {
      const port = `Gi0/${r.int(2, 24)}`;
      const c = r.pick([
        { log: `%PM-4-ERR_DISABLE: psecure-violation error detected on ${port}, putting ${port} in err-disable state`, right: 'Port security saw too many or unknown MACs (violation mode shutdown)', cause: 'psecure-violation' },
        { log: `%SPANTREE-2-BLOCK_BPDUGUARD: Received BPDU on port ${port} with BPDU Guard enabled. Disabling port.`, right: 'BPDU guard: a switch was plugged into a PortFast edge port', cause: 'bpduguard' },
        { log: `%PM-4-ERR_DISABLE: link-flap error detected on ${port}, putting ${port} in err-disable state`, right: 'The link went up and down too often (bad cable/NIC)', cause: 'link-flap' },
        { log: `%PM-4-ERR_DISABLE: dhcp-rate-limit error detected on ${port}, putting ${port} in err-disable state`, right: 'Too many DHCP packets: DHCP snooping rate limit exceeded (possible starvation attack)', cause: 'dhcp-rate-limit' },
        { log: `%PM-4-ERR_DISABLE: arp-inspection error detected on ${port}, putting ${port} in err-disable state`, right: 'DAI rate limit exceeded: too many ARP packets on an untrusted port', cause: 'arp-inspection' },
      ]);
      if (r.next() < 0.3) return { type: 'short', kind: 'text', shape: 'fix', concept: 'ts-errdisable', tags: ['l2-security'], prompt: `${block(c.log)}\nYou fixed the cause. Which global command makes the switch bring such ports back by itself after a timer?`, answer: [`errdisable recovery cause ${c.cause}`], explain: `errdisable recovery cause ${c.cause} (with errdisable recovery interval, default 300 s) re-enables the port automatically. By hand: shutdown, then no shutdown on the interface. If the cause is still there, the port goes err-disabled again.` };
      const q = mcq(r, `${block(c.log)}\nWhat caused this?`, c.right, ['Port security saw too many or unknown MACs (violation mode shutdown)', 'BPDU guard: a switch was plugged into a PortFast edge port', 'The link went up and down too often (bad cable/NIC)', 'Too many DHCP packets: DHCP snooping rate limit exceeded (possible starvation attack)', 'DAI rate limit exceeded: too many ARP packets on an untrusted port'], `${c.right}. Fix the cause first, then shut/no shut (or errdisable recovery).`, ['l2-security']);
      return { ...q, fixCmd: { prompt: `You removed the cause. Which global command makes the switch recover ports err-disabled for this reason by itself?`, answer: [`errdisable recovery cause ${c.cause}`] } } as typeof q;
    },
  },
  'fhrp-standby': {
    title: 'Read show standby brief',
    level: 3,
    gen: (r) => {
      const grp = r.int(1, 50);
      const vip = `10.${r.int(1, 99)}.${r.int(1, 99)}.254`;
      const myP = r.pick([90, 100, 110, 150]);
      const active = r.next() < 0.5;
      const peer = vip.replace(/\.254$/, active ? '.3' : '.2');
      const pre = r.next() < 0.5;
      const out = `Interface   Grp  Pri P State   Active          Standby         Virtual IP
Vl${grp * 10}       ${grp}    ${myP} ${pre ? 'P' : ' '} ${active ? 'Active ' : 'Standby'} ${active ? 'local          ' : peer.padEnd(15)} ${active ? peer.padEnd(15) : 'local          '} ${vip}`;
      const q = r.int(0, 2);
      if (q === 0) return { type: 'short', kind: 'ip', prompt: `\`show standby brief\` on R1:\n\n${block(out)}\n\nWhat default gateway should the PCs in this VLAN use?`, answer: [vip], explain: `The PCs use the virtual IP ${vip}. Whichever router is active answers for it, so a failover needs no change on the PCs. The routers' real addresses (${peer} and R1's) are never used as gateways.`, shape: 'explain', concept: 'fhrp-standby', tags: ['fhrp'] };
      if (q === 1) return mcq(r, `\`show standby brief\` on R1:\n\n${block(out)}\n\nWhich router forwards traffic sent to ${vip} right now?`, active ? 'R1 (this router)' : `The router at ${peer}`, ['R1 (this router)', `The router at ${peer}`, 'Both, they load-balance', 'Neither, the group is down'], 'The Active column names the active router ("local" = this one).', ['fhrp']);
      return { type: 'short', kind: 'text', prompt: `\`show standby brief\` on R1:\n\n${block(out)}\n\nIf a router with a lower priority is active, will R1 take the active role from it? (yes or no)`, answer: [pre ? 'yes' : 'no'], explain: pre ? 'Yes: the P column means preempt is configured, so R1 takes over whenever its priority is higher than the active router.' : 'No: there is no P in the output, so preempt is off. HSRP never takes over from a working active router without standby N preempt.', shape: 'explain', concept: 'fhrp-standby', tags: ['fhrp'] };
    },
  },
  'ts-wireless': {
    title: 'Troubleshoot: wireless clients',
    level: 4,
    gen: (r) => {
      const ssid = r.pick(['CORP', 'STAFF', 'GUEST', 'LAB-WIFI', 'OPS']);
      const vlan = r.pick([20, 30, 40, 110, 120]);
      const [c1, c2, c3] = r.pick([[1, 3, 6], [1, 6, 8], [6, 9, 11], [1, 4, 11], [2, 6, 11]]);
      const radius = `10.${r.int(1, 30)}.${r.int(1, 30)}.${r.int(5, 50)}`;
      const list = [
        [`Clients see SSID ${ssid} and type the right password, but older laptops cannot join. The WLAN is set to WPA3-Personal only.`, 'Older clients do not support WPA3: use WPA2/WPA3 transition mode or update them'],
        [`Users complain of slow Wi-Fi; three neighbouring 2.4 GHz APs are on channels ${c1}, ${c2} and ${c3}.`, 'Overlapping 2.4 GHz channels: use only 1, 6 and 11'],
        [`A new lightweight AP in VLAN ${vlan} powers up but never joins the WLC in another subnet. There is no DHCP option 43 and no DNS entry for the controller.`, 'The AP cannot discover the WLC: add DHCP option 43 or a CISCO-CAPWAP-CONTROLLER DNS record'],
        [`802.1X clients on ${ssid} fail; the WLC logs "RADIUS server ${radius} not responding".`, 'The WLC cannot reach the RADIUS server (IP, shared secret or UDP 1812 blocked)'],
        [`Clients join ${ssid} but get no IP; other SSIDs on the same AP work. ${ssid} maps to VLAN ${vlan}.`, `VLAN ${vlan} has no working DHCP or is missing on the trunk to the WLC`],
        [`An AP in FlexConnect mode at a branch loses its WAN link to the WLC and ${ssid === 'GUEST' ? 'STAFF' : ssid} users there lose access to the local printer.`, 'The WLAN is centrally switched: enable FlexConnect local switching for it'],
        [`${ssid} works next to the AP but drops 15 m away, behind a concrete wall, on 5 GHz.`, '5 GHz has shorter range and is attenuated more by walls: add an AP or allow 2.4 GHz'],
        [`Clients on the GUEST WLAN (web authentication) connect, but every 10-20 minutes they must log in again on a web page.`, 'Web-auth session timeout is short: raise the session/idle timeout on the guest WLAN'],
        [`A rogue AP named ${ssid} appears in the lobby and users connect to it.`, 'An evil-twin rogue AP: locate and contain it (WLC rogue detection) and use 802.1X so clients verify the network'],
      ] as [string, string][];
      const sc = r.pick(list);
      const all = ['Older clients do not support WPA3: use WPA2/WPA3 transition mode or update them', 'Overlapping 2.4 GHz channels: use only 1, 6 and 11', 'The AP cannot discover the WLC: add DHCP option 43 or a CISCO-CAPWAP-CONTROLLER DNS record', 'The WLC cannot reach the RADIUS server (IP, shared secret or UDP 1812 blocked)', `VLAN ${vlan} has no working DHCP or is missing on the trunk to the WLC`, 'The WLAN is centrally switched: enable FlexConnect local switching for it', '5 GHz has shorter range and is attenuated more by walls: add an AP or allow 2.4 GHz', 'Web-auth session timeout is short: raise the session/idle timeout on the guest WLAN', 'An evil-twin rogue AP: locate and contain it (WLC rogue detection) and use 802.1X so clients verify the network'];
      const fixes: { prompt: string; answer: string[] }[] = [
        { prompt: 'Which WLAN security setting lets both WPA2-only and WPA3 clients join? (one word: WPA2/WPA3 ... mode)', answer: ['transition', 'transition mode', 'wpa2/wpa3 transition'] },
        { prompt: 'Which three channels should the three APs use? (comma-separated)', answer: ['1,6,11', '1, 6, 11'] },
        { prompt: 'Which DHCP option number hands the WLC address to the AP?', answer: ['43'] },
        { prompt: 'Which UDP port must be open from the WLC to the RADIUS server for authentication?', answer: ['1812'] },
        { prompt: `Which command on the trunk toward the WLC adds VLAN ${vlan} without removing the others?`, answer: [`switchport trunk allowed vlan add ${vlan}`] },
        { prompt: 'Which FlexConnect feature must be turned on for the WLAN? (two words)', answer: ['local switching'] },
        { prompt: 'Which band reaches farther through walls? (in GHz)', answer: ['2.4', '2.4 ghz'] },
        { prompt: 'Which WLAN timer do you raise? (two words)', answer: ['session timeout', 'session-timeout', 'idle timeout'] },
        { prompt: 'Which IEEE standard lets clients authenticate the network with a RADIUS server instead of a shared password?', answer: ['802.1x', '802.1x/eap'] },
      ];
      const q = mcq(r, sc[0], sc[1], all, `${sc[1]}.`, ['wireless']);
      return { ...q, fixCmd: fixes[list.indexOf(sc)] } as typeof q;
    },
  },
  'ts-etherchannel': {
    title: 'Troubleshoot: EtherChannel',
    level: 4,
    gen: (r) => {
      const [p1, p2] = [r.int(1, 12), r.int(13, 24)].map((n) => `Gi0/${n}`);
      const po = r.int(1, 8);
      const v = r.shuffle([10, 20, 30, 40, 50]).slice(0, 3).sort((a, b) => a - b);
      const nat = r.pick([1, 99, 999]);
      const c = r.pick([
        { a: `switchport mode trunk\nswitchport trunk allowed vlan ${v.slice(0, 2).join(',')}`, b: `switchport mode trunk\nswitchport trunk allowed vlan ${v.join(',')}`, right: 'The allowed VLAN lists differ between the member ports' },
        { a: 'speed 1000\nswitchport mode trunk', b: 'speed 100\nswitchport mode trunk', right: 'The member ports have different speeds' },
        { a: `switchport mode trunk\nswitchport trunk native vlan ${nat}`, b: `switchport mode access\nswitchport access vlan ${v[0]}`, right: 'One member is an access port and the other a trunk' },
        { a: `switchport mode trunk\nswitchport trunk native vlan ${nat}`, b: `switchport mode trunk\nswitchport trunk native vlan ${nat === 1 ? 99 : 1}`, right: 'The native VLAN differs between the member ports' },
        { a: `switchport mode access\nswitchport access vlan ${v[0]}`, b: `switchport mode access\nswitchport access vlan ${v[1]}`, right: 'The member ports are in different access VLANs' },
        { a: 'duplex full\nswitchport mode trunk', b: 'duplex half\nswitchport mode trunk', right: 'The member ports have different duplex settings' },
      ]);
      const all = ['The allowed VLAN lists differ between the member ports', 'The member ports have different speeds', 'One member is an access port and the other a trunk', 'The native VLAN differs between the member ports', 'The member ports are in different access VLANs', 'The member ports have different duplex settings', 'EtherChannel supports only one active link'];
      const fixes: Record<string, string> = {
        'The allowed VLAN lists differ between the member ports': `switchport trunk allowed vlan ${v.slice(0, 2).join(',')}`,
        'The member ports have different speeds': 'speed 1000',
        'One member is an access port and the other a trunk': 'switchport mode trunk',
        'The native VLAN differs between the member ports': `switchport trunk native vlan ${nat}`,
        'The member ports are in different access VLANs': `switchport access vlan ${v[0]}`,
        'The member ports have different duplex settings': 'duplex full',
      };
      const q = mcq(r, `SW1 Po${po} has ${p1} and ${p2} (channel-group ${po} mode active on both). \`show etherchannel summary\` shows ${p1}(P) and ${p2}(s).\n\n${block(`interface ${p1}\n ${c.a.split('\n').join('\n ')}\ninterface ${p2}\n ${c.b.split('\n').join('\n ')}`)}\nWhy is ${p2} suspended?`, c.right, all, `${c.right}. Members must match speed, duplex, mode (access/trunk), access VLAN or allowed/native VLANs.`, ['etherchannel']);
      return { ...q, fixCmd: { prompt: `${p1} is bundled correctly. Which interface command on ${p2} makes it match ${p1}?`, answer: [fixes[c.right]] } } as typeof q;
    },
  },
  'ts-fhrp': {
    title: 'Troubleshoot: HSRP/VRRP',
    level: 4,
    gen: (r) => {
      const g = r.int(1, 99);
      const hp = r.pick([110, 120, 150, 200]);
      const v = r.pick([10, 20, 30, 100]);
      const sc = r.pick([
        [`Both R1 and R2 show themselves as Active for HSRP group ${g} on VLAN ${v}.`, 'They cannot hear each other\'s hellos (VLAN/link between them broken, or ACL blocking 224.0.0.2 / 224.0.0.102)'],
        [`R1 has priority ${hp} but R2 (priority 100) stays Active after R1 reboots.`, 'Preempt is not configured on R1'],
        [`R1 uses \`standby ${g} ip ...\`, R2 uses \`standby ${g + 1} ip ...\`; both are Active.`, 'The group numbers do not match'],
        [`R1 runs HSRP version 2 for group ${g}, R2 version 1; both claim Active.`, 'The HSRP versions differ, so they do not see each other'],
        [`R1 (priority ${hp}) is Active but its uplink to the core went down; it stays Active and VLAN ${v} traffic is black-holed.`, 'Interface tracking (track + decrement) is missing, so R1 does not lower its priority'],
        [`R1's virtual IP for group ${g} is 10.${v}.0.254 and R2's is 10.${v}.0.253.`, 'The virtual IPs differ: both routers must use the same virtual IP'],
        [`PCs in VLAN ${v} use 10.${v}.0.1 (R1's real IP) as gateway; when R1 fails they lose access although R2 takes over HSRP.`, 'Hosts must use the virtual IP as their default gateway, not a router\'s real IP'],
      ] as [string, string][]);
      const all = ['They cannot hear each other\'s hellos (VLAN/link between them broken, or ACL blocking 224.0.0.2 / 224.0.0.102)', 'Preempt is not configured on R1', 'The group numbers do not match', 'The HSRP versions differ, so they do not see each other', 'Interface tracking (track + decrement) is missing, so R1 does not lower its priority', 'The virtual IPs differ: both routers must use the same virtual IP', 'Hosts must use the virtual IP as their default gateway, not a router\'s real IP'];
      const fixes: Record<string, { prompt: string; answer: string[] }> = {
        'Preempt is not configured on R1': { prompt: `Which interface command on R1 fixes it?`, answer: [`standby ${g} preempt`] },
        'The group numbers do not match': { prompt: `Which command on R2 puts it in R1's group (virtual IP 10.${v}.0.254)?`, answer: [`standby ${g} ip 10.${v}.0.254`] },
        'The HSRP versions differ, so they do not see each other': { prompt: 'Which interface command on R2 fixes it?', answer: ['standby version 2'] },
        'Interface tracking (track + decrement) is missing, so R1 does not lower its priority': { prompt: `Track object 1 follows the uplink. Which command on R1's VLAN ${v} interface lowers its priority by 30 when the uplink fails?`, answer: [`standby ${g} track 1 decrement 30`] },
        'The virtual IPs differ: both routers must use the same virtual IP': { prompt: `Which command on R2 fixes it?`, answer: [`standby ${g} ip 10.${v}.0.254`] },
        'Hosts must use the virtual IP as their default gateway, not a router\'s real IP': { prompt: `The virtual IP is 10.${v}.0.254. Which DHCP pool command gives the PCs the right gateway?`, answer: [`default-router 10.${v}.0.254`] },
      };
      const q = mcq(r, sc[0], sc[1], all, `${sc[1]}.`, ['fhrp']);
      return fixes[sc[1]] ? ({ ...q, fixCmd: fixes[sc[1]] } as typeof q) : q;
    },
  },
  'ts-ops': {
    title: 'Troubleshoot: SNMP, syslog, SCP',
    level: 4,
    gen: (r) => {
      const lvl = r.int(2, 4);
      const nms = `10.${r.int(1, 50)}.${r.int(1, 50)}.${r.int(10, 99)}`;
      const otherNet = nms.replace(/\.\d+\.\d+$/, `.${r.int(51, 99)}.0`);
      const comm = r.pick(['netops', 'monitor', 'noc-ro', 'labRO']);
      const wrongCase = comm.charAt(0).toUpperCase() + comm.slice(1);
      const acl = r.int(10, 99);
      const list = [
        [`The syslog server ${nms} receives nothing when interfaces go up/down (severity 5). R1 has \`logging host ${nms}\` and \`logging trap ${lvl}\`.`, `logging trap ${lvl} only sends severity 0-${lvl}; link up/down is 5 (notifications)`],
        [`The NMS ${nms} polls R1 with community "${comm}" and times out. R1 has \`snmp-server community ${wrongCase} RO ${acl}\`, and ACL ${acl} permits the NMS.`, 'The community string does not match (it is case-sensitive)'],
        [`The NMS ${nms} times out polling R1. R1: \`snmp-server community ${comm} RO ${acl}\`, \`access-list ${acl} permit ${otherNet} 0.0.0.255\`.`, `ACL ${acl} does not permit the NMS address`],
        ['`copy scp:` to R1 fails with "Permission denied". The admin can SSH in fine.', 'SCP server is not enabled or AAA authorization is missing (ip scp server enable + aaa authorization exec)'],
        ['Syslog messages arrive, but timestamps are wrong and differ between routers.', 'No NTP: the clocks are not synchronised (and service timestamps should use datetime)'],
        [`The NMS tries \`snmpset\` with community "${comm}" to change an interface description and gets an error; reads work. R1: \`snmp-server community ${comm} RO\`.`, 'The community is read-only (RO); writes need an RW community or SNMPv3 with write access'],
        [`Traps never reach ${nms}. R1 has \`snmp-server host ${nms} version 2c ${comm}\` but no \`snmp-server enable traps\`.`, 'Traps are not enabled (snmp-server enable traps)'],
        [`A firewall between R1 and the syslog server ${nms} only allows TCP 514.`, 'Syslog uses UDP 514 by default, so it is blocked'],
      ] as [string, string][];
      const sc = r.pick(list);
      const all = [`logging trap ${lvl} only sends severity 0-${lvl}; link up/down is 5 (notifications)`, 'The community string does not match (it is case-sensitive)', `ACL ${acl} does not permit the NMS address`, 'SCP server is not enabled or AAA authorization is missing (ip scp server enable + aaa authorization exec)', 'No NTP: the clocks are not synchronised (and service timestamps should use datetime)', 'The community is read-only (RO); writes need an RW community or SNMPv3 with write access', 'Traps are not enabled (snmp-server enable traps)', 'Syslog uses UDP 514 by default, so it is blocked'];
      const fixes: { prompt: string; answer: string[] }[] = [
        { prompt: 'Which global command makes link up/down messages reach the server?', answer: ['logging trap 5', 'logging trap notifications'] },
        { prompt: `Which global command fixes it (keep ACL ${acl})?`, answer: [`snmp-server community ${comm} ro ${acl}`] },
        { prompt: `Which line added to ACL ${acl} lets the NMS poll?`, answer: [`access-list ${acl} permit ${nms}`, `access-list ${acl} permit host ${nms}`] },
        { prompt: 'AAA authorization is in place. Which global command is still needed?', answer: ['ip scp server enable'] },
        { prompt: 'The company time server is 10.0.0.123. Which global command fixes the clocks?', answer: ['ntp server 10.0.0.123'] },
        { prompt: 'Which global command adds a read-write community named nmswrite?', answer: ['snmp-server community nmswrite rw'] },
        { prompt: 'Which global command fixes it?', answer: ['snmp-server enable traps'] },
        { prompt: 'Which transport and port must the firewall allow for syslog? (for example tcp 22)', answer: ['udp 514', 'udp/514', '514 udp'] },
      ];
      const q = mcq(r, sc[0], sc[1], all, `${sc[1]}.`, ['ops']);
      return { ...q, fixCmd: fixes[list.indexOf(sc)] } as typeof q;
    },
  },
  'ts-device-access': {
    title: 'Troubleshoot: SSH and device access',
    level: 4,
    gen: (r) => {
      const acl = r.int(1, 99);
      const adm = `10.${r.int(1, 99)}.${r.int(1, 99)}.0`;
      const host = r.pick(['R1', 'SW1', 'CORE1', 'EDGE1']);
      const list = [
        [`SSH to ${host} is refused. \`show ip ssh\` says "SSH Disabled - version 1.99". It has a hostname and \`ip domain-name lab.local\`.`, 'No RSA key: run crypto key generate rsa modulus 2048 (or larger)'],
        [`SSH to ${host} connects, then closes. VTY lines have \`login local\`, but there is no \`username\` in the config.`, 'No local user exists, so login local cannot authenticate anyone'],
        [`Telnet to ${host} works but SSH is refused. VTY lines: \`transport input telnet\`.`, 'The VTY lines only allow Telnet: use transport input ssh'],
        [`Admins cannot log in to ${host} since the TACACS+ server went down. \`aaa authentication login default group tacacs+\`.`, 'No local fallback: add local to the method list (group tacacs+ local)'],
        [`SSH to ${host} times out from the admin subnet ${adm}/24. VTY lines have \`access-class ${acl} in\` and ACL ${acl} permits only the server VLAN.`, `ACL ${acl} on the VTY lines does not permit the admin subnet`],
        [`\`crypto key generate rsa\` on ${host} fails with "Please define a domain-name first".`, 'Configure ip domain-name (and a hostname other than the default) before generating keys'],
        [`A new admin logs in to ${host} but lands in user EXEC (>) and \`enable\` asks for a password nobody knows.`, 'Give the user privilege 15 (username ... privilege 15) or set an enable secret'],
        [`\`show running-config\` on ${host} shows \`enable password Cisco123\` in clear text.`, 'Use enable secret (hashed) instead, and service password-encryption for other passwords'],
      ] as [string, string][];
      const sc = r.pick(list);
      const all = ['No RSA key: run crypto key generate rsa modulus 2048 (or larger)', 'No local user exists, so login local cannot authenticate anyone', 'The VTY lines only allow Telnet: use transport input ssh', 'No local fallback: add local to the method list (group tacacs+ local)', `ACL ${acl} on the VTY lines does not permit the admin subnet`, 'Configure ip domain-name (and a hostname other than the default) before generating keys', 'Give the user privilege 15 (username ... privilege 15) or set an enable secret', 'Use enable secret (hashed) instead, and service password-encryption for other passwords'];
      const fixes: { prompt: string; answer: string[] }[] = [
        { prompt: 'Which global command fixes it (2048-bit key)?', answer: ['crypto key generate rsa modulus 2048', 'crypto key generate rsa general-keys modulus 2048'] },
        { prompt: 'Write the command that adds user admin with the hashed password Adm1n.', answer: ['username admin secret adm1n'] },
        { prompt: 'Which line command fixes it?', answer: ['transport input ssh'] },
        { prompt: 'Write the corrected method list line.', answer: ['aaa authentication login default group tacacs+ local'] },
        { prompt: `Write the ACL ${acl} line that lets the admin subnet in.`, answer: [`access-list ${acl} permit ${adm} 0.0.0.255`] },
        { prompt: 'Which global command fixes it (domain lab.local)?', answer: ['ip domain-name lab.local', 'ip domain name lab.local'] },
        { prompt: 'Write the command that gives user admin full rights at login, with the hashed password Adm1n.', answer: ['username admin privilege 15 secret adm1n'] },
        { prompt: 'Which global command replaces it with a hashed password (keep Cisco123)?', answer: ['enable secret cisco123'] },
      ];
      const q = mcq(r, sc[0], sc[1], all, `${sc[1]}.`, ['device-access']);
      return { ...q, fixCmd: fixes[list.indexOf(sc)] } as typeof q;
    },
  },
  'ts-api': {
    title: 'Troubleshoot: REST API calls',
    level: 4,
    gen: (r) => {
      const id = Array.from({ length: 8 }, () => r.int(0, 15).toString(16)).join('');
      const path = r.pick(['network-device', 'site', 'interface', 'client-health']);
      const host = r.pick(['catc.lab', 'controller.corp', '10.10.20.85']);
      const list = [
        [`GET https://${host}/dna/intent/api/v1/${path} returns 401.`, 'The auth token is missing or expired: get a new token and send it in the header'],
        [`POST https://${host}/dna/intent/api/v1/${path} returns 400 with "Invalid JSON".`, 'The request body is not valid JSON (quotes, commas, brackets)'],
        [`GET https://${host}/dna/intent/api/v1/${path}/${id} returns 404.`, 'The ID or URL path does not exist'],
        [`A script with a valid token gets 403 on DELETE https://${host}/dna/intent/api/v1/${path}/${id}.`, 'The account is authenticated but not authorised for that action'],
        [`The script sends \`{"hostname": "SW1"}\` with GET to /${path} and nothing is created.`, 'GET only reads: creating needs POST'],
        [`POST to /${path} returns 415 Unsupported Media Type.`, 'The Content-Type header is missing or wrong: send application/json'],
        [`Calls to https://${host} return 500 for every request, from every client.`, 'A server-side error: the controller itself has a problem, not the request'],
        [`The script gets 429 Too Many Requests after a loop of calls to /${path}.`, 'Rate limit hit: slow down / add back-off and retry later'],
      ] as [string, string][];
      const sc = r.pick(list);
      const all = ['The auth token is missing or expired: get a new token and send it in the header', 'The request body is not valid JSON (quotes, commas, brackets)', 'The ID or URL path does not exist', 'The account is authenticated but not authorised for that action', 'GET only reads: creating needs POST', 'The Content-Type header is missing or wrong: send application/json', 'A server-side error: the controller itself has a problem, not the request', 'Rate limit hit: slow down / add back-off and retry later'];
      const fixes: { prompt: string; answer: string[] }[] = [
        { prompt: 'Which HTTP header carries the token on Catalyst Center API calls? (header name)', answer: ['x-auth-token'] },
        { prompt: 'Which quotes must JSON use around keys and strings? (single or double)', answer: ['double', 'double quotes'] },
        { prompt: 'Which status code would a GET on an existing resource return?', answer: ['200'] },
        { prompt: 'Which status code would the same call get with no token at all?', answer: ['401'] },
        { prompt: 'Which HTTP method creates a resource?', answer: ['post'] },
        { prompt: 'Which Content-Type value should the request send?', answer: ['application/json'] },
        { prompt: 'Which status-code class means a server-side error? (for example 4xx)', answer: ['5xx'] },
        { prompt: 'Which response header tells the client how long to wait before retrying? (header name)', answer: ['retry-after'] },
      ];
      const q = mcq(r, sc[0], sc[1], all, `${sc[1]}.`, ['rest']);
      return { ...q, fixCmd: fixes[list.indexOf(sc)] } as typeof q;
    },
  },
};

