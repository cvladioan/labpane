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
      if (fault === 'mask') mask = maskOf(p === 24 ? 16 : p - r.int(2, 4));
      if (fault === 'ip') ip = intToIp(base + size + r.int(2, 20));
      if (fault === 'dns') shownDns = '0.0.0.0';
      const rows = `IPv4 Address. . . . : ${ip}\nSubnet Mask . . . . : ${mask}\nDefault Gateway . . : ${dg}\nDNS Servers . . . . : ${shownDns}`;
      const right = {
        gateway: 'The default gateway is not in the PC\'s subnet',
        mask: 'The subnet mask is wrong, so the PC thinks remote hosts are local',
        ip: 'The PC\'s IP address is in the wrong subnet for this VLAN',
        dns: 'No DNS server, so names fail but IP addresses work',
        none: 'The PC settings are fine: look further on (switch, router, server)',
      }[fault];
      return mcq(
        r,
        `PC on VLAN 10. The router's VLAN 10 interface is **${gw}/${p}**. \`ipconfig\` on the PC:\n\n${block(rows)}\n\nThe user cannot open a website by name. What is the most likely problem?`,
        right,
        ['The default gateway is not in the PC\'s subnet', 'The subnet mask is wrong, so the PC thinks remote hosts are local', 'The PC\'s IP address is in the wrong subnet for this VLAN', 'No DNS server, so names fail but IP addresses work', 'The PC settings are fine: look further on (switch, router, server)'],
        `Subnet ${net}/${p} (mask ${maskOf(p)}), gateway ${gw}. ${right}.`,
        ['addressing'],
      );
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
      const trunk = `Port   Mode  Encapsulation  Status        Native vlan
Gi0/1  on    802.1q         ${fault === 'trunk-down' ? 'not-trunking' : 'trunking    '}  ${fault === 'native' ? '1' : '99'}

Port   Vlans allowed on trunk
Gi0/1  ${allowed}`;
      const right = {
        'access-vlan': `${port} is in VLAN ${other} instead of VLAN ${v}`,
        'not-allowed': `VLAN ${v} is not allowed on the trunk Gi0/1`,
        native: 'Native VLAN mismatch on the trunk (this side 1, the other side 99)',
        'vlan-missing': `VLAN ${v} does not exist on SW1, so its ports are inactive`,
        'trunk-down': 'Gi0/1 is not trunking (the other side is an access port or negotiation failed)',
      }[fault];
      return mcq(
        r,
        `PC1 on SW1 ${port} should be in VLAN ${v} and reach its gateway across trunk Gi0/1 (the other switch uses native VLAN 99). It cannot.\n\n\`show vlan brief\`\n${block(vlanBrief)}\n\`show interfaces trunk\`\n${block(trunk)}\nWhat is the fault?`,
        right,
        [`${port} is in VLAN ${other} instead of VLAN ${v}`, `VLAN ${v} is not allowed on the trunk Gi0/1`, 'Native VLAN mismatch on the trunk (this side 1, the other side 99)', `VLAN ${v} does not exist on SW1, so its ports are inactive`, 'Gi0/1 is not trunking (the other side is an access port or negotiation failed)'],
        `${right}. Check access VLAN membership (show vlan brief), then the trunk: trunking status, allowed list, native VLAN on both ends.`,
        ['vlans', 'trunks'],
      );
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
      if (q === 1 && !isRoot) return mcq(r, `\`show spanning-tree vlan ${vlan}\` on SW3:\n\n${block(out)}\n\nWhich port is blocking to prevent a loop?`, alt, [rp, 'Gi0/5', 'None, RSTP never blocks'], `${alt} is the alternate port (backup path to the root): Altn BLK.`, ['stp']);
      const need = isRoot ? 'Nothing: SW3 already is root' : `spanning-tree vlan ${vlan} priority ${rootPrio >= 4096 ? Math.max(0, rootPrio - 4096) : 0}`;
      return mcq(r, `\`show spanning-tree vlan ${vlan}\` on SW3:\n\n${block(out)}\n\nYou want SW3 to be root for VLAN ${vlan}. Which command does it?`, isRoot ? need : need, [isRoot ? `spanning-tree vlan ${vlan} priority 0` : need, `spanning-tree vlan ${vlan} priority ${prioLocal + 1}`, `spanning-tree vlan ${vlan} cost 1`, `spanning-tree portfast`], isRoot ? 'Its bridge ID already wins.' : `Root priority is ${rootPrio} (+${vlan} sys-id). A lower multiple of 4096 wins (or use spanning-tree vlan ${vlan} root primary).`, ['stp']);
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
${fault === 'no-route' ? '' : `S   192.168.30.0/24 [1/0] via ${fault === 'wrong-nh' ? '10.0.12.6' : '10.0.12.2'}`}`;
      const out2 = `R2# show ip route
