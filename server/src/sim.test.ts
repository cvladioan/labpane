// Behaviour tests for Labpane's IOS simulator: parser, switching, DTP, routing, and every simulator lab item.
process.env.LABPANE_DATA ??= `/tmp/labpane-simtest-${process.pid}`;
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newDevice, type SimState, type DeviceKind } from './sim/model.js';
import { execLine, newSession, help, complete, prompt, type Session } from './sim/cli.js';
import { buildLab, simDefs } from './sim/labs.js';
import { loadCourse } from './practice/course.js';

function lab(devs: [string, DeviceKind][], links: [string, string, string, string][]): SimState {
  const st: SimState = { devices: {}, links: [] };
  for (const [n, k] of devs) st.devices[n] = newDevice(n, k);
  for (const [a, ai, b, bi] of links) st.links.push({ a: [a, ai], b: [b, bi] });
  return st;
}
function run(st: SimState, dev: string, lines: string[], mode: Session['mode'] = 'priv') {
  const s = newSession(dev, mode);
  let out = '';
  for (const l of lines) out += execLine(st, s, l).out;
  return { out, s };
}
const cfg = (st: SimState, dev: string, lines: string[]) => run(st, dev, ['configure terminal', ...lines, 'end']).out;

test('parser: abbreviations, ambiguity, caret, incomplete, unknown word', () => {
  const st = lab([['SW1', 'switch']], []);
  assert.match(run(st, 'SW1', ['sh ip int br']).out, /^Vlan1\s+unassigned/m);
  assert.match(run(st, 'SW1', ['sh i']).out, /% Ambiguous command:  "sh i"/);
  const bad = run(st, 'SW1', ['show ip intreface brief']).out;
  assert.match(bad, /% Invalid input detected at '\^' marker\./);
  assert.equal(bad.split('\n')[0].indexOf('^'), 'Switch#'.length + 'show ip '.length);
  assert.match(run(st, 'SW1', ['show']).out, /% Incomplete command\./);
  assert.match(run(st, 'SW1', ['shwo']).out, /Translating "shwo"\.\.\.domain server/);
  assert.match(run(st, 'SW1', ['conf t', 'no ip domain-lookup', 'end', 'shwo']).out, /Translating "shwo"\n%/);
  // exact keyword wins over a longer one with the same prefix (ip route vs ip routing)
  const r = lab([['R1', 'router']], []);
  assert.doesNotMatch(cfg(r, 'R1', ['ip route 10.0.0.0 255.0.0.0 Gi0/0']), /^%/m);
  // user mode cannot see the running-config
  assert.match(run(st, 'SW1', ['show running-config'], 'user').out, /Invalid input/);
});

test('modes and prompts: config submodes, global commands from a submode, do, end', () => {
  const st = lab([['SW1', 'switch']], []);
  const s = newSession('SW1', 'user');
  const p: string[] = [];
  for (const l of ['enable', 'conf t', 'hostname SW1', 'int fa0/1', 'vlan 10', 'name SALES', 'interface range fa0/2 - 4', 'exit', 'line vty 0 4', 'end']) {
    execLine(st, s, l);
    p.push(prompt(st, s));
  }
  assert.deepEqual(p, ['Switch#', 'Switch(config)#', 'SW1(config)#', 'SW1(config-if)#', 'SW1(config-vlan)#', 'SW1(config-vlan)#', 'SW1(config-if-range)#', 'SW1(config)#', 'SW1(config-line)#', 'SW1#']);
  const d = run(st, 'SW1', ['conf t', 'int fa0/1', 'do show vlan brief']).out;
  assert.match(d, /^10\s+SALES\s+active/m);
});

