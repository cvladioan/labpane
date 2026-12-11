import type { Topology, TopoNode, TopoLink } from './types.js';

// The CCNA reference lab. Same names and numbers as the study kit, so lessons stay consistent.
export const ccnaReference: Topology = {
  id: 'ccna-reference',
  title: 'CCNA reference lab',
  notes:
    'VLANs: 10 USERS 192.168.10.0/24, 20 SERVERS 192.168.20.0/24, 99 MGMT 192.168.99.0/24, native VLAN 999 (unused). ' +
    'R1/R2 run OSPF area 0. R2 originates a default route and does PAT for 192.168.0.0/16 to 198.51.100.2. ' +
    'SW1 is STP root for VLAN 10, SW2 for VLAN 20, so the redundant SW1-SW2 Gi0/3 link blocks at SW2 for VLAN 10 and at SW1 for VLAN 20.',
  nodes: [
    { id: 'PC1', kind: 'pc', x: 40, y: 40, interfaces: [{ name: 'eth0', ip: '192.168.10.11/24', mac: '0000.0a00.0011', vlan: '10', note: 'gw 192.168.10.1' }] },
    { id: 'PC2', kind: 'pc', x: 40, y: 230, interfaces: [{ name: 'eth0', ip: '192.168.20.12/24', mac: '0000.0a00.0012', vlan: '20', note: 'gw 192.168.20.1' }] },
    {
      id: 'SW1', kind: 'switch', x: 260, y: 135,
      interfaces: [
        { name: 'Fa0/1', vlan: '10' }, { name: 'Fa0/2', vlan: '20' },
        { name: 'Gi0/1', vlan: 'trunk 10,20,99' }, { name: 'Gi0/2', vlan: 'trunk 10,20,99' }, { name: 'Gi0/3', vlan: 'trunk 10,20,99' },
        { name: 'Vlan99', ip: '192.168.99.11/24' },
      ],
      badges: ['STP root VLAN 10'],
    },
    {
      id: 'SW2', kind: 'switch', x: 560, y: 135,
      interfaces: [
        { name: 'Fa0/1', vlan: '10' }, { name: 'Fa0/2', vlan: '20' },
        { name: 'Gi0/1', vlan: 'trunk 10,20,99' }, { name: 'Gi0/3', vlan: 'trunk 10,20,99' },
        { name: 'Vlan99', ip: '192.168.99.12/24' },
      ],
      badges: ['STP root VLAN 20'],
    },
    { id: 'PC3', kind: 'pc', x: 780, y: 40, interfaces: [{ name: 'eth0', ip: '192.168.10.13/24', mac: '0000.0a00.0013', vlan: '10', note: 'gw 192.168.10.1' }] },
    { id: 'SRV1', kind: 'server', x: 780, y: 230, interfaces: [{ name: 'eth0', ip: '192.168.20.50/24', mac: '0000.0a00.0050', vlan: '20', note: 'gw 192.168.20.1' }] },
    {
      id: 'R1', kind: 'router', x: 260, y: 400,
      interfaces: [
        { name: 'G0/0.10', ip: '192.168.10.1/24', mac: '0000.0c00.1100' },
        { name: 'G0/0.20', ip: '192.168.20.1/24', mac: '0000.0c00.1100' },
        { name: 'G0/0.99', ip: '192.168.99.1/24', mac: '0000.0c00.1100' },
        { name: 'G0/1', ip: '10.0.12.1/30', mac: '0000.0c00.1101' },
      ],
      note: 'Router-on-a-stick, OSPF area 0, RID 1.1.1.1',
    },
    {
      id: 'R2', kind: 'router', x: 560, y: 400,
      interfaces: [
        { name: 'G0/0', ip: '10.0.12.2/30', mac: '0000.0c00.2200' },
        { name: 'G0/1', ip: '198.51.100.2/30', mac: '0000.0c00.2201' },
      ],
      note: 'OSPF RID 2.2.2.2, default-information originate, PAT inside->outside',
      badges: ['PAT'],
    },
    { id: 'ISP', kind: 'router', x: 820, y: 400, interfaces: [{ name: 'G0/0', ip: '198.51.100.1/30', mac: '0000.0c00.9900' }] },
    { id: 'WEB', kind: 'cloud', label: 'Internet (WEB 203.0.113.80)', x: 1060, y: 400 },
  ],
  links: [
    { id: 'PC1-SW1', a: 'PC1', aIf: 'eth0', b: 'SW1', bIf: 'Fa0/1', label: 'VLAN 10', kind: 'access', vlans: ['10'], subnet: '192.168.10.0/24' },
    { id: 'PC2-SW1', a: 'PC2', aIf: 'eth0', b: 'SW1', bIf: 'Fa0/2', label: 'VLAN 20', kind: 'access', vlans: ['20'], subnet: '192.168.20.0/24' },
    { id: 'SW1-SW2', a: 'SW1', aIf: 'Gi0/1', b: 'SW2', bIf: 'Gi0/1', label: 'trunk 10,20,99', kind: 'trunk', vlans: ['10', '20', '99'] },
    { id: 'SW1-SW2-b', a: 'SW1', aIf: 'Gi0/3', b: 'SW2', bIf: 'Gi0/3', label: 'trunk (redundant)', style: 'dashed', kind: 'trunk', vlans: ['10', '20', '99'] },
    { id: 'SW2-PC3', a: 'SW2', aIf: 'Fa0/1', b: 'PC3', bIf: 'eth0', label: 'VLAN 10', kind: 'access', vlans: ['10'], subnet: '192.168.10.0/24' },
    { id: 'SW2-SRV1', a: 'SW2', aIf: 'Fa0/2', b: 'SRV1', bIf: 'eth0', label: 'VLAN 20', kind: 'access', vlans: ['20'], subnet: '192.168.20.0/24' },
    { id: 'SW1-R1', a: 'SW1', aIf: 'Gi0/2', b: 'R1', bIf: 'G0/0', label: 'trunk 10,20,99', kind: 'trunk', vlans: ['10', '20', '99'] },
    { id: 'R1-R2', a: 'R1', aIf: 'G0/1', b: 'R2', bIf: 'G0/0', label: '10.0.12.0/30', kind: 'routed', subnet: '10.0.12.0/30' },
    { id: 'R2-ISP', a: 'R2', aIf: 'G0/1', b: 'ISP', bIf: 'G0/0', label: '198.51.100.0/30', kind: 'wan', subnet: '198.51.100.0/30' },
    { id: 'ISP-WEB', a: 'ISP', b: 'WEB', label: 'Internet', kind: 'wan' },
  ],
  areas: [
    { id: 'lan', label: 'Campus LAN', nodes: ['PC1', 'PC2', 'SW1', 'SW2', 'PC3', 'SRV1'], color: '#3b82f6', view: 'l2' },
    { id: 'ospf', label: 'OSPF area 0', nodes: ['R1', 'R2'], color: '#10b981', view: 'ospf' },
  ],
};