C   10.0.12.0/30 is directly connected, G0/1
C   192.168.30.0/24 is directly connected, G0/0
${fault === 'no-return' ? '' : 'S   192.168.10.0/24 [1/0] via 10.0.12.1'}`;
      const ifs = `R2# show ip interface brief
Interface  IP-Address    Status                Protocol
G0/0       192.168.30.1  ${fault === 'interface-down' ? 'administratively down' : 'up                   '} ${fault === 'interface-down' ? 'down' : 'up'}
G0/1       10.0.12.2     up                    up`;
      const right = {
        'no-return': 'R2 has no route back to 192.168.10.0/24',
        'no-route': 'R1 has no route to 192.168.30.0/24',
        'wrong-nh': 'R1\'s static route points to a next hop that does not exist (10.0.12.6)',
        'interface-down': 'R2 G0/0 (the server LAN) is shut down',
        'pc-gw': 'The routers are fine: check PC1\'s default gateway',
      }[fault];
      return mcq(
        r,
        `PC1 (192.168.10.10) cannot ping SRV (192.168.30.50). R1 G0/1 10.0.12.1/30 connects to R2 G0/1 10.0.12.2/30.\n\n${block(out1)}\n${block(out2)}\n${block(ifs)}\nWhat is the cause?`,
        right,
        ['R2 has no route back to 192.168.10.0/24', 'R1 has no route to 192.168.30.0/24', 'R1\'s static route points to a next hop that does not exist (10.0.12.6)', 'R2 G0/0 (the server LAN) is shut down', 'The routers are fine: check PC1\'s default gateway'],
        `${right}. Walk the packet both ways: every router on the path needs a route to the destination AND the reply needs a route back.`,
        ['routing'],
      );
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
      return mcq(
        r,
        `R1 and R2 should be OSPF neighbours on G0/1.\n\n${block(show('R1', a))}\n${block(show('R2', b))}\n${block(state)}\nWhy is there no FULL adjacency?`,
        right,
        Object.values({ hello: 'Hello/dead timers do not match', area: 'The interfaces are in different areas', subnet: 'The two interfaces are in different subnets', passive: 'R2\'s interface is passive, so it sends no hellos', mtu: 'MTU mismatch: the neighbours get stuck in EXSTART/EXCHANGE', rid: 'Both routers have the same router ID', auth: 'Authentication is on only on R2' }),
        `${right}. Neighbours must agree on: area, subnet/mask, hello/dead timers, authentication, MTU (else EXSTART), and have unique router IDs; passive interfaces send no hellos.`,
        ['ospf'],
      );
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
      return mcq(r, prompt, right, ['There is no ip helper-address on G0/0.20, so DISCOVER broadcasts never leave the VLAN', 'ip helper-address is on G0/1; it must be on G0/0.20, the interface facing the clients', 'Every address in the pool is excluded', 'SW1\'s uplink to R1 is untrusted, so DHCP snooping drops the OFFERs', 'The pool network (192.168.21.0) does not match the interface subnet', 'The default-router is wrong'], `${right}. 169.254.x.x (APIPA) means no OFFER reached the client.`, ['dhcp']);
    },
  },
  'ts-nat': {
    title: 'Troubleshoot: NAT/PAT',
    level: 4,
    gen: (r) => {
      const fault = r.pick(['no-inside', 'acl', 'swapped', 'no-overload'] as const);
      const net = `192.168.${r.int(1, 50)}`;
      const cfg = `interface G0/0
 ip address ${net}.1 255.255.255.0
 ${fault === 'no-inside' ? '' : fault === 'swapped' ? 'ip nat outside' : 'ip nat inside'}