test('help and Tab completion', () => {
  const st = lab([['SW1', 'switch']], []);
  const s = newSession('SW1', 'priv');
  assert.match(help(st, s, 'sh i'), /interfaces\s+ip/);
  assert.match(help(st, s, 'show '), /running-config\s+Current operating configuration/);
  assert.equal(complete(st, s, 'sh run'), 'sh running-config ');
  s.mode = 'if';
  s.ifs = ['FastEthernet0/1'];
  assert.match(help(st, s, 'switchport mode '), /access[\s\S]*dynamic[\s\S]*trunk/);
  assert.match(help(st, s, 'switchport access vlan '), /<1-4094>/);
});

test('VLANs split a LAN; access VLAN is created on demand; deleted VLAN makes the port inactive', () => {
  const st = lab([['SW1', 'switch'], ['PC1', 'host'], ['PC2', 'host']], [['PC1', 'eth0', 'SW1', 'FastEthernet0/1'], ['PC2', 'eth0', 'SW1', 'FastEthernet0/2']]);
  st.devices.PC1.host = { ip: '10.1.1.1', mask: '255.255.255.0' };
  st.devices.PC2.host = { ip: '10.1.1.2', mask: '255.255.255.0' };
  assert.match(run(st, 'PC1', ['ping 10.1.1.2']).out, /Received = 4/);
  assert.match(cfg(st, 'SW1', ['int fa0/1', 'switchport mode access', 'switchport access vlan 30']), /% Access VLAN does not exist. Creating vlan 30/);
  assert.match(run(st, 'PC1', ['ping 10.1.1.2']).out, /Received = 0/);
  cfg(st, 'SW1', ['int fa0/2', 'switchport access vlan 30']);
  assert.match(run(st, 'PC1', ['ping 10.1.1.2']).out, /Received = 4/);
  cfg(st, 'SW1', ['no vlan 30']);
  assert.match(run(st, 'SW1', ['show interfaces fa0/1 switchport']).out, /Access Mode VLAN: 30 \(Inactive\)/);
  assert.match(run(st, 'PC1', ['ping 10.1.1.2']).out, /Received = 0/);
  // the MAC table learned both PCs while it worked
  cfg(st, 'SW1', ['vlan 30']);
  run(st, 'PC1', ['ping 10.1.1.2']);
  assert.match(run(st, 'SW1', ['show mac address-table dynamic']).out, /^\s+30\s+0050\.\S+\s+DYNAMIC\s+Fa0\/1$/m);
});

test('DTP: which mode pairs form a trunk', () => {
  const cases: [string, string, boolean][] = [
    ['dynamic auto', 'dynamic auto', false],
    ['dynamic auto', 'dynamic desirable', true],
    ['dynamic desirable', 'dynamic desirable', true],
    ['trunk', 'dynamic auto', true],
    ['trunk', 'access', false],
  ];
  for (const [a, b, trunk] of cases) {
    const st = lab([['SW1', 'switch'], ['SW2', 'switch']], [['SW1', 'GigabitEthernet0/1', 'SW2', 'GigabitEthernet0/1']]);
    if (a !== 'dynamic auto') cfg(st, 'SW1', ['int g0/1', `switchport mode ${a}`]);
    if (b !== 'dynamic auto') cfg(st, 'SW2', ['int g0/1', `switchport mode ${b}`]);
    const out = run(st, 'SW2', ['show interfaces trunk']).out;
    assert.equal(/Gi0\/1\s+\S+\s+802\.1q\s+trunking/.test(out), trunk, `${a} + ${b}`);
  }
  // nonegotiate: a trunk that sends no DTP does not turn an auto port into a trunk
  const st = lab([['SW1', 'switch'], ['SW2', 'switch']], [['SW1', 'GigabitEthernet0/1', 'SW2', 'GigabitEthernet0/1']]);
  cfg(st, 'SW1', ['int g0/1', 'switchport mode trunk', 'switchport nonegotiate']);
  assert.doesNotMatch(run(st, 'SW2', ['show interfaces trunk']).out, /trunking/);
  assert.match(cfg(st, 'SW2', ['int g0/1', 'switchport nonegotiate']), /Conflict between 'nonegotiate' and 'dynamic'/);
  // a 3560 needs the encapsulation set first
  const l3 = lab([['D1', 'l3switch']], []);
  assert.match(cfg(l3, 'D1', ['int g0/1', 'switchport mode trunk']), /trunk encapsulation is "Auto"/);
  assert.doesNotMatch(cfg(l3, 'D1', ['int g0/1', 'switchport trunk encapsulation dot1q', 'switchport mode trunk']), /rejected/);
});