const clone = (t: Topology): Topology => structuredClone(t);
const node = (t: Topology, id: string) => t.nodes.find((n) => n.id === id)!;
const add = (t: Topology, nodes: TopoNode[], links: TopoLink[]) => {
  t.nodes.push(...nodes);
  t.links.push(...links);
};

/** R3 as a second gateway with HSRP (virtual IP .254). */
function fhrp(): Topology {
  const t = clone(ccnaReference);
  t.id = 'ccna-fhrp';
  t.title = 'Reference lab + R3 (HSRP)';
  t.view = 'l3';
  t.notes += ' HSRP group 10/20 on R1 (active, priority 110, preempt) and R3 (standby): virtual IPs 192.168.10.254 and 192.168.20.254, virtual MACs 0000.0c07.ac0a / 0000.0c07.ac14. Hosts use .254 as gateway.';
  for (const id of ['PC1', 'PC2', 'PC3', 'SRV1']) node(t, id).interfaces![0].note = node(t, id).interfaces![0].vlan === '10' ? 'gw 192.168.10.254' : 'gw 192.168.20.254';
  node(t, 'R1').badges = ['HSRP active'];
  node(t, 'SW2').interfaces!.push({ name: 'Gi0/2', vlan: 'trunk 10,20,99' });
  node(t, 'R2').interfaces!.push({ name: 'G0/2', ip: '10.0.23.2/30', mac: '0000.0c00.2202' });
  add(
    t,
    [{
      id: 'R3', kind: 'router', x: 560, y: 270, badges: ['HSRP standby'],
      interfaces: [
        { name: 'G0/0.10', ip: '192.168.10.3/24', mac: '0000.0c00.3300' },
        { name: 'G0/0.20', ip: '192.168.20.3/24', mac: '0000.0c00.3300' },
        { name: 'G0/1', ip: '10.0.23.1/30', mac: '0000.0c00.3301' },
      ],
    }],
    [
      { id: 'SW2-R3', a: 'SW2', aIf: 'Gi0/2', b: 'R3', bIf: 'G0/0', label: 'trunk 10,20,99', kind: 'trunk', vlans: ['10', '20', '99'] },
      { id: 'R3-R2', a: 'R3', aIf: 'G0/1', b: 'R2', bIf: 'G0/2', label: '10.0.23.0/30', kind: 'routed', subnet: '10.0.23.0/30' },
    ],
  );
  node(t, 'R1').interfaces!.forEach((i) => i.name.startsWith('G0/0.') && i.name !== 'G0/0.99' && (i.note = 'HSRP VIP .254, priority 110'));
  t.areas = [...(t.areas ?? []).filter((a) => a.id !== 'ospf'), { id: 'ospf', label: 'OSPF area 0', nodes: ['R1', 'R2', 'R3'], color: '#10b981', view: 'ospf' }];
  return t;
}

