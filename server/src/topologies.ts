import type { Topology, TopoNode, TopoLink, Badge } from './types.js';

const l2 = (text: string): Badge => ({ text, layer: 'l2' });
const l3 = (text: string): Badge => ({ text, layer: 'l3' });

// The CCNA reference lab. Same names and numbers as the study kit, so lessons stay consistent.
export const ccnaReference: Topology = {
  id: 'ccna-reference',
  title: 'CCNA reference lab',
  notes:
    'VLANs: 10 USERS 192.168.10.0/24, 20 SERVERS 192.168.20.0/24, 99 MGMT 192.168.99.0/24, native VLAN 999 (unused). ' +
    'R1/R2 run OSPF area 0. R2 originates a default route and does PAT for 192.168.0.0/16 to 198.51.100.2. ' +
    'SW1 is STP root for VLAN 10, SW2 for VLAN 20.',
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
      note: 'STP root for VLAN 10',
      badges: [l2('STP root VLAN 10, 99')],
    },
    {
      id: 'SW2', kind: 'switch', x: 560, y: 135,
      interfaces: [
        { name: 'Fa0/1', vlan: '10' }, { name: 'Fa0/2', vlan: '20' },
        { name: 'Gi0/1', vlan: 'trunk 10,20,99' }, { name: 'Gi0/3', vlan: 'trunk 10,20,99' },
        { name: 'Vlan99', ip: '192.168.99.12/24' },
      ],
      note: 'STP root for VLAN 20',
      badges: [l2('STP root VLAN 20')],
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
      note: 'Router-on-a-stick, OSPF area 0',
      badges: [l3('OSPF RID 1.1.1.1')],
    },
    {
      id: 'R2', kind: 'router', x: 560, y: 400,
      interfaces: [
        { name: 'G0/0', ip: '10.0.12.2/30', mac: '0000.0c00.2200' },
        { name: 'G0/1', ip: '198.51.100.2/30', mac: '0000.0c00.2201' },
      ],
      note: 'OSPF, default-information originate, PAT inside->outside',
      badges: [l3('OSPF RID 2.2.2.2'), l3('ASBR, PAT')],
    },
    { id: 'ISP', kind: 'router', x: 820, y: 400, interfaces: [{ name: 'G0/0', ip: '198.51.100.1/30', mac: '0000.0c00.9900' }] },
    { id: 'WEB', kind: 'cloud', label: 'Internet (WEB 203.0.113.80)', x: 1060, y: 400 },
  ],
  links: [
    { id: 'PC1-SW1', a: 'PC1', aIf: 'eth0', b: 'SW1', bIf: 'Fa0/1', label: 'VLAN 10' },
    { id: 'PC2-SW1', a: 'PC2', aIf: 'eth0', b: 'SW1', bIf: 'Fa0/2', label: 'VLAN 20' },
    { id: 'SW1-SW2', a: 'SW1', aIf: 'Gi0/1', b: 'SW2', bIf: 'Gi0/1', label: 'trunk 10,20,99' },
    { id: 'SW1-SW2-b', a: 'SW1', aIf: 'Gi0/3', b: 'SW2', bIf: 'Gi0/3', label: 'trunk (redundant)', style: 'dashed',
      // Per-VLAN STP: each switch is root for one VLAN, so the far end of the redundant link blocks that VLAN.
      blocked: [{ end: 'b', note: 'BLK VLAN 10, 99' }, { end: 'a', note: 'BLK VLAN 20' }] },
    { id: 'SW2-PC3', a: 'SW2', aIf: 'Fa0/1', b: 'PC3', bIf: 'eth0', label: 'VLAN 10' },
    { id: 'SW2-SRV1', a: 'SW2', aIf: 'Fa0/2', b: 'SRV1', bIf: 'eth0', label: 'VLAN 20' },
    { id: 'SW1-R1', a: 'SW1', aIf: 'Gi0/2', b: 'R1', bIf: 'G0/0', label: 'trunk 10,20,99' },
    { id: 'R1-R2', a: 'R1', aIf: 'G0/1', b: 'R2', bIf: 'G0/0', label: '10.0.12.0/30', badges: [l3('OSPF FULL, area 0')] },
    { id: 'R2-ISP', a: 'R2', aIf: 'G0/1', b: 'ISP', bIf: 'G0/0', label: '198.51.100.0/30' },
    { id: 'ISP-WEB', a: 'ISP', b: 'WEB', label: 'Internet' },
  ],
  areas: [
    { id: 'lan', label: 'Campus LAN', nodes: ['PC1', 'PC2', 'SW1', 'SW2', 'PC3', 'SRV1'], color: '#3b82f6' },
    { id: 'ospf', label: 'OSPF area 0', nodes: ['R1', 'R2'], color: '#10b981' },
  ],
};