test('trunk allowed list add/remove/except and native VLAN mismatch leaks frames', () => {
  const st = lab([['SW1', 'switch']], []);
  const show = () => run(st, 'SW1', ['show running-config interface g0/1']).out;
  cfg(st, 'SW1', ['int g0/1', 'switchport trunk allowed vlan 10,20']);
  cfg(st, 'SW1', ['int g0/1', 'switchport trunk allowed vlan add 30-32']);
  assert.match(show(), /allowed vlan 10,20,30-32/);
  cfg(st, 'SW1', ['int g0/1', 'switchport trunk allowed vlan remove 31']);
  assert.match(show(), /allowed vlan 10,20,30,32/);
  cfg(st, 'SW1', ['int g0/1', 'switchport trunk allowed vlan except 1-9']);
  assert.match(show(), /allowed vlan 10-4094/);
  cfg(st, 'SW1', ['int g0/1', 'no switchport trunk allowed vlan']);
  assert.doesNotMatch(show(), /allowed/);

  // PC1 in VLAN 10 on SW1, PC2 in VLAN 20 on SW2; native 10 on SW1 and native 20 on SW2: untagged frames cross VLANs.
  const n = lab(
    [['SW1', 'switch'], ['SW2', 'switch'], ['PC1', 'host'], ['PC2', 'host']],
    [['SW1', 'GigabitEthernet0/1', 'SW2', 'GigabitEthernet0/1'], ['PC1', 'eth0', 'SW1', 'FastEthernet0/1'], ['PC2', 'eth0', 'SW2', 'FastEthernet0/1']],
  );
  n.devices.PC1.host = { ip: '10.9.9.1', mask: '255.255.255.0' };
  n.devices.PC2.host = { ip: '10.9.9.2', mask: '255.255.255.0' };
  for (const [sw, v] of [['SW1', 10], ['SW2', 20]] as const) cfg(n, sw, ['vlan 10', 'vlan 20', 'exit', 'int fa0/1', 'switchport mode access', `switchport access vlan ${v}`, 'int g0/1', 'switchport mode trunk', `switchport trunk native vlan ${v}`]);
  assert.match(run(n, 'PC1', ['ping 10.9.9.2']).out, /Received = 4/, 'native VLAN mismatch should leak between VLAN 10 and 20');
});

test('router-on-a-stick and SVIs: ARP first-packet loss, routing table, traceroute', () => {
  const st = buildLab(simDefs().get('sw-roas')!);
  cfg(st, 'SW1', ['int g0/1', 'sw mode trunk']);
  const r = cfg(st, 'R1', ['int g0/0.10', 'ip address 192.168.10.1 255.255.255.0']);
  assert.match(r, /only allowed if that/);
  cfg(st, 'R1', ['int g0/0', 'no shut', 'int g0/0.10', 'encapsulation dot1Q 10', 'ip add 192.168.10.1 255.255.255.0', 'int g0/0.20', 'encapsulation dot1Q 20', 'ip add 192.168.20.1 255.255.255.0']);
  const rt = run(st, 'R1', ['show ip route']).out;
  assert.match(rt, /^ {6}192\.168\.10\.0\/24 is variably subnetted, 2 subnets, 2 masks$/m);
  assert.match(rt, /^C {8}192\.168\.10\.0\/24 is directly connected, GigabitEthernet0\/0\.10$/m);
  assert.match(rt, /^L {8}192\.168\.10\.1\/32 is directly connected, GigabitEthernet0\/0\.10$/m);
  // R1 pings PC1: the first echo is lost to ARP, the rest succeed
  assert.match(run(st, 'R1', ['ping 192.168.10.11']).out, /^\.!!!!$/m);
  assert.match(run(st, 'R1', ['ping 192.168.10.11']).out, /^!!!!!$/m);
  assert.match(run(st, 'PC1', ['ping 192.168.20.12']).out, /Received = [34]/);
  assert.match(run(st, 'PC1', ['ping 192.168.20.12']).out, /TTL=127/);
  assert.match(run(st, 'PC1', ['tracert 192.168.20.12']).out, /^\s+2\s.*192\.168\.20\.12$/m);
  assert.match(cfg(st, 'R1', ['int g0/1', 'ip address 192.168.10.5 255.255.255.0']), /% 192\.168\.10\.0 overlaps with GigabitEthernet0\/0\.10/);
  assert.match(cfg(st, 'R1', ['int g0/1', 'ip address 10.0.0.0 255.255.255.0']), /Bad mask \/24 for address 10\.0\.0\.0/);
});