/** Dual-stack: IPv6 on every subnet. */
function ipv6(): Topology {
  const t = clone(ccnaReference);
  t.id = 'ccna-ipv6';
  t.title = 'Reference lab, dual-stack IPv6';
  t.view = 'l3';
  t.notes += ' IPv6: VLAN 10 2001:db8:10::/64, VLAN 20 2001:db8:20::/64, R1-R2 2001:db8:12::/64. Router link-locals fe80::1 (R1), fe80::2 (R2). Hosts use SLAAC (EUI-64 shown) and the router link-local as gateway. OSPFv3 area 0.';
  const v6: Record<string, Record<string, string>> = {
    PC1: { eth0: '2001:db8:10::200:aff:fe00:11/64' },
    PC2: { eth0: '2001:db8:20::200:aff:fe00:12/64' },
    PC3: { eth0: '2001:db8:10::200:aff:fe00:13/64' },
    SRV1: { eth0: '2001:db8:20::50/64' },
    R1: { 'G0/0.10': '2001:db8:10::1/64', 'G0/0.20': '2001:db8:20::1/64', 'G0/1': '2001:db8:12::1/64' },
    R2: { 'G0/0': '2001:db8:12::2/64' },
  };
  for (const [id, m] of Object.entries(v6)) for (const i of node(t, id).interfaces!) if (m[i.name]) i.ipv6 = m[i.name];
  for (const id of ['PC1', 'PC2', 'PC3', 'SRV1']) node(t, id).interfaces![0].note += ', v6 gw fe80::1';
  for (const l of t.links) if (l.id === 'R1-R2') l.label = '10.0.12.0/30 · 2001:db8:12::/64';
  return t;
}

/** Multi-area OSPF: R1 becomes an ABR with the LANs in area 1. */
function ospfMultiArea(): Topology {
  const t = clone(ccnaReference);
  t.id = 'ccna-ospf-multiarea';
  t.title = 'Reference lab, multi-area OSPF';
  t.notes += ' OSPF: R1 G0/0.x subinterfaces in area 1, R1 G0/1 and R2 in area 0, so R1 is an ABR and R2 sees the LANs as O IA routes. R2 is an ASBR (default route E2).';
  node(t, 'R1').badges = ['ABR'];
  node(t, 'R2').badges = ['ASBR', 'PAT'];
  t.areas = [
    { id: 'lan', label: 'Campus LAN', nodes: ['PC1', 'PC2', 'SW1', 'SW2', 'PC3', 'SRV1'], color: '#3b82f6', view: 'l2' },
    { id: 'area1', label: 'OSPF area 1', nodes: ['PC1', 'PC2', 'SW1', 'R1'], color: '#f59e0b', view: 'ospf' },
    { id: 'area0', label: 'OSPF area 0', nodes: ['R1', 'R2'], color: '#10b981', view: 'ospf' },
  ];
  return t;
}