// Variants of the reference lab for topics it cannot show. Same names and numbers; only additions.
function variant(id: string, title: string, notes: string, fn: (t: Topology) => void): Topology {
  const t = structuredClone(ccnaReference);
  t.id = id;
  t.title = title;
  t.notes = `${ccnaReference.notes} ${notes}`;
  fn(t);
  return t;
}
const node = (t: Topology, id: string) => t.nodes.find((n) => n.id === id)!;
const link = (t: Topology, id: string) => t.links.find((l) => l.id === id)!;
const add = (t: Topology, nodes: TopoNode[], links: TopoLink[]) => {
  t.nodes.push(...nodes);
  t.links.push(...links);
};

export const ccnaHsrp = variant('ccna-hsrp', 'CCNA lab: HSRP first-hop redundancy',
  'R3 is a second gateway on the user VLANs. HSRP group 10/20: virtual IP .254, R1 active (priority 110, preempt), R3 standby. Hosts use .254 as gateway.',
  (t) => {
    for (const id of ['PC1', 'PC2', 'PC3', 'SRV1']) {
      const i = node(t, id).interfaces![0];
      i.note = i.note!.replace(/\.1$/, '.254');
    }
    node(t, 'R1').badges!.push(l3('HSRP active (pri 110)'));
    node(t, 'R1').note = 'Router-on-a-stick, OSPF area 0, HSRP active for VLAN 10/20 (.254)';
    add(t, [{
      id: 'R3', kind: 'router', x: 420, y: 300,
      interfaces: [
        { name: 'G0/0.10', ip: '192.168.10.3/24', mac: '0000.0c00.3300' },
        { name: 'G0/0.20', ip: '192.168.20.3/24', mac: '0000.0c00.3300' },
        { name: 'G0/1', ip: '10.0.23.1/30', mac: '0000.0c00.3301' },
      ],
      note: 'HSRP standby (priority 100) for VLAN 10/20, virtual MAC 0000.0c07.ac0a / .ac14',
      badges: [l3('HSRP standby'), l3('OSPF RID 3.3.3.3')],
    }], [
      { id: 'SW2-R3', a: 'SW2', aIf: 'Gi0/2', b: 'R3', bIf: 'G0/0', label: 'trunk 10,20,99' },
      { id: 'R3-R2', a: 'R3', aIf: 'G0/1', b: 'R2', bIf: 'G0/2', label: '10.0.23.0/30', badges: [l3('OSPF FULL, area 0')] },
    ]);
    node(t, 'SW2').interfaces!.push({ name: 'Gi0/2', vlan: 'trunk 10,20,99' });
    node(t, 'R2').interfaces!.push({ name: 'G0/2', ip: '10.0.23.2/30', mac: '0000.0c00.2202' });
    t.areas![1].nodes.push('R3');
  });

export const ccnaEtherchannel = variant('ccna-etherchannel', 'CCNA lab: EtherChannel between SW1 and SW2',
  'Gi0/1 and Gi0/3 on SW1 and SW2 are bundled into Port-channel1 (LACP active/active), trunk 10,20,99. STP sees one logical link, so nothing blocks.',
  (t) => {
    for (const id of ['SW1-SW2', 'SW1-SW2-b']) {
      const l = link(t, id);
      l.label = 'Po1 member (LACP)';
      l.style = 'solid';
      l.blocked = undefined;
      l.badges = [l2('Po1 trunk 10,20,99')];
    }
    for (const id of ['SW1', 'SW2']) node(t, id).interfaces!.push({ name: 'Po1', vlan: 'trunk 10,20,99', note: 'LACP, members Gi0/1 Gi0/3' });
  });

export const ccnaIpv6 = variant('ccna-ipv6', 'CCNA lab: IPv6 dual-stack',
  'Dual-stack: VLAN 10 2001:db8:10::/64, VLAN 20 2001:db8:20::/64, R1-R2 2001:db8:12::/64. Hosts use SLAAC (EUI-64) with R1 link-local fe80::1 as gateway. OSPFv3 area 0 between R1 and R2.',
  (t) => {
    const v6: Record<string, Record<string, string>> = {
      PC1: { eth0: '2001:db8:10::211:aff:fe00:11/64 (SLAAC)' },
      PC2: { eth0: '2001:db8:20::211:aff:fe00:12/64 (SLAAC)' },
      PC3: { eth0: '2001:db8:10::211:aff:fe00:13/64 (SLAAC)' },
      SRV1: { eth0: '2001:db8:20::50/64' },
      R1: { 'G0/0.10': '2001:db8:10::1/64, fe80::1', 'G0/0.20': '2001:db8:20::1/64, fe80::1', 'G0/1': '2001:db8:12::1/64' },
      R2: { 'G0/0': '2001:db8:12::2/64', 'G0/1': '2001:db8:ff::2/64' },
      ISP: { 'G0/0': '2001:db8:ff::1/64' },
    };
    for (const [id, ifs] of Object.entries(v6)) for (const i of node(t, id).interfaces!) if (ifs[i.name]) i.ipv6 = ifs[i.name];
    for (const id of ['PC1', 'PC2', 'PC3', 'SRV1']) node(t, id).interfaces![0].note += ', v6 gw fe80::1';
    link(t, 'R1-R2').badges = [l3('OSPFv3 FULL, area 0'), l3('2001:db8:12::/64')];
  });