test('static routes: next hop must resolve, floating static takes over when the primary goes away', () => {
  const st = lab([['R1', 'router'], ['R2', 'router'], ['R3', 'router']], [['R1', 'GigabitEthernet0/0', 'R2', 'GigabitEthernet0/0'], ['R1', 'GigabitEthernet0/1', 'R3', 'GigabitEthernet0/0']]);
  cfg(st, 'R1', ['int g0/0', 'ip add 10.0.12.1 255.255.255.252', 'no shut', 'int g0/1', 'ip add 10.0.13.1 255.255.255.252', 'no shut', 'ip route 2.2.2.0 255.255.255.0 10.0.12.2', 'ip route 2.2.2.0 255.255.255.0 10.0.13.2 5']);
  cfg(st, 'R2', ['int g0/0', 'ip add 10.0.12.2 255.255.255.252', 'no shut']);
  cfg(st, 'R3', ['int g0/0', 'ip add 10.0.13.2 255.255.255.252', 'no shut']);
  assert.match(run(st, 'R1', ['show ip route static']).out, /S\s+2\.2\.2\.0 \[1\/0\] via 10\.0\.12\.2/);
  cfg(st, 'R1', ['int g0/0', 'shutdown']);
  const after = run(st, 'R1', ['show ip route']).out;
  assert.match(after, /S\s+2\.2\.2\.0 \[5\/0\] via 10\.0\.13\.2/);
  assert.match(after, /Gateway of last resort is not set/);
  // a static whose next hop is not reachable is not installed
  cfg(st, 'R1', ['ip route 9.9.9.0 255.255.255.0 172.16.0.1']);
  assert.doesNotMatch(run(st, 'R1', ['show ip route']).out, /9\.9\.9\.0/);
  assert.match(cfg(st, 'R1', ['ip route 9.9.9.1 255.255.255.0 10.0.13.2']), /%Inconsistent address and mask/);
});

test('link state logs reach the peer console; startup-config is saved by copy run start', () => {
  const st = lab([['SW1', 'switch'], ['R1', 'router']], [['SW1', 'GigabitEthernet0/1', 'R1', 'GigabitEthernet0/0']]);
  const s = newSession('R1', 'priv');
  execLine(st, s, 'conf t');
  execLine(st, s, 'int g0/0');
  const r = execLine(st, s, 'no shutdown');
  assert.match(r.out, /%LINK-3-UPDOWN: Interface GigabitEthernet0\/0, changed state to up/);
  assert.match(r.logs.SW1.join('\n'), /%LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0\/1, changed state to up/);
  assert.match(run(st, 'R1', ['show startup-config']).out, /startup-config is not present/);
  assert.match(run(st, 'R1', ['copy running-config startup-config']).out, /\[OK\]/);
  assert.match(run(st, 'R1', ['show startup-config']).out, /^interface GigabitEthernet0\/0$/m);
  assert.match(run(st, 'R1', ['show running-config | include ^interface']).out, /^interface GigabitEthernet0\/0\ninterface GigabitEthernet0\/1/m);
});