/** EtherChannel (LACP) between SW1 and SW2 instead of two separate trunks. */
function etherchannel(): Topology {
  const t = clone(ccnaReference);
  t.id = 'ccna-etherchannel';
  t.title = 'Reference lab, EtherChannel SW1-SW2';
  t.view = 'l2';
  t.notes += ' SW1 Gi0/1 + Gi0/3 and SW2 Gi0/1 + Gi0/3 bundle into Port-channel1 (LACP, mode active both sides), trunk 10,20,99. STP sees one logical link, so nothing blocks.';
  for (const l of t.links)
    if (l.id.startsWith('SW1-SW2')) {
      l.label = 'Po1 member (LACP)';
      l.style = 'solid';
    }
  for (const id of ['SW1', 'SW2']) node(t, id).interfaces!.push({ name: 'Po1', vlan: 'trunk 10,20,99', note: 'LACP active, members Gi0/1, Gi0/3' });
  return t;
}

/** Wireless: a lightweight AP on SW1, a WLC on SW2, and a laptop on a new WIFI VLAN 30. */
function wireless(): Topology {
  const t = clone(ccnaReference);
  t.id = 'ccna-wireless';
  t.title = 'Reference lab + wireless (WLC + AP)';
  t.view = 'l2';
  t.notes += ' VLAN 30 WIFI 192.168.30.0/24 (R1 G0/0.30 .1). AP1 (local mode) gets 192.168.99.21 in MGMT VLAN 99 and builds a CAPWAP tunnel to WLC1 192.168.99.5. SSID CORP (WPA2-Enterprise / 802.1X) maps to VLAN 30 on the WLC; client traffic is tunnelled in CAPWAP to the WLC, which switches it onto VLAN 30 via its trunk.';
  node(t, 'R1').interfaces!.push({ name: 'G0/0.30', ip: '192.168.30.1/24', mac: '0000.0c00.1100' });
  for (const l of t.links) if (l.kind === 'trunk') { l.vlans = ['10', '20', '30', '99']; l.label = l.label?.replace('10,20,99', '10,20,30,99'); }
  add(
    t,
    [
      { id: 'AP1', kind: 'ap', x: 260, y: 10, interfaces: [{ name: 'G0', ip: '192.168.99.21/24', mac: '0000.0a00.00a1', vlan: '99', note: 'CAPWAP to 192.168.99.5' }], badges: ['local mode'] },
      { id: 'WLC1', kind: 'server', label: 'WLC1', x: 560, y: 10, interfaces: [{ name: 'port1', ip: '192.168.99.5/24', mac: '0000.0a00.00c5', vlan: 'trunk 30,99', note: 'SSID CORP -> VLAN 30' }] },
      { id: 'LAPTOP', kind: 'pc', x: 40, y: -110, interfaces: [{ name: 'wlan0', ip: '192.168.30.20/24', mac: '0000.0a00.0020', vlan: '30', note: 'gw 192.168.30.1, SSID CORP' }] },
    ],
    [
      { id: 'SW1-AP1', a: 'SW1', aIf: 'Fa0/3', b: 'AP1', bIf: 'G0', label: 'access VLAN 99', kind: 'access', vlans: ['99'] },
      { id: 'SW2-WLC1', a: 'SW2', aIf: 'Gi0/4', b: 'WLC1', bIf: 'port1', label: 'trunk 30,99', kind: 'trunk', vlans: ['30', '99'] },
      { id: 'LAPTOP-AP1', a: 'LAPTOP', aIf: 'wlan0', b: 'AP1', label: 'SSID CORP', kind: 'wireless', style: 'dashed', vlans: ['30'], subnet: '192.168.30.0/24' },
    ],
  );
  node(t, 'SW1').interfaces!.push({ name: 'Fa0/3', vlan: '99', note: 'AP1 (CAPWAP)' });
  node(t, 'SW2').interfaces!.push({ name: 'Gi0/4', vlan: 'trunk 30,99', note: 'WLC1' });
  t.areas![0].nodes.push('AP1', 'WLC1', 'LAPTOP');
  return t;
}