export const ccnaOspfMultiarea = variant('ccna-ospf-multiarea', 'CCNA lab: multi-area OSPF',
  'R3 sits in area 1 behind R1. R1 is the ABR (G0/1 in area 0, G0/2 in area 1). R3 advertises 172.16.30.0/24 (its LAN, Lo0 simulates it); R2 sees it as an O IA route.',
  (t) => {
    node(t, 'R1').interfaces!.push({ name: 'G0/2', ip: '10.0.13.1/30', mac: '0000.0c00.1102' });
    node(t, 'R1').badges = [l3('OSPF RID 1.1.1.1'), l3('ABR (area 0 / 1)')];
    add(t, [{
      id: 'R3', kind: 'router', x: 260, y: 560,
      interfaces: [
        { name: 'G0/0', ip: '10.0.13.2/30', mac: '0000.0c00.3300' },
        { name: 'Lo0', ip: '172.16.30.1/24', note: 'branch LAN' },
      ],
      note: 'Internal router, area 1',
      badges: [l3('OSPF RID 3.3.3.3')],
    }], [{ id: 'R1-R3', a: 'R1', aIf: 'G0/2', b: 'R3', bIf: 'G0/0', label: '10.0.13.0/30', badges: [l3('OSPF FULL, area 1')] }]);
    t.areas!.push({ id: 'ospf1', label: 'OSPF area 1', nodes: ['R3'], color: '#f59e0b' });
  });

export const ccnaWireless = variant('ccna-wireless', 'CCNA lab: wireless (WLC + lightweight AP)',
  'AP1 (lightweight, local mode) on SW2 access VLAN 99 builds a CAPWAP tunnel to WLC1 (192.168.99.20). SSID CORP (WPA2-Enterprise) maps to VLAN 10, SSID GUEST (WPA2-PSK) to VLAN 30 192.168.30.0/24 (R1 G0/0.30 .1). Client data is tunnelled to the WLC, which drops it onto the VLAN.',
  (t) => {
    node(t, 'R1').interfaces!.push({ name: 'G0/0.30', ip: '192.168.30.1/24', mac: '0000.0c00.1100' });
    node(t, 'SW2').interfaces!.push({ name: 'Fa0/3', vlan: '99' }, { name: 'Fa0/4', vlan: 'trunk 10,30,99' });
    add(t, [
      { id: 'WLC1', kind: 'server', label: 'WLC1', x: 560, y: 260, interfaces: [{ name: 'Gi1', ip: '192.168.99.20/24', vlan: 'trunk 10,30,99', note: 'mgmt VLAN 99, dynamic interfaces VLAN 10 and 30' }], note: 'Wireless LAN controller', badges: [l2('CAPWAP to AP1')] },
      { id: 'AP1', kind: 'ap', x: 1000, y: 135, interfaces: [{ name: 'Gi0', ip: '192.168.99.30/24', vlan: '99' }], note: 'Lightweight AP, local mode', badges: [l2('SSID CORP→V10, GUEST→V30')] },
      { id: 'LAPTOP1', kind: 'pc', label: 'LAPTOP1 (CORP)', x: 1180, y: 60, interfaces: [{ name: 'wlan0', ip: '192.168.10.40/24', mac: '0000.0a00.0040', vlan: '10', note: 'gw 192.168.10.1, SSID CORP' }] },
      { id: 'PHONE1', kind: 'phone', label: 'PHONE1 (GUEST)', x: 1180, y: 220, interfaces: [{ name: 'wlan0', ip: '192.168.30.41/24', mac: '0000.0a00.0041', vlan: '30', note: 'gw 192.168.30.1, SSID GUEST' }] },
    ], [
      { id: 'SW2-AP1', a: 'SW2', aIf: 'Fa0/3', b: 'AP1', bIf: 'Gi0', label: 'access VLAN 99' },
      { id: 'SW2-WLC1', a: 'SW2', aIf: 'Fa0/4', b: 'WLC1', bIf: 'Gi1', label: 'trunk 10,30,99' },
      { id: 'AP1-LAPTOP1', a: 'AP1', b: 'LAPTOP1', label: 'Wi-Fi CORP', style: 'dashed' },
      { id: 'AP1-PHONE1', a: 'AP1', b: 'PHONE1', label: 'Wi-Fi GUEST', style: 'dashed' },
    ]);
    // VLAN 30 rides every existing trunk too.
    const v30 = (x?: string) => x?.replace('trunk 10,20,99', 'trunk 10,20,30,99');
    for (const n of t.nodes) for (const i of n.interfaces ?? []) i.vlan = v30(i.vlan);
    for (const l of t.links) l.label = v30(l.label);
    t.areas![0].nodes.push('AP1', 'WLC1', 'LAPTOP1', 'PHONE1');
  });

export const builtinTopologies: Record<string, Topology> = Object.fromEntries(
  [ccnaReference, ccnaHsrp, ccnaEtherchannel, ccnaIpv6, ccnaOspfMultiarea, ccnaWireless].map((t) => [t.id, t]),
);