test('spanning tree: root election, port roles, cost tuning and loop-free forwarding', () => {
  const st = buildLab(simDefs().get('stp-triangle')!);
  const bridges = ['SW1', 'SW2', 'SW3'].map((n) => ({ n, root: /This bridge is the root/.test(run(st, n, ['show spanning-tree vlan 10']).out) }));
  assert.equal(bridges.filter((b) => b.root).length, 1, 'exactly one root');
  const blocked = () => ['SW1', 'SW2', 'SW3'].flatMap((n) => (run(st, n, ['show spanning-tree vlan 10']).out.match(/^\S+\s+Altn BLK/gm) ?? []).map((l) => `${n} ${l.split(/\s+/)[0]}`));
  assert.equal(blocked().length, 1, 'one blocked port in a triangle');
  cfg(st, 'SW1', ['spanning-tree vlan 10 root primary']);
  assert.match(run(st, 'SW1', ['show spanning-tree vlan 10']).out, /Priority    24586  \(priority 24576 sys-id-ext 10\)/);
  assert.equal(blocked().length, 1);
  assert.ok(blocked()[0].endsWith('Gi0/2'), 'with SW1 as root the SW2-SW3 link blocks');
  assert.match(cfg(st, 'SW2', ['spanning-tree vlan 10 priority 1000']), /increments of 4096/);
  // traffic still flows (and does not loop)
  assert.match(run(st, 'PC1', ['ping 192.168.10.12']).out, /Received = 4/);
  // shutting the SW1-SW3 link makes the blocked port forward
  cfg(st, 'SW1', ['int g0/2', 'shutdown']);
  assert.equal(blocked().length, 0);
  assert.match(run(st, 'PC1', ['ping 192.168.10.12']).out, /Received = 4/);
});

test('BPDU guard err-disables a port that hears a switch, and shutdown/no shutdown recovers it', () => {
  const st = buildLab(simDefs().get('stp-triangle')!);
  const s = newSession('SW2', 'priv');
  for (const l of ['conf t', 'int g0/2']) execLine(st, s, l);
  const r = execLine(st, s, 'spanning-tree bpduguard enable');
  assert.match(r.out, /%SPANTREE-2-BLOCK_BPDUGUARD: Received BPDU on port GigabitEthernet0\/2/);
  assert.match(r.out, /%PM-4-ERR_DISABLE: bpduguard error detected on Gi0\/2/);
  assert.match(r.logs.SW3.join('\n'), /Line protocol on Interface GigabitEthernet0\/2, changed state to down/);
  assert.match(run(st, 'SW2', ['show interfaces status err-disabled']).out, /^Gi0\/2\s+err-disabled/m);
  assert.match(run(st, 'SW2', ['show interfaces g0/2']).out, /is down, line protocol is down \(err-disabled\)/);
  cfg(st, 'SW2', ['int g0/2', 'no spanning-tree bpduguard enable', 'shutdown', 'no shutdown']);
  assert.match(run(st, 'SW2', ['show interfaces g0/2']).out, /is up, line protocol is up/);
});