/** Three switches in a triangle for STP elections (costs, port roles, edge features). */
function stpTriangle(): Topology {
  return {
    id: 'ccna-stp-triangle',
    title: 'STP triangle (3 switches)',
    view: 'l2',
    notes: 'Rapid PVST+, VLAN 10 only. Bridge IDs: SW1 32778.0011.1111.1111 (default priority), SW2 24586.0022.2222.2222 (priority 24576), SW3 32778.0033.3333.3333. All inter-switch links are 1 Gbps (cost 4); PC ports are 100 Mbps (cost 19) with PortFast and BPDU guard. SW2 is root: SW1 Gi0/1 and SW3 Gi0/1 are root ports, SW3 Gi0/2 (towards SW1) is alternate (blocks) because SW1 has the lower bridge ID.',
    nodes: [
      { id: 'SW2', kind: 'switch', x: 330, y: 20, badges: ['root', 'BID 24576.0022.2222.2222'], interfaces: [{ name: 'Gi0/1', vlan: 'trunk 10', note: 'to SW1, DP' }, { name: 'Gi0/2', vlan: 'trunk 10', note: 'to SW3, DP' }], note: 'priority 24576, MAC 0022.2222.2222' },
      { id: 'SW1', kind: 'switch', x: 120, y: 230, badges: ['BID 32768.0011.1111.1111'], interfaces: [{ name: 'Gi0/1', vlan: 'trunk 10', note: 'to SW2, RP cost 4' }, { name: 'Gi0/2', vlan: 'trunk 10', note: 'to SW3, DP' }, { name: 'Fa0/1', vlan: '10', note: 'PortFast, BPDU guard' }], note: 'priority 32768, MAC 0011.1111.1111' },
      { id: 'SW3', kind: 'switch', x: 540, y: 230, badges: ['BID 32768.0033.3333.3333'], interfaces: [{ name: 'Gi0/1', vlan: 'trunk 10', note: 'to SW2, RP cost 4' }, { name: 'Gi0/2', vlan: 'trunk 10', note: 'to SW1, ALT' }, { name: 'Fa0/1', vlan: '10', note: 'PortFast, BPDU guard' }], note: 'priority 32768, MAC 0033.3333.3333' },
      { id: 'PC1', kind: 'pc', x: 120, y: 420, interfaces: [{ name: 'eth0', ip: '192.168.10.11/24', vlan: '10' }] },
      { id: 'PC2', kind: 'pc', x: 540, y: 420, interfaces: [{ name: 'eth0', ip: '192.168.10.12/24', vlan: '10' }] },
    ],
    links: [
      { id: 'SW1-SW2', a: 'SW1', aIf: 'Gi0/1', b: 'SW2', bIf: 'Gi0/1', label: '1G, cost 4', kind: 'trunk', vlans: ['10'], aState: 'root', bState: 'designated' },
      { id: 'SW3-SW2', a: 'SW3', aIf: 'Gi0/1', b: 'SW2', bIf: 'Gi0/2', label: '1G, cost 4', kind: 'trunk', vlans: ['10'], aState: 'root', bState: 'designated' },
      { id: 'SW1-SW3', a: 'SW1', aIf: 'Gi0/2', b: 'SW3', bIf: 'Gi0/2', label: '1G, cost 4', kind: 'trunk', vlans: ['10'], aState: 'designated', bState: 'alternate' },
      { id: 'PC1-SW1', a: 'PC1', aIf: 'eth0', b: 'SW1', bIf: 'Fa0/1', label: 'VLAN 10', kind: 'access', vlans: ['10'], bState: 'designated' },
      { id: 'PC2-SW3', a: 'PC2', aIf: 'eth0', b: 'SW3', bIf: 'Fa0/1', label: 'VLAN 10', kind: 'access', vlans: ['10'], bState: 'designated' },
    ],
  };
}