interface G0/1
 ip address 203.0.113.2 255.255.255.252
 ${fault === 'swapped' ? 'ip nat inside' : 'ip nat outside'}
access-list 1 permit ${fault === 'acl' ? `${net.replace(/\.\d+$/, '.' + (Number(net.split('.')[2]) + 1))}.0` : `${net}.0`} 0.0.0.255
ip nat inside source list 1 interface G0/1${fault === 'no-overload' ? '' : ' overload'}`;
      const right = {
        'no-inside': 'G0/0 is missing ip nat inside',
        acl: 'ACL 1 does not match the inside hosts\' subnet',
        swapped: 'inside and outside are swapped on the interfaces',
        'no-overload': 'overload is missing, so only one host at a time can use the single address',
      }[fault];
      return mcq(r, `Hosts in ${net}.0/24 ${fault === 'no-overload' ? 'reach the Internet one at a time; others fail while one is active' : 'cannot reach the Internet; `show ip nat translations` is empty'}.\n\n${block(cfg)}\nWhat is the fault?`, right, ['G0/0 is missing ip nat inside', 'ACL 1 does not match the inside hosts\' subnet', 'inside and outside are swapped on the interfaces', 'overload is missing, so only one host at a time can use the single address', 'There is no default route'], `${right}.`, ['nat']);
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
      return mcq(r, `Goal: ${goal}\n\n${block(`ip access-list extended WEB\n ${lines.join('\n ')}`)}\nApplied ${where}. Why does it not meet the goal?`, right, [`The deny for the whole subnet comes first, so ${host} never reaches its permit`, 'The implicit deny at the end blocks everyone else', 'It is applied outbound on the LAN interface, so the hosts\' outgoing traffic is not filtered', `The first line uses ${host} with wildcard 0.0.0.255, which matches the whole subnet`, 'Extended ACLs must be placed close to the destination'], `${right}. ACLs are read top-down, first match wins, with an implicit deny any at the end; direction is from the router's point of view.`, ['acl']);
    },
  },
  'ts-ipv6': {
    title: 'Troubleshoot: IPv6 connectivity',
    level: 4,
    gen: (r) => {
      const pfx = `2001:db8:${r.int(1, 99).toString(16)}:${r.int(1, 99).toString(16)}`;
      const fault = r.pick(['no-unicast-routing', 'wrong-prefix', 'gw-global', 'no-route'] as const);
      const out = `R1# show running-config | include ipv6
${fault === 'no-unicast-routing' ? '' : 'ipv6 unicast-routing\n'}interface G0/0
 ipv6 address ${pfx}::1/64
${fault === 'no-route' ? '' : `ipv6 route 2001:db8:ffff::/48 2001:db8:0:12::2`}

PC1> ipconfig
IPv6 Address . . . : ${fault === 'wrong-prefix' ? pfx.replace(/:[0-9a-f]+$/, ':ab') : pfx}::a1/64
Default Gateway . . : ${fault === 'gw-global' ? `${pfx}::99` : 'fe80::1'}`;
      const right = {
        'no-unicast-routing': 'ipv6 unicast-routing is missing, so R1 does not route IPv6 or send RAs',
        'wrong-prefix': 'PC1\'s address is in a different /64 than R1 G0/0',
        'gw-global': `PC1's gateway ${pfx}::99 is not R1 (R1 is ${pfx}::1 / its link-local)`,
        'no-route': 'R1 has no route to 2001:db8:ffff::/48',
      }[fault];
      return mcq(r, `PC1 cannot reach the server at 2001:db8:ffff::10 (R1's link-local on G0/0 is fe80::1).\n\n${block(out)}\nWhat is the cause?`, right, Object.values({ a: 'ipv6 unicast-routing is missing, so R1 does not route IPv6 or send RAs', b: 'PC1\'s address is in a different /64 than R1 G0/0', c: `PC1's gateway ${pfx}::99 is not R1 (R1 is ${pfx}::1 / its link-local)`, d: 'R1 has no route to 2001:db8:ffff::/48' }), `${right}.`, ['ipv6']);
    },
  },
  'ts-errdisable': {
    title: 'Troubleshoot: err-disabled ports',
    level: 4,
    gen: (r) => {
      const port = `Gi0/${r.int(2, 24)}`;
      const c = r.pick([
        { log: `%PM-4-ERR_DISABLE: psecure-violation error detected on ${port}, putting ${port} in err-disable state`, right: 'Port security saw too many or unknown MACs (violation mode shutdown)' },
        { log: `%SPANTREE-2-BLOCK_BPDUGUARD: Received BPDU on port ${port} with BPDU Guard enabled. Disabling port.`, right: 'BPDU guard: a switch was plugged into a PortFast edge port' },
        { log: `%PM-4-ERR_DISABLE: link-flap error detected on ${port}, putting ${port} in err-disable state`, right: 'The link went up and down too often (bad cable/NIC)' },
        { log: `%PM-4-ERR_DISABLE: dhcp-rate-limit error detected on ${port}, putting ${port} in err-disable state`, right: 'Too many DHCP packets: DHCP snooping rate limit exceeded (possible starvation attack)' },
        { log: `%PM-4-ERR_DISABLE: arp-inspection error detected on ${port}, putting ${port} in err-disable state`, right: 'DAI rate limit exceeded: too many ARP packets on an untrusted port' },
      ]);
      if (r.next() < 0.3) return mcq(r, `${block(c.log)}\nYou fixed the cause. How do you bring ${port} back by hand?`, '`shutdown` then `no shutdown` on the interface', ['`no errdisable` on the interface', '`clear port-security`', 'Reload the switch, there is no other way'], 'Or configure automatic recovery: errdisable recovery cause <cause> + errdisable recovery interval.', ['l2-security']);
      return mcq(r, `${block(c.log)}\nWhat caused this?`, c.right, ['Port security saw too many or unknown MACs (violation mode shutdown)', 'BPDU guard: a switch was plugged into a PortFast edge port', 'The link went up and down too often (bad cable/NIC)', 'Too many DHCP packets: DHCP snooping rate limit exceeded (possible starvation attack)', 'DAI rate limit exceeded: too many ARP packets on an untrusted port'], `${c.right}. Fix the cause first, then shut/no shut (or errdisable recovery).`, ['l2-security']);
    },
  },
  'ts-wireless': {
    title: 'Troubleshoot: wireless clients',
    level: 4,
    gen: (r) => {
      const c = r.pick([
        ['Clients see the SSID and the password is right, but the WLAN uses WPA3-only and the old laptops cannot join.', 'Older clients do not support WPA3: use WPA2/WPA3 transition mode or update them'],
        ['Users on the 2nd floor get slow Wi-Fi; three neighbouring APs are on channels 1, 3 and 6.', 'Overlapping 2.4 GHz channels (1 and 3): use 1, 6 and 11 only'],
        ['A new lightweight AP powers up but never shows on the WLC. It is in a different subnet from the WLC and there is no DHCP option 43 or DNS entry.', 'The AP cannot discover the WLC: add DHCP option 43 or a CISCO-CAPWAP-CONTROLLER DNS record'],
        ['802.1X clients fail; the WLC logs "RADIUS server not responding".', 'The WLC cannot reach the RADIUS server (IP, shared secret or UDP 1812 blocked)'],
        ['Clients connect to the SSID but get no IP; other SSIDs on the same AP work.', 'The WLAN maps to a VLAN/interface with no DHCP (wrong interface or VLAN not on the trunk to the AP/WLC)'],
      ]);
      return mcq(r, c[0], c[1], ['Older clients do not support WPA3: use WPA2/WPA3 transition mode or update them', 'Overlapping 2.4 GHz channels (1 and 3): use 1, 6 and 11 only', 'The AP cannot discover the WLC: add DHCP option 43 or a CISCO-CAPWAP-CONTROLLER DNS record', 'The WLC cannot reach the RADIUS server (IP, shared secret or UDP 1812 blocked)', 'The WLAN maps to a VLAN/interface with no DHCP (wrong interface or VLAN not on the trunk to the AP/WLC)'], `${c[1]}.`, ['wireless']);
    },
  },
  'ts-etherchannel': {
    title: 'Troubleshoot: EtherChannel',
    level: 4,
    gen: (r) => {
      const c = r.pick([
        { a: 'speed 1000, duplex full, switchport mode trunk, allowed vlan 10,20', b: 'speed 1000, duplex full, switchport mode trunk, allowed vlan 10,20,30', right: 'The allowed VLAN lists differ between the member ports' },
        { a: 'speed 1000, duplex full, switchport mode trunk', b: 'speed 100, duplex full, switchport mode trunk', right: 'The member ports have different speeds' },
        { a: 'switchport mode trunk, native vlan 99', b: 'switchport mode access, access vlan 10', right: 'One member is an access port and the other a trunk' },
        { a: 'channel-group 1 mode active', b: 'channel-group 1 mode desirable', right: 'The two members use different protocols (LACP vs PAgP)' },
      ]);
      return mcq(r, `SW1 Po1 has Gi0/1 and Gi0/2. \`show etherchannel summary\` shows Gi0/1(P) and Gi0/2(s).\n\nGi0/1: \`${c.a}\`\nGi0/2: \`${c.b}\`\n\nWhy is Gi0/2 suspended?`, c.right, ['The allowed VLAN lists differ between the member ports', 'The member ports have different speeds', 'One member is an access port and the other a trunk', 'The two members use different protocols (LACP vs PAgP)', 'EtherChannel supports only one active link'], `${c.right}. Members must match speed, duplex, mode (access/trunk), VLANs (access VLAN or allowed/native) and protocol.`, ['etherchannel']);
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
      const out = `Interface   Grp  Pri P State   Active          Standby         Virtual IP
Vl${grp * 10}       ${grp}    ${myP} ${r.next() < 0.5 ? 'P' : ' '} ${active ? 'Active ' : 'Standby'} ${active ? 'local          ' : peer.padEnd(15)} ${active ? peer.padEnd(15) : 'local          '} ${vip}`;
      const q = r.int(0, 2);
      if (q === 0) return mcq(r, `\`show standby brief\` on R1:\n\n${block(out)}\n\nWhat default gateway should the PCs in this VLAN use?`, vip, [vip.replace(/\.254$/, '.2'), vip.replace(/\.254$/, '.3'), vip.replace(/\.254$/, '.1')], 'Hosts use the virtual IP; whichever router is active answers for it.', ['fhrp']);
      if (q === 1) return mcq(r, `\`show standby brief\` on R1:\n\n${block(out)}\n\nWhich router forwards traffic sent to ${vip} right now?`, active ? 'R1 (this router)' : `The router at ${peer}`, ['R1 (this router)', `The router at ${peer}`, 'Both, they load-balance', 'Neither, the group is down'], 'The Active column names the active router ("local" = this one).', ['fhrp']);
      return mcq(r, `\`show standby brief\` on R1:\n\n${block(out)}\n\nWhat does the "P" column mean?`, 'Preemption is configured', ['The port is a priority port', 'The router is passive', 'Priority was learned from the peer'], 'P = preempt: this router takes over when its priority is higher than the active one.', ['fhrp']);
    },
  },
  'ts-fhrp': {
    title: 'Troubleshoot: HSRP',
    level: 4,
    gen: (r) => {
      const c = r.pick([
        ['Both R1 and R2 show themselves as Active for group 10.', 'They cannot hear each other\'s hellos (VLAN/link between them broken, or ACL blocking 224.0.0.2 / 224.0.0.102)'],
        ['R1 has priority 150 but R2 (priority 100) stays Active after R1 reboots.', 'Preempt is not configured on R1'],
        ['R1 and R2 never form a group; R1 uses group 10, R2 uses group 1.', 'The group numbers do not match'],
        ['R1 uses HSRP version 2, R2 version 1; both claim Active.', 'The HSRP versions differ, so they do not see each other'],
        ['R1 is Active but its uplink to the core went down; it stays Active and traffic is black-holed.', 'Interface tracking (track + decrement) is missing, so R1 does not lower its priority'],
      ]);
      return mcq(r, c[0], c[1], ['They cannot hear each other\'s hellos (VLAN/link between them broken, or ACL blocking 224.0.0.2 / 224.0.0.102)', 'Preempt is not configured on R1', 'The group numbers do not match', 'The HSRP versions differ, so they do not see each other', 'Interface tracking (track + decrement) is missing, so R1 does not lower its priority'], `${c[1]}.`, ['fhrp']);
    },
  },
  'ts-ops': {
    title: 'Troubleshoot: SNMP, syslog, SCP',
    level: 4,
    gen: (r) => {
      const lvl = r.int(2, 4);
      const c = r.pick([
        [`The syslog server receives nothing when interfaces go up/down (severity 5). R1 has \`logging host 10.1.1.50\` and \`logging trap ${lvl}\`.`, `logging trap ${lvl} only sends severity 0-${lvl}; link up/down is 5 (notifications)`],
        ['The NMS polls R1 with community "netops" and times out. R1 has `snmp-server community NetOps RO 10`, and ACL 10 permits the NMS.', 'The community string does not match (it is case-sensitive)'],
        ['The NMS (10.1.1.20) times out polling R1. R1: `snmp-server community netops RO 10`, `access-list 10 permit 10.1.2.0 0.0.0.255`.', 'ACL 10 does not permit the NMS address'],
        ['`copy scp:` to R1 fails with "Permission denied". The admin can SSH in fine.', 'SCP server is not enabled or AAA authorization is missing (ip scp server enable + aaa authorization exec)'],
        ['Syslog messages arrive, but timestamps are wrong and differ between routers.', 'No NTP: the clocks are not synchronised (and service timestamps should use datetime)'],
      ]);
      return mcq(r, c[0], c[1], [`logging trap ${lvl} only sends severity 0-${lvl}; link up/down is 5 (notifications)`, 'The community string does not match (it is case-sensitive)', 'ACL 10 does not permit the NMS address', 'SCP server is not enabled or AAA authorization is missing (ip scp server enable + aaa authorization exec)', 'No NTP: the clocks are not synchronised (and service timestamps should use datetime)'], `${c[1]}.`, ['ops']);
    },
  },
  'ts-device-access': {
    title: 'Troubleshoot: SSH and device access',
    level: 4,
    gen: (r) => {
      const c = r.pick([
        ['SSH to R1 is refused. `show ip ssh` says "SSH Disabled - version 1.99". There is a hostname and `ip domain-name lab.local`.', 'No RSA key: run crypto key generate rsa modulus 2048'],
        ['SSH connects, then closes at once. VTY lines have `login local`, but `show running-config | include username` is empty.', 'No local user exists, so login local cannot authenticate anyone'],
        ['Telnet works but SSH is refused. VTY lines: `transport input telnet`.', 'The VTY lines only allow Telnet: use transport input ssh'],
        ['Admins can no longer log in after the TACACS+ server went down. `aaa authentication login default group tacacs+`.', 'No local fallback: add local to the method list (group tacacs+ local)'],
        ['SSH to R1 times out from the admin VLAN but works from the server VLAN. VTY lines have `access-class 5 in`.', 'ACL 5 on the VTY lines does not permit the admin subnet'],
      ]);
      return mcq(r, c[0], c[1], ['No RSA key: run crypto key generate rsa modulus 2048', 'No local user exists, so login local cannot authenticate anyone', 'The VTY lines only allow Telnet: use transport input ssh', 'No local fallback: add local to the method list (group tacacs+ local)', 'ACL 5 on the VTY lines does not permit the admin subnet'], `${c[1]}.`, ['device-access']);
    },
  },
  'ts-api': {
    title: 'Troubleshoot: REST API calls',
    level: 4,
    gen: (r) => {
      const c = r.pick([
        ['GET https://catc.lab/dna/intent/api/v1/network-device returns 401.', 'The auth token is missing or expired: get a new token and send it in the header'],
        ['POST to create a site returns 400 with "Invalid JSON".', 'The request body is not valid JSON (quotes, commas, brackets)'],
        ['GET .../network-device/abc123 returns 404.', 'The device ID or URL path does not exist'],
        ['A script with a valid token gets 403 when it tries to DELETE a device.', 'The account is authenticated but not authorised for that action'],
        ['The script sends `{"hostname": "SW1"}` with a GET request and nothing is created.', 'GET only reads: creating needs POST'],
      ]);
      return mcq(r, c[0], c[1], ['The auth token is missing or expired: get a new token and send it in the header', 'The request body is not valid JSON (quotes, commas, brackets)', 'The device ID or URL path does not exist', 'The account is authenticated but not authorised for that action', 'GET only reads: creating needs POST'], `${c[1]}.`, ['rest']);
    },
  },
};