test('EtherChannel: which modes bundle, protocol mixing is refused, mismatched members are suspended', () => {
  const pairs: [string, string, boolean][] = [
    ['active', 'passive', true], ['passive', 'passive', false], ['desirable', 'auto', true], ['auto', 'auto', false], ['on', 'on', true], ['on', 'active', false], ['active', 'desirable', false],
  ];
  for (const [a, b, ok] of pairs) {
    const st = buildLab(simDefs().get('ec-lab')!);
    cfg(st, 'SW1', ['int range g0/1 - 2', `channel-group 1 mode ${a}`]);
    cfg(st, 'SW2', ['int range g0/1 - 2', `channel-group 1 mode ${b}`]);
    assert.equal(/Gi0\/1\(P\)\s+Gi0\/2\(P\)/.test(run(st, 'SW1', ['show etherchannel summary']).out), ok, `${a} + ${b}`);
  }
  const st = buildLab(simDefs().get('ec-lab')!);
  cfg(st, 'SW1', ['int g0/1', 'channel-group 1 mode active']);
  assert.match(cfg(st, 'SW1', ['int g0/2', 'channel-group 1 mode desirable']), /Invalid etherchnl mode/);
  cfg(st, 'SW1', ['int g0/2', 'channel-group 1 mode active']);
  cfg(st, 'SW2', ['int range g0/1 - 2', 'channel-group 1 mode active']);
  cfg(st, 'SW2', ['int g0/2', 'switchport access vlan 10']);
  assert.match(run(st, 'SW2', ['show etherchannel summary']).out, /Gi0\/1\(P\)\s+Gi0\/2\(s\)/);
  // the port-channel trunks, MACs are learned on Po1, and spanning tree sees one link
  cfg(st, 'SW2', ['int g0/2', 'no switchport access vlan']);
  cfg(st, 'SW1', ['int po1', 'switchport mode trunk']);
  assert.match(run(st, 'PC1', ['ping 192.168.10.12']).out, /Received = 4/);
  assert.match(run(st, 'SW1', ['show mac address-table dynamic']).out, /DYNAMIC\s+Po1$/m);
  assert.match(run(st, 'SW1', ['show spanning-tree']).out, /^Po1\s+Desg|^Po1\s+Root/m);
});

test('CDP and LLDP neighbours, and the CDP native VLAN mismatch warning', () => {
  const st = buildLab(simDefs().get('sw-trunk')!);
  assert.match(run(st, 'SW1', ['show cdp neighbors']).out, /^SW2\s+Gig 0\/1\s+\d+\s+S I\s+WS-C2960-\s+Gig 0\/1$/m);
  assert.match(run(st, 'SW1', ['show lldp neighbors']).out, /% LLDP is not enabled/);
  cfg(st, 'SW1', ['lldp run']);
  assert.match(run(st, 'SW1', ['show lldp neighbors']).out, /Total entries displayed: 0/);
  cfg(st, 'SW2', ['lldp run']);
  assert.match(run(st, 'SW1', ['show lldp neighbors']).out, /^SW2\s+Gi0\/1\s+120\s+B\s+Gi0\/1$/m);
  cfg(st, 'SW1', ['int g0/1', 'switchport mode trunk']);
  cfg(st, 'SW2', ['int g0/1', 'switchport mode trunk']);
  const s = newSession('SW1', 'priv');
  for (const l of ['conf t', 'int g0/1']) execLine(st, s, l);
  const r = execLine(st, s, 'switchport trunk native vlan 99');
  assert.match(r.out, /%CDP-4-NATIVE_VLAN_MISMATCH: Native VLAN mismatch discovered on GigabitEthernet0\/1 \(99\), with SW2 GigabitEthernet0\/1 \(1\)\./);
  assert.match(r.logs.SW2.join(''), /NATIVE_VLAN_MISMATCH/);
  // logged once, not on every command
  assert.doesNotMatch(execLine(st, s, 'description uplink').out, /NATIVE_VLAN_MISMATCH/);
  cfg(st, 'SW1', ['no cdp run']);
  assert.match(run(st, 'SW1', ['show cdp neighbors']).out, /% CDP is not enabled/);
});