/** The live routing lab (FRR routers): same names and addresses as labs/ccna-routing. */
function routingTriangle(): Topology {
  return {
    id: 'ccna-routing-triangle',
    title: 'Routing triangle (same as the live lab)',
    view: 'l3',
    notes: 'R1, R2, R3 in a triangle. PC1 192.168.10.10 behind R1 (gw .1), SRV1 192.168.30.50 behind R3 (gw .1), R2 loopback 2.2.2.2/32. Interfaces are addressed; routing (static, then OSPF area 0) is the learner\'s job. Interface names follow the lab (eth1..eth3).',
    nodes: [
      { id: 'PC1', kind: 'pc', x: 0, y: 260, interfaces: [{ name: 'eth1', ip: '192.168.10.10/24', note: 'gw 192.168.10.1' }] },
      { id: 'R1', kind: 'router', x: 200, y: 260, interfaces: [{ name: 'eth1', ip: '10.0.12.1/30' }, { name: 'eth2', ip: '10.0.13.1/30' }, { name: 'eth3', ip: '192.168.10.1/24' }] },
      { id: 'R2', kind: 'router', x: 400, y: 60, interfaces: [{ name: 'eth1', ip: '10.0.12.2/30' }, { name: 'eth2', ip: '10.0.23.1/30' }, { name: 'lo', ip: '2.2.2.2/32' }] },
      { id: 'R3', kind: 'router', x: 600, y: 260, interfaces: [{ name: 'eth1', ip: '10.0.23.2/30' }, { name: 'eth2', ip: '10.0.13.2/30' }, { name: 'eth3', ip: '192.168.30.1/24' }] },
      { id: 'SRV1', kind: 'server', x: 800, y: 260, interfaces: [{ name: 'eth1', ip: '192.168.30.50/24', note: 'gw 192.168.30.1' }] },
    ],
    links: [
      { id: 'PC1-R1', a: 'PC1', aIf: 'eth1', b: 'R1', bIf: 'eth3', label: '192.168.10.0/24', kind: 'routed', subnet: '192.168.10.0/24' },
      { id: 'R1-R2', a: 'R1', aIf: 'eth1', b: 'R2', bIf: 'eth1', label: '10.0.12.0/30', kind: 'routed', subnet: '10.0.12.0/30' },
      { id: 'R2-R3', a: 'R2', aIf: 'eth2', b: 'R3', bIf: 'eth1', label: '10.0.23.0/30', kind: 'routed', subnet: '10.0.23.0/30' },
      { id: 'R1-R3', a: 'R1', aIf: 'eth2', b: 'R3', bIf: 'eth2', label: '10.0.13.0/30', kind: 'routed', subnet: '10.0.13.0/30' },
      { id: 'R3-SRV1', a: 'R3', aIf: 'eth3', b: 'SRV1', bIf: 'eth1', label: '192.168.30.0/24', kind: 'routed', subnet: '192.168.30.0/24' },
    ],
    areas: [{ id: 'ospf', label: 'OSPF area 0', nodes: ['R1', 'R2', 'R3'], color: '#10b981', view: 'ospf' }],
  };
}

/** Four routers on one Ethernet segment, for router ID and DR/BDR elections. */
function ospfDr(): Topology {
  const r = (id: string, x: number, rid: string, prio: number, ip: string) => ({
    id, kind: 'router' as const, x, y: 40, badges: [`RID ${rid}`, `prio ${prio}`],
    interfaces: [{ name: 'G0/0', ip, note: `priority ${prio}` }, { name: 'Lo0', ip: `${rid}/32` }],
    note: `router ID ${rid} (loopback), interface priority ${prio}`,
  });
  return {
    id: 'ccna-ospf-dr',
    title: 'OSPF on one broadcast segment (DR/BDR)',
    view: 'l3',
    notes: 'R1-R4 share 10.0.0.0/24 via SW1, area 0, default timers. Router IDs from loopbacks: R1 1.1.1.1, R2 2.2.2.2, R3 3.3.3.3, R4 4.4.4.4. Priorities: R1 1, R2 1, R3 0, R4 1. All started together: R4 is DR (highest RID among priority > 0), R2 BDR, R3 can never be DR/BDR. DROTHERs R1/R3 are FULL with DR/BDR and 2-WAY with each other.',
    nodes: [
      r('R1', 0, '1.1.1.1', 1, '10.0.0.1/24'),
      r('R2', 200, '2.2.2.2', 1, '10.0.0.2/24'),
      r('R3', 400, '3.3.3.3', 0, '10.0.0.3/24'),
      r('R4', 600, '4.4.4.4', 1, '10.0.0.4/24'),
      { id: 'SW1', kind: 'switch', x: 300, y: 260, interfaces: [1, 2, 3, 4].map((i) => ({ name: `Gi0/${i}`, vlan: '1' })) },
    ],
    links: ['R1', 'R2', 'R3', 'R4'].map((id, i) => ({ id: `${id}-SW1`, a: id, aIf: 'G0/0', b: 'SW1', bIf: `Gi0/${i + 1}`, kind: 'access' as const, vlans: ['1'] })),
    areas: [{ id: 'area0', label: 'OSPF area 0, 10.0.0.0/24', nodes: ['R1', 'R2', 'R3', 'R4', 'SW1'], color: '#10b981', view: 'ospf' }],
  };
}

