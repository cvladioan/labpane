import type { Topology } from './types.js';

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
    },
    {
      id: 'SW2', kind: 'switch', x: 560, y: 135,
      interfaces: [
        { name: 'Fa0/1', vlan: '10' }, { name: 'Fa0/2', vlan: '20' },
        { name: 'Gi0/1', vlan: 'trunk 10,20,99' }, { name: 'Gi0/3', vlan: 'trunk 10,20,99' },
        { name: 'Vlan99', ip: '192.168.99.12/24' },
      ],
      note: 'STP root for VLAN 20',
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
    },
    {
      id: 'R2', kind: 'router', x: 560, y: 400,
      interfaces: [
        { name: 'G0/0', ip: '10.0.12.2/30', mac: '0000.0c00.2200' },
        { name: 'G0/1', ip: '198.51.100.2/30', mac: '0000.0c00.2201' },
      ],
      note: 'OSPF, default-information originate, PAT inside->outside',
    },
    { id: 'ISP', kind: 'router', x: 820, y: 400, interfaces: [{ name: 'G0/0', ip: '198.51.100.1/30', mac: '0000.0c00.9900' }] },
    { id: 'WEB', kind: 'cloud', label: 'Internet (WEB 203.0.113.80)', x: 1060, y: 400 },
  ],
  links: [
    { id: 'PC1-SW1', a: 'PC1', aIf: 'eth0', b: 'SW1', bIf: 'Fa0/1', label: 'VLAN 10' },
    { id: 'PC2-SW1', a: 'PC2', aIf: 'eth0', b: 'SW1', bIf: 'Fa0/2', label: 'VLAN 20' },
    { id: 'SW1-SW2', a: 'SW1', aIf: 'Gi0/1', b: 'SW2', bIf: 'Gi0/1', label: 'trunk 10,20,99' },
    { id: 'SW1-SW2-b', a: 'SW1', aIf: 'Gi0/3', b: 'SW2', bIf: 'Gi0/3', label: 'trunk (redundant)', style: 'dashed' },
    { id: 'SW2-PC3', a: 'SW2', aIf: 'Fa0/1', b: 'PC3', bIf: 'eth0', label: 'VLAN 10' },
    { id: 'SW2-SRV1', a: 'SW2', aIf: 'Fa0/2', b: 'SRV1', bIf: 'eth0', label: 'VLAN 20' },
    { id: 'SW1-R1', a: 'SW1', aIf: 'Gi0/2', b: 'R1', bIf: 'G0/0', label: 'trunk 10,20,99' },
    { id: 'R1-R2', a: 'R1', aIf: 'G0/1', b: 'R2', bIf: 'G0/0', label: '10.0.12.0/30' },
    { id: 'R2-ISP', a: 'R2', aIf: 'G0/1', b: 'ISP', bIf: 'G0/0', label: '198.51.100.0/30' },
    { id: 'ISP-WEB', a: 'ISP', b: 'WEB', label: 'Internet' },
  ],
  areas: [
    { id: 'lan', label: 'Campus LAN', nodes: ['PC1', 'PC2', 'SW1', 'SW2', 'PC3', 'SRV1'], color: '#3b82f6' },
    { id: 'ospf', label: 'OSPF area 0', nodes: ['R1', 'R2'], color: '#10b981' },
  ],
};

export const builtinTopologies: Record<string, Topology> = {
  [ccnaReference.id]: ccnaReference,
};