// Every lab definition must build, and every simulator lab item's checks must fail on the fresh lab and pass after the model answer.
const SOLUTIONS: Record<string, [string, string[]][]> = {
  'ch04-access/sim1': [['SW1', ['conf t', 'vlan 10', 'name SALES', 'vlan 20', 'name HR', 'end']]],
  'ch04-access/sim2': [['SW1', ['conf t', 'int range fa0/1 - 2', 'sw mode access', 'sw access vlan 10', 'int range fa0/3 - 4', 'sw mode access', 'sw access vlan 20', 'end']]],
  'ch04-access/sim3': [],
  'ch04-access/sim4': [['SW1', ['conf t', 'int vlan 10', 'ip address 192.168.1.2 255.255.255.0', 'no shut', 'exit', 'ip default-gateway 192.168.1.1', 'end']]],
  'ch04-trunks/sim1': [['SW1', ['conf t', 'int g0/1', 'switchport mode trunk', 'end']], ['SW2', ['conf t', 'int g0/1', 'switchport mode trunk', 'end']]],
  'ch04-trunks/sim2': [],
  'ch04-trunks/sim3': [['SW1', ['conf t', 'int g0/1', 'sw trunk allowed vlan 10,20,99', 'end']], ['SW2', ['conf t', 'int g0/1', 'sw trunk allowed vlan 10,20,99', 'end']]],
  'ch04-trunks/sim4': [['SW1', ['conf t', 'vlan 99', 'name NATIVE', 'int g0/1', 'sw trunk native vlan 99', 'end']], ['SW2', ['conf t', 'vlan 99', 'name NATIVE', 'int g0/1', 'sw trunk native vlan 99', 'end']]],
  'ch04-trunks/sim5': [['SW1', ['conf t', 'int g0/1', 'sw nonegotiate', 'end']], ['SW2', ['conf t', 'int g0/1', 'sw nonegotiate', 'end']]],
  'ch04-trunks/sim6': [['SW2', ['conf t', 'int g0/1', 'sw mode trunk', 'end']], ['SW1', ['conf t', 'int g0/1', 'sw trunk allowed vlan add 20', 'end']]],
  'ch04-intervlan/sim1': [['SW1', ['conf t', 'int g0/1', 'switchport mode trunk', 'end']]],
  'ch04-intervlan/sim2': [['R1', ['conf t', 'int g0/0', 'no shut', 'int g0/0.10', 'encapsulation dot1Q 10', 'ip address 192.168.10.1 255.255.255.0', 'int g0/0.20', 'encapsulation dot1Q 20', 'ip address 192.168.20.1 255.255.255.0', 'end']]],
  'ch04-intervlan/sim3': [['PC1', ['ping 192.168.20.12']]],
  'ch04-intervlan/sim4': [['SW1', ['conf t', 'vlan 99', 'int g0/1', 'switchport trunk native vlan 99', 'end']], ['R1', ['conf t', 'int g0/0.99', 'encapsulation dot1Q 99 native', 'ip address 192.168.99.1 255.255.255.0', 'end']]],
  'ch04-intervlan/sim5': [['DSW1', ['conf t', 'ip routing', 'int vlan 10', 'ip address 192.168.10.1 255.255.255.0', 'int vlan 20', 'ip address 192.168.20.1 255.255.255.0', 'end']]],
  'ch04-etherchannel/sim1': [['SW1', ['conf t', 'int range g0/1 - 2', 'channel-group 1 mode active', 'end']], ['SW2', ['conf t', 'int range g0/1 - 2', 'channel-group 1 mode passive', 'end']]],
  'ch04-etherchannel/sim2': [['SW1', ['conf t', 'int po1', 'switchport mode trunk', 'end']], ['SW2', ['conf t', 'int po1', 'switchport mode trunk', 'end']]],
  'ch04-etherchannel/sim3': [],
  'ch04-etherchannel/sim4': [['SW1', ['conf t', 'lldp run', 'end']], ['SW2', ['conf t', 'lldp run', 'end']]],
  'ch04-etherchannel/sim5': [['SW1', ['conf t', 'int fa0/1', 'no cdp enable', 'end']]],
  'ch04-etherchannel/sim6': [['SW1', ['conf t', 'int range g0/1 - 2', 'channel-group 1 mode active', 'end']], ['SW2', ['conf t', 'int g0/2', 'switchport mode trunk', 'end']]],
  'ch05-election/sim1': [['SW1', ['conf t', 'spanning-tree vlan 10,20 root primary', 'end']]],
  'ch05-election/sim2': [['SW2', ['conf t', 'spanning-tree vlan 10,20 root secondary', 'end']]],
  'ch05-election/sim3': [['SW3', ['conf t', 'int g0/1', 'spanning-tree vlan 10 cost 1', 'end']]],
  'ch05-rstp/sim1': [['SW1', ['conf t', 'spanning-tree mode rapid-pvst', 'end']], ['SW2', ['conf t', 'spanning-tree mode rapid-pvst', 'end']], ['SW3', ['conf t', 'spanning-tree mode rapid-pvst', 'end']]],
  'ch05-rstp/sim2': [['SW2', ['conf t', 'int fa0/1', 'spanning-tree portfast', 'end']], ['SW3', ['conf t', 'int fa0/1', 'spanning-tree portfast', 'end']]],
  'ch05-edge/sim1': [['SW2', ['conf t', 'int fa0/1', 'spanning-tree portfast', 'spanning-tree bpduguard enable', 'end']], ['SW3', ['conf t', 'int fa0/1', 'spanning-tree portfast', 'spanning-tree bpduguard enable', 'end']]],
  'ch05-edge/sim2': ['SW1', 'SW2', 'SW3'].map((sw) => [sw, ['conf t', 'spanning-tree portfast default', 'spanning-tree portfast bpduguard default', 'end']] as [string, string[]]),
  'ch05-edge/sim3': [['SW1', ['conf t', 'int range g0/1 - 2', 'spanning-tree guard root', 'end']], ['SW3', ['conf t', 'spanning-tree vlan 10 priority 0', 'end']]],
  'ch05-edge/sim4': [['SW3', ['conf t', 'int g0/2', 'no spanning-tree bpduguard enable', 'shutdown', 'no shutdown', 'end']]],
  'ch04-intervlan/sim6': [['DSW1', ['conf t', 'int g0/1', 'no switchport', 'ip address 10.0.0.1 255.255.255.252', 'exit', 'ip route 0.0.0.0 0.0.0.0 10.0.0.2', 'end']], ['R1', ['conf t', 'ip route 192.168.0.0 255.255.224.0 10.0.0.1', 'end']], ['PC1', ['ping 8.8.8.8']]],
};