/** A small site to design addressing for (VLSM). */
function vlsmSite(): Topology {
  return {
    id: 'ccna-vlsm',
    title: 'Addressing design: HQ, branch and links',
    view: 'l3',
    notes: 'Design from 192.168.50.0/24: LAN A (HQ users, 100 hosts), LAN B (HQ servers, 50 hosts), LAN C (branch, 20 hosts), and two point-to-point links (HQ-BR, HQ-ISP edge). The links are drawn but unaddressed: the learner picks prefixes.',
    nodes: [
      { id: 'LAN-A', kind: 'pc', label: 'LAN A (100 hosts)', x: 0, y: 0 },
      { id: 'LAN-B', kind: 'server', label: 'LAN B (50 hosts)', x: 0, y: 220 },
      { id: 'HQ', kind: 'router', x: 240, y: 110, interfaces: [{ name: 'G0/0' }, { name: 'G0/1' }, { name: 'G0/2' }, { name: 'S0/0' }] },
      { id: 'BR', kind: 'router', x: 480, y: 0, interfaces: [{ name: 'S0/0' }, { name: 'G0/0' }] },
      { id: 'LAN-C', kind: 'pc', label: 'LAN C (20 hosts)', x: 720, y: 0 },
      { id: 'EDGE', kind: 'router', x: 480, y: 220, interfaces: [{ name: 'G0/0' }] },
    ],
    links: [
      { id: 'A-HQ', a: 'LAN-A', b: 'HQ', bIf: 'G0/0', label: '? /?', kind: 'routed' },
      { id: 'B-HQ', a: 'LAN-B', b: 'HQ', bIf: 'G0/1', label: '? /?', kind: 'routed' },
      { id: 'HQ-BR', a: 'HQ', aIf: 'S0/0', b: 'BR', bIf: 'S0/0', label: 'p2p ? /30', kind: 'wan' },
      { id: 'HQ-EDGE', a: 'HQ', aIf: 'G0/2', b: 'EDGE', bIf: 'G0/0', label: 'p2p ? /30', kind: 'routed' },
      { id: 'BR-C', a: 'BR', aIf: 'G0/0', b: 'LAN-C', label: '? /?', kind: 'routed' },
    ],
  };
}

/** A hypervisor host: VMs on a virtual switch, trunked to the access switch. */
function virtualization(): Topology {
  return {
    id: 'ccna-virtualization',
    title: 'Hypervisor host with VMs',
    view: 'l2',
    notes: 'HOST1 runs a type 1 hypervisor. VM1 (VLAN 10) and VM2 (VLAN 20) attach to vSwitch0 port groups; vSwitch0 tags their frames and sends them over the host NIC, which is an 802.1Q trunk to SW1 Gi0/5. CT1 is a container on VM2 sharing VM2\'s kernel.',
    nodes: [
      { id: 'VM1', kind: 'pc', x: 0, y: 0, interfaces: [{ name: 'vnic0', ip: '192.168.10.31/24', mac: '0050.5600.0031', vlan: '10' }] },
      { id: 'VM2', kind: 'server', x: 0, y: 200, interfaces: [{ name: 'vnic0', ip: '192.168.20.32/24', mac: '0050.5600.0032', vlan: '20' }], badges: ['runs CT1'] },
      { id: 'VSW', kind: 'switch', label: 'vSwitch0', x: 230, y: 100, badges: ['in HOST1'], interfaces: [{ name: 'vmnic0', vlan: 'trunk 10,20', note: 'host NIC' }] },
      { id: 'SW1', kind: 'switch', x: 470, y: 100, interfaces: [{ name: 'Gi0/5', vlan: 'trunk 10,20' }, { name: 'Gi0/1', vlan: 'trunk 10,20' }] },
      { id: 'R1', kind: 'router', x: 690, y: 100, interfaces: [{ name: 'G0/0.10', ip: '192.168.10.1/24' }, { name: 'G0/0.20', ip: '192.168.20.1/24' }] },
    ],
    links: [
      { id: 'VM1-VSW', a: 'VM1', aIf: 'vnic0', b: 'VSW', label: 'port group VLAN 10', kind: 'access', vlans: ['10'] },
      { id: 'VM2-VSW', a: 'VM2', aIf: 'vnic0', b: 'VSW', label: 'port group VLAN 20', kind: 'access', vlans: ['20'] },
      { id: 'VSW-SW1', a: 'VSW', aIf: 'vmnic0', b: 'SW1', bIf: 'Gi0/5', label: 'trunk 10,20', kind: 'trunk', vlans: ['10', '20'] },
      { id: 'SW1-R1', a: 'SW1', aIf: 'Gi0/1', b: 'R1', bIf: 'G0/0', label: 'trunk 10,20', kind: 'trunk', vlans: ['10', '20'] },
    ],
    areas: [{ id: 'host', label: 'HOST1 (hypervisor)', nodes: ['VM1', 'VM2', 'VSW'], color: '#a78bfa' }],
  };
}

/** Reference lab with an attacker port and a rogue DHCP server, for layer 2 security. */
function l2Security(): Topology {
  const t = clone(ccnaReference);
  t.id = 'ccna-l2-security';
  t.title = 'Reference lab + attacker (L2 security)';
  t.view = 'l2';
  t.notes += ' ATTACKER on SW1 Fa0/4 (VLAN 10) runs a rogue DHCP server and spoofs ARP for 192.168.10.1. Protections: DHCP snooping (trusted only on SW1 Gi0/1-Gi0/3 uplinks), DAI using the snooping table, port security max 2 MACs on access ports.';
  add(
    t,
    [{ id: 'ATTACKER', kind: 'pc', x: 40, y: 400, interfaces: [{ name: 'eth0', ip: '192.168.10.66/24', mac: 'dead.beef.0066', vlan: '10', note: 'rogue DHCP + ARP spoofing' }], badges: ['untrusted'] }],
    [{ id: 'ATTACKER-SW1', a: 'ATTACKER', aIf: 'eth0', b: 'SW1', bIf: 'Fa0/4', label: 'VLAN 10 (untrusted)', kind: 'access', vlans: ['10'], style: 'dashed' }],
  );
  node(t, 'SW1').interfaces!.push({ name: 'Fa0/4', vlan: '10', note: 'untrusted, port security max 2' });
  node(t, 'SW1').badges = [...(node(t, 'SW1').badges ?? []), 'DHCP snooping', 'DAI'];
  t.areas![0].nodes.push('ATTACKER');
  return t;
}

/** Controller-based networking: an app, a controller, and the devices it manages. */
function controller(): Topology {
  return {
    id: 'ccna-controller',
    title: 'Controller-based network',
    notes: 'APP (an automation script) calls the controller\'s northbound REST API (HTTPS, JSON). CTRL (a Catalyst Center-style controller) manages SW1, SW2 and R1 through southbound interfaces (NETCONF/RESTCONF, SSH, SNMP). In SD-Access terms the physical links are the underlay; VXLAN tunnels between edge nodes are the overlay.',
    nodes: [
      { id: 'APP', kind: 'pc', label: 'App / script', x: 300, y: 0 },
      { id: 'CTRL', kind: 'server', label: 'Controller', x: 300, y: 150, badges: ['northbound REST'] },
      { id: 'SW1', kind: 'l3switch', x: 0, y: 310, interfaces: [{ name: 'Gi1/0/1' }] },
      { id: 'SW2', kind: 'l3switch', x: 300, y: 310, interfaces: [{ name: 'Gi1/0/1' }, { name: 'Gi1/0/2' }] },
      { id: 'R1', kind: 'router', x: 600, y: 310, interfaces: [{ name: 'G0/0' }] },
    ],
    links: [
      { id: 'APP-CTRL', a: 'APP', b: 'CTRL', label: 'northbound: REST API, JSON', kind: 'routed', style: 'dashed' },
      { id: 'CTRL-SW1', a: 'CTRL', b: 'SW1', label: 'southbound', kind: 'routed', style: 'dashed' },
      { id: 'CTRL-SW2', a: 'CTRL', b: 'SW2', label: 'NETCONF / SSH', kind: 'routed', style: 'dashed' },
      { id: 'CTRL-R1', a: 'CTRL', b: 'R1', label: 'southbound', kind: 'routed', style: 'dashed' },
      { id: 'SW1-SW2', a: 'SW1', aIf: 'Gi1/0/1', b: 'SW2', bIf: 'Gi1/0/1', label: 'underlay', kind: 'routed' },
      { id: 'SW2-R1', a: 'SW2', aIf: 'Gi1/0/2', b: 'R1', bIf: 'G0/0', label: 'underlay', kind: 'routed' },
    ],
  };
}

export const builtinTopologies: Record<string, Topology> = Object.fromEntries(
  [ccnaReference, fhrp(), ipv6(), ospfMultiArea(), etherchannel(), wireless(), stpTriangle(), routingTriangle(), ospfDr(), vlsmSite(), virtualization(), l2Security(), controller()].map((t) => [t.id, t]),
);