test('every simulator lab builds from its definition', () => {
  assert.ok(simDefs().size >= 5);
  for (const def of simDefs().values()) buildLab(def);
});

test('simulator lab items: checks fail before and pass after the model answer', () => {
  const course = loadCourse('ccna')!;
  const labs = new Map<string, SimState>();
  let n = 0;
  for (const ch of course.chapters) {
    for (const m of ch.modules) {
      for (const it of m.items) {
        if (it.type !== 'lab') continue;
        const labId = it.lab ?? m.lab!;
        if (!simDefs().has(labId)) continue;
        n++;
        const sol = SOLUTIONS[it.id];
        assert.ok(sol, `${it.id}: add a model answer to SOLUTIONS`);
        if (!labs.has(labId)) labs.set(labId, buildLab(simDefs().get(labId)!));
        const st = labs.get(labId)!;
        const results = () =>
          it.checks!.map((c) => {
            const out = run(st, c.node, [c.command]).out;
            const hit = new RegExp(c.expect, 'm').test(out);
            return { label: c.label, ok: c.absent ? !hit : hit, out };
          });
        if (sol.length && !sol.every(([dev]) => st.devices[dev].kind === 'host')) {
          assert.ok(results().some((r) => !r.ok), `${it.id}: all checks already pass before the answer`);
        }
        for (const [dev, lines] of sol) run(st, dev, lines);
        for (const r of results()) assert.ok(r.ok, `${it.id}: "${r.label}" failed after the model answer:\n${r.out}`);
      }
    }
  }
  assert.equal(n, Object.keys(SOLUTIONS).length);
});
