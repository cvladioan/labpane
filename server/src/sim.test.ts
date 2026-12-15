// Behaviour tests for Labpane's IOS simulator: parser, switching, DTP, routing, and every simulator lab item.
process.env.LABPANE_DATA ??= `/tmp/labpane-simtest-${process.pid}`;
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newDevice, type SimState, type DeviceKind } from './sim/model.js';
import { execLine, newSession, help, complete, prompt, type Session } from './sim/cli.js';
import { buildLab, execForCheck, simDefs } from './sim/labs.js';
import { loadCourse } from './practice/course.js';
import { fmt6, linkLocalOf, parse6, withEui } from './sim/v6.js';
import { deviceId, serialOf } from './sim/apps.js';
import { SOLUTIONS_GAPS } from './sim-solutions-v2.js';
import { SOLUTIONS_WARMUP } from './sim-solutions-warmup.js';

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
test('port security: sticky learning, violation modes, err-disable and recovery', () => {
  const st = lab([['SW1', 'switch'], ['R1', 'router'], ['PC1', 'host'], ['PC2', 'host']], [['R1', 'GigabitEthernet0/0', 'SW1', 'GigabitEthernet0/1'], ['PC1', 'eth0', 'SW1', 'FastEthernet0/1'], ['PC2', 'eth0', 'SW1', 'FastEthernet0/2']]);
  st.devices.PC1.host = { ip: '192.168.1.11', mask: '255.255.255.0', gw: '192.168.1.1' };
  st.devices.PC2.host = { ip: '192.168.1.12', mask: '255.255.255.0', gw: '192.168.1.1' };
  cfg(st, 'R1', ['int g0/0', 'ip address 192.168.1.1 255.255.255.0', 'no shut']);
  // a dynamic port refuses port security
  assert.match(cfg(st, 'SW1', ['int fa0/1', 'switchport port-security']), /Command rejected: FastEthernet0\/1 is a dynamic port\./);
  cfg(st, 'SW1', ['int fa0/1', 'sw mode access', 'sw port-security', 'sw port-security mac-address sticky', 'int fa0/2', 'sw mode access', 'sw port-security', 'sw port-security violation protect']);
  assert.match(run(st, 'PC1', ['ping 192.168.1.1']).out, /Reply from 192\.168\.1\.1: bytes/);
  const mac1 = st.devices.PC1.ifaces[0].mac;
  assert.match(run(st, 'SW1', ['show running-config interface fa0/1']).out, new RegExp(`switchport port-security mac-address sticky ${mac1.replace(/\./g, '\\.')}`));
  assert.match(run(st, 'SW1', ['show mac address-table']).out, new RegExp(`${mac1.replace(/\./g, '\\.')}\\s+STATIC\\s+Fa0/1`));
  // protect: frames dropped silently, port stays up, no log
  run(st, 'PC2', ['ping 192.168.1.1 -n 1']);
  const r = execLine(st, newSession('PC2', 'priv'), 'macaddress 0000.0000.0bad');
  assert.match(r.out, /0000\.0000\.0bad/);
  const p2 = execLine(st, newSession('PC2', 'priv'), 'ping 192.168.1.1 -n 2');
  assert.doesNotMatch(p2.out, /Reply from 192\.168\.1\.1: bytes/);
  assert.equal(p2.logs.SW1, undefined);
  assert.match(run(st, 'SW1', ['show port-security interface fa0/2']).out, /Port Status\s+: Secure-up[\s\S]*Security Violation Count\s+: [1-9]/);
  // shutdown (default): a new MAC err-disables the port and logs it on SW1
  run(st, 'PC1', ['macaddress 0000.0000.0bee']);
  const t0 = Date.now();
  const v = execLine(st, newSession('PC1', 'priv'), 'ping 192.168.1.1 -n 1', t0);
  assert.match(v.logs.SW1.join('\n'), /PSECURE_VIOLATION[\s\S]*%PM-4-ERR_DISABLE: psecure-violation error detected on Fa0\/1/);
  assert.match(run(st, 'SW1', ['show interfaces status err-disabled']).out, /^Fa0\/1\s+err-disabled/m);
  // errdisable recovery brings it back after the interval
  cfg(st, 'SW1', ['errdisable recovery cause psecure-violation', 'errdisable recovery interval 30']);
  assert.match(execLine(st, newSession('SW1', 'priv'), 'show errdisable recovery', t0 + 1000).out, /^Fa0\/1\s+psecure-violation\s+29$/m);
  const back = execLine(st, newSession('SW1', 'priv'), 'show clock', t0 + 31_000);
  assert.match(back.out, /%PM-4-ERR_RECOVER: Attempting to recover from psecure-violation err-disable state on Fa0\/1[\s\S]*FastEthernet0\/1, changed state to up/);
  // the intruder is still there: the next frame trips it again
  const again = execLine(st, newSession('PC1', 'priv'), 'ping 192.168.1.1 -n 1', t0 + 32_000);
  assert.match(again.logs.SW1.join('\n'), /ERR_DISABLE/);
  // maximum cannot drop below what is already secured
  cfg(st, 'SW1', ['int fa0/3', 'sw mode access', 'sw port-security maximum 2', 'sw port-security mac-address 0000.0000.0001', 'sw port-security mac-address 0000.0000.0002']);
  assert.match(cfg(st, 'SW1', ['int fa0/3', 'sw port-security maximum 1']), /Maximum is less than number of currently secured mac-addresses/);
  assert.match(cfg(st, 'SW1', ['int fa0/3', 'sw port-security mac-address 0000.0000.0003']), /has reached maximum limit/);
});

test('ACLs: parsing with carets, sequence numbers, implicit deny, direction, counters and vty access-class', () => {
  const st = lab([['R1', 'router'], ['PC1', 'host'], ['SRV', 'host']], [['PC1', 'eth0', 'R1', 'GigabitEthernet0/0'], ['SRV', 'eth0', 'R1', 'GigabitEthernet0/1']]);
  st.devices.PC1.host = { ip: '192.168.1.11', mask: '255.255.255.0', gw: '192.168.1.1' };
  st.devices.SRV.host = { ip: '10.0.0.10', mask: '255.255.255.0', gw: '10.0.0.1', services: [80] };
  cfg(st, 'R1', ['hostname R1', 'int g0/0', 'ip address 192.168.1.1 255.255.255.0', 'no shut', 'int g0/1', 'ip address 10.0.0.1 255.255.255.0', 'no shut']);
  // errors point at the bad word
  const bad = run(st, 'R1', ['conf t', 'access-list 100 permit tcp any host 10.0.0.10 eq 70000']).out;
  assert.equal(bad.split('\n').find((l) => l.includes('^'))!.indexOf('^'), 'R1(config)#access-list 100 permit tcp any host 10.0.0.10 eq '.length);
  assert.match(run(st, 'R1', ['conf t', 'access-list 300 permit any']).out, /Invalid input/);
  assert.match(run(st, 'R1', ['conf t', 'access-list 100 permit any']).out, /Invalid input/); // extended needs a protocol
  // the wildcard clears host bits, like IOS
  cfg(st, 'R1', ['access-list 1 permit 192.168.1.77 0.0.0.255']);
  assert.match(run(st, 'R1', ['show access-lists 1']).out, /10 permit 192\.168\.1\.0, wildcard bits 0\.0\.0\.255/);
  // an applied ACL with only a deny blocks everything (implicit deny); counters count matches
  assert.match(run(st, 'PC1', ['curl 10.0.0.10']).out, /It works/);
  cfg(st, 'R1', ['ip access-list extended WEB', 'deny tcp any host 10.0.0.10 eq 80', 'int g0/0', 'ip access-group WEB in']);
  assert.match(run(st, 'PC1', ['curl 10.0.0.10']).out, /Failed to connect/);
  assert.doesNotMatch(run(st, 'PC1', ['ping 10.0.0.10']).out, /Reply from 10\.0\.0\.10/);
  assert.match(run(st, 'R1', ['show ip access-lists WEB']).out, /10 deny tcp any host 10\.0\.0\.10 eq www \(\d+ match(es)?\)/);
  // insert by sequence number, delete by sequence number
  cfg(st, 'R1', ['ip access-list extended WEB', '5 permit icmp any any', '20 permit ip any any', 'no 10']);
  const sh = run(st, 'R1', ['show access-lists WEB']).out;
  assert.match(sh, /^\s+5 permit icmp any any\n\s+20 permit ip any any/m);
  assert.match(run(st, 'PC1', ['ping 10.0.0.10']).out, /Reply from 10\.0\.0\.10: bytes/);
  // the router's own traffic is not filtered outbound
  cfg(st, 'R1', ['access-list 2 deny any', 'int g0/1', 'ip access-group 2 out']);
  assert.match(run(st, 'R1', ['ping 10.0.0.10']).out, /!!!!/);
  assert.match(run(st, 'PC1', ['ping 10.0.0.10']).out, /Destination host unreachable/);
  cfg(st, 'R1', ['int g0/1', 'no ip access-group 2 out']);
  // running-config: numbered lines, named block, interface lines
  const rc = run(st, 'R1', ['show running-config']).out;
  assert.match(rc, /^access-list 1 permit 192\.168\.1\.0 0\.0\.0\.255$/m);
  assert.match(rc, /^ip access-list extended WEB\n permit icmp any any\n permit ip any any$/m);
  assert.match(rc, /^ ip access-group WEB in$/m);
  // vty access-class decides who may telnet in
  cfg(st, 'R1', ['access-list 5 permit host 10.0.0.10', 'line vty 0 4', 'access-class 5 in', 'password cisco', 'login']);
  assert.match(run(st, 'PC1', ['telnet 192.168.1.1']).out, /Connect failed/);
  assert.match(run(st, 'SRV', ['telnet 10.0.0.1']).out, /accepted the connection/);
  cfg(st, 'R1', ['line vty 0 4', 'transport input ssh']);
  assert.match(run(st, 'SRV', ['telnet 10.0.0.1']).out, /Connect failed/);
  assert.match(run(st, 'R1', ['telnet 10.0.0.10 80']).out, /Trying 10\.0\.0\.10, 80 \.\.\. Open/);
  assert.match(run(st, 'R1', ['telnet 10.0.0.10']).out, /% Connection refused by remote host/);
});

test('DHCP: server, exclusions, relay, option 82, snooping drops a rogue server, DAI', () => {
  const st = lab([['R1', 'router'], ['R2', 'router'], ['SW1', 'switch'], ['PC1', 'host'], ['ROGUE', 'router']],
    [['R1', 'GigabitEthernet0/0', 'R2', 'GigabitEthernet0/1'], ['R2', 'GigabitEthernet0/0', 'SW1', 'GigabitEthernet0/1'], ['PC1', 'eth0', 'SW1', 'FastEthernet0/1'], ['ROGUE', 'GigabitEthernet0/0', 'SW1', 'FastEthernet0/2']]);
  st.devices.PC1.host = { dhcp: true };
  cfg(st, 'R1', ['int g0/0', 'ip address 10.0.0.1 255.255.255.252', 'no shut', 'exit', 'ip route 192.168.20.0 255.255.255.0 10.0.0.2',
    'ip dhcp excluded-address 192.168.20.1 192.168.20.9', 'ip dhcp pool V20', 'network 192.168.20.0 255.255.255.0', 'default-router 192.168.20.1', 'dns-server 10.0.0.1']);
  cfg(st, 'R2', ['int g0/1', 'ip address 10.0.0.2 255.255.255.252', 'no shut', 'int g0/0', 'ip address 192.168.20.1 255.255.255.0', 'no shut']);
  // no server reachable: APIPA
  assert.match(run(st, 'PC1', ['ipconfig /renew']).out, /unable to contact your DHCP server/);
  assert.match(run(st, 'PC1', ['ipconfig']).out, /Autoconfiguration IPv4 Address[ .]*: 169\.254\./);
  // relay: the broadcast becomes a unicast to R1, which picks the pool from giaddr and skips the exclusions
  cfg(st, 'R2', ['int g0/0', 'ip helper-address 10.0.0.1']);
  assert.match(run(st, 'PC1', ['ipconfig /renew']).out, /IPv4 Address[ .]*: 192\.168\.20\.10$[\s\S]*Default Gateway[ .]*: 192\.168\.20\.1$/m);
  assert.match(run(st, 'R1', ['show ip dhcp binding']).out, /^192\.168\.20\.10\s+01/m);
  // a rogue server on the same LAN answers first
  cfg(st, 'ROGUE', ['int g0/0', 'ip address 192.168.20.254 255.255.255.0', 'no shut', 'exit', 'ip dhcp pool EVIL', 'network 192.168.20.0 255.255.255.0', 'default-router 192.168.20.254', 'exit', 'ip dhcp relay information trust-all']);
  assert.match(run(st, 'PC1', ['ipconfig /release', 'ipconfig /renew']).out, /Default Gateway[ .]*: 192\.168\.20\.254$/m);
  // snooping drops the rogue; option 82 with giaddr 0 is then dropped by the relay until trusted
  cfg(st, 'SW1', ['ip dhcp snooping', 'ip dhcp snooping vlan 1', 'int g0/1', 'ip dhcp snooping trust']);
  const r = execLine(st, newSession('PC1', 'priv'), 'ipconfig /renew');
  assert.match(r.out, /unable to contact your DHCP server/);
  assert.match(r.logs.SW1.join('\n'), /DHCP_SNOOPING_UNTRUSTED_PORT: DHCP_SNOOPING drop message on untrusted port, message type: DHCPOFFER/);
  cfg(st, 'R2', ['int g0/0', 'ip dhcp relay information trusted']);
  assert.match(run(st, 'PC1', ['ipconfig /renew']).out, /Default Gateway[ .]*: 192\.168\.20\.1$/m);
  assert.match(run(st, 'SW1', ['show ip dhcp snooping binding']).out, /192\.168\.20\.\d+\s+\d+\s+dhcp-snooping\s+1\s+FastEthernet0\/1/);
  // DAI: the untrusted uplink drops R2's replies until trusted; the static rogue is always dropped
  cfg(st, 'SW1', ['ip arp inspection vlan 1']);
  assert.doesNotMatch(run(st, 'PC1', ['arp -d', 'ping 192.168.20.1']).out, /Reply from 192\.168\.20\.1: bytes/);
  cfg(st, 'SW1', ['int g0/1', 'ip arp inspection trust']);
  assert.match(run(st, 'PC1', ['ping 192.168.20.1']).out, /Reply from 192\.168\.20\.1: bytes/);
  assert.match(run(st, 'ROGUE', ['ping 192.168.20.1']).out, /Success rate is 0 percent/);
  assert.match(run(st, 'SW1', ['show ip arp inspection']).out, /^\s+1\s+\d+\s+[1-9]\d*\s+/m);
  // running-config keeps it all
  const rc = run(st, 'R1', ['show running-config']).out;
  assert.match(rc, /^ip dhcp excluded-address 192\.168\.20\.1 192\.168\.20\.9$\n[\s\S]*^ip dhcp pool V20\n network 192\.168\.20\.0 255\.255\.255\.0\n default-router 192\.168\.20\.1 \n dns-server 10\.0\.0\.1 $/m);
  assert.match(run(st, 'SW1', ['show running-config']).out, /^ip dhcp snooping vlan 1\nip dhcp snooping\nip arp inspection vlan 1$/m);
  // release frees the binding on the server
  run(st, 'PC1', ['ipconfig /release']);
  assert.doesNotMatch(run(st, 'R1', ['show ip dhcp binding']).out, /^192\.168\.20\./m);
});

const labOf = (id: string) => buildLab(simDefs().get(id)!);
const pat = ['int g0/0', 'ip nat inside', 'int g0/1', 'ip nat outside', 'exit', 'access-list 1 permit 192.168.1.0 0.0.0.255'];

test('NAT: PAT, static, pool exhaustion, clear', () => {
  const st = labOf('nat-lab');
  assert.match(run(st, 'PC1', ['ping 8.8.8.8']).out, /Received = 0/);
  cfg(st, 'R1', [...pat, 'ip nat inside source list 1 interface g0/1 overload', 'ip nat inside source static 192.168.1.100 203.0.113.5']);
  assert.match(run(st, 'PC1', ['ping 8.8.8.8 -n 10']).out, /Reply from 8\.8\.8\.8: bytes/);
  assert.match(run(st, 'PC2', ['ping 8.8.8.8 -n 10']).out, /Reply from 8\.8\.8\.8: bytes/);
  const tr = run(st, 'R1', ['show ip nat translations']).out;
  assert.match(tr, /^icmp 198\.51\.100\.1:\d+\s+192\.168\.1\.11:\d+/m);
  assert.match(tr, /^icmp 198\.51\.100\.1:\d+\s+192\.168\.1\.12:\d+/m);
  assert.match(tr, /^--- 203\.0\.113\.5\s+192\.168\.1\.100\s+---/m);
  // static entry works from outside, inside private addresses do not
  assert.match(run(st, 'WEB', ['curl 203.0.113.5']).out, /It works/);
  assert.doesNotMatch(run(st, 'WEB', ['curl 192.168.1.100']).out, /It works/);
  assert.match(run(st, 'R1', ['show ip nat statistics']).out, /^Inside interfaces: \n  GigabitEthernet0\/0$/m);
  // pool with one address and no overload: the second host is refused
  cfg(st, 'R1', ['no ip nat inside source list 1 interface g0/1 overload', 'ip nat pool ONE 203.0.113.2 203.0.113.2 prefix-length 29', 'ip nat inside source list 1 pool ONE']);
  run(st, 'R1', ['clear ip nat translation *']);
  assert.doesNotMatch(run(st, 'R1', ['show ip nat translations']).out, /^icmp/m);
  assert.match(run(st, 'PC1', ['ping 8.8.8.8 -n 10']).out, /Reply from 8\.8\.8\.8: bytes/);
  assert.match(run(st, 'PC2', ['ping 8.8.8.8']).out, /Received = 0/);
  assert.match(run(st, 'R1', ['show ip nat statistics']).out, /total addresses 1, allocated 1 \(100%\), misses [1-9]/);
  assert.match(run(st, 'R1', ['show running-config']).out, /^ip nat pool ONE 203\.0\.113\.2 203\.0\.113\.2 (netmask 255\.255\.255\.248|prefix-length 29)\nip nat inside source list 1 pool ONE$/m);
});

test('HSRP: election, failover, preempt, group mismatch', () => {
  const st = labOf('hsrp-lab');
  cfg(st, 'R1', ['int g0/0', 'standby 1 ip 192.168.1.254', 'standby 1 priority 110']);
  cfg(st, 'R2', ['int g0/0', 'standby 1 ip 192.168.1.254']);
  assert.match(run(st, 'R1', ['show standby brief']).out, /^Gi0\/0\s+1\s+110\s+Active\s+local\s+192\.168\.1\.2\s+192\.168\.1\.254/m);
  assert.match(run(st, 'R2', ['show standby']).out, /Active virtual MAC address is 0000\.0c07\.ac01/);
  assert.match(run(st, 'PC1', ['ping 10.9.9.9 -n 10']).out, /Reply from 10\.9\.9\.9: bytes/);
  assert.match(run(st, 'PC1', ['arp -a']).out, /192\.168\.1\.254\s+00-00-0c-07-ac-01/i);
  // failover: R2 takes over and logs it
  const s1 = newSession('R1', 'config');
  execLine(st, s1, 'interface g0/0');
  const r = execLine(st, s1, 'shutdown');
  assert.match(Object.values(r.logs).flat().join('\n'), /%HSRP-5-STATECHANGE: GigabitEthernet0\/0 Grp 1 state Standby -> Active/);
  assert.match(run(st, 'PC1', ['ping 10.9.9.9 -n 10']).out, /Reply from 10\.9\.9\.9: bytes/);
  // without preempt R1 stays standby when it comes back; with preempt it takes over
  execLine(st, s1, 'no shutdown');
  assert.match(run(st, 'R1', ['show standby brief']).out, /^Gi0\/0\s+1\s+110\s+Standby/m);
  execLine(st, s1, 'standby 1 preempt');
  assert.match(run(st, 'R1', ['show standby brief']).out, /^Gi0\/0\s+1\s+110 P Active/m);
  // group mismatch: two active routers
  const b = labOf('hsrp-broken');
  assert.match(run(b, 'R1', ['show standby brief']).out, /Active\s+local\s+unknown/);
  assert.match(run(b, 'R2', ['show standby brief']).out, /^Gi0\/0\s+2\s+100\s+Active\s+local\s+unknown/m);
});

test('NTP, syslog, SNMP and SSH on the management lab', () => {
  const st = labOf('mgmt-lab');
  assert.match(run(st, 'R1', ['show ntp status']).out, /^Clock is unsynchronized/m);
  cfg(st, 'R1', ['ntp server 10.1.1.2']);
  cfg(st, 'SW1', ['ntp server 192.168.1.1']);
  assert.match(run(st, 'R1', ['show ntp status']).out, /stratum 4, reference is 10\.1\.1\.2/);
  assert.match(run(st, 'SW1', ['show ntp status']).out, /stratum 5, reference is 192\.168\.1\.1/);
  // an unreachable server never syncs
  cfg(st, 'SW1', ['no ntp server 192.168.1.1', 'ntp server 192.168.1.99']);
  assert.match(run(st, 'SW1', ['show ntp status']).out, /^Clock is unsynchronized/m);
  // syslog: trap level filters what reaches the server
  cfg(st, 'R1', ['logging host 192.168.1.50', 'logging trap warnings']);
  assert.doesNotMatch(run(st, 'LOG', ['syslog']).out, /CONFIG_I/);
  cfg(st, 'R1', ['logging trap notifications']);
  assert.match(run(st, 'LOG', ['syslog']).out, /192\.168\.1\.1: .*%SYS-5-CONFIG_I/);
  // SNMP: community, ACL, ro vs rw
  cfg(st, 'R1', ['access-list 10 permit host 192.168.1.10', 'snmp-server community LABRO ro 10', 'snmp-server community LABRW rw', 'snmp-server location Rack 4']);
  assert.match(run(st, 'ADMIN', ['snmpget 192.168.1.1 LABRO sysLocation']).out, /STRING: Rack 4/);
  assert.match(run(st, 'LOG', ['snmpget 192.168.1.1 LABRO sysLocation']).out, /Timeout: No Response/);
  assert.match(run(st, 'ADMIN', ['snmpget 192.168.1.1 wrong sysLocation']).out, /Timeout: No Response/);
  assert.doesNotMatch(run(st, 'ADMIN', ['snmpset 192.168.1.1 LABRO sysLocation Rack 5']).out, /STRING: Rack 5/);
  assert.match(run(st, 'ADMIN', ['snmpset 192.168.1.1 LABRW sysLocation Rack 5']).out, /STRING: Rack 5/);
  assert.match(run(st, 'R1', ['show snmp location']).out, /Rack 5/);
  // SSH needs a key, a user and login local
  assert.doesNotMatch(run(st, 'ADMIN', ['ssh admin@192.168.1.1']).out, /accepted/);
  cfg(st, 'R1', ['ip domain-name lab.local', 'crypto key generate rsa modulus 2048', 'ip ssh version 2', 'username admin secret Lab2026!', 'line vty 0 4', 'login local', 'transport input ssh']);
  assert.match(run(st, 'R1', ['show ip ssh']).out, /^SSH Enabled - version 2\.0/m);
  assert.match(run(st, 'ADMIN', ['ssh admin@192.168.1.1']).out, /as admin: accepted/);
  assert.doesNotMatch(run(st, 'ADMIN', ['ssh bob@192.168.1.1']).out, /accepted/);
  assert.match(run(st, 'ADMIN', ['telnet 192.168.1.1']).out, /Connect failed/);
  assert.match(run(st, 'R1', ['show running-config']).out, /^ip ssh version 2$/m);
});

test('IPv6: formats, EUI-64, SLAAC, ND, static routes, errors', () => {
  assert.equal(fmt6(parse6('2001:0db8:0000:0000:0001:0000:0000:0001')!), '2001:DB8::1:0:0:1');
  assert.equal(fmt6(parse6('fe80::')!), 'FE80::');
  assert.equal(parse6('2001:db8::1::2'), undefined);
  assert.equal(fmt6(linkLocalOf('0050.7966.6801'), true), 'fe80::250:79ff:fe66:6801');
  assert.equal(fmt6(withEui(parse6('2001:db8:1:1::')!, '0c1a.0485.a302')), '2001:DB8:1:1:E1A:4FF:FE85:A302');
  const st = labOf('v6-lab');
  // R1 not routing yet: PC1 has only a link-local address
  assert.doesNotMatch(run(st, 'PC1', ['ipconfig']).out, /IPv6 Address\./);
  cfg(st, 'R1', ['int g0/0', 'ipv6 address 2001:db8:1:1::1/64', 'ipv6 address fe80::1 link-local']);
  assert.match(cfg(st, 'R1', ['int g0/1', 'ipv6 address 2001:db8:1:1::/64 eui-64']), /% 2001:DB8:1:1::\/64 overlaps with GigabitEthernet0\/0/);
  assert.match(cfg(st, 'R1', ['ipv6 route ::/0 fe80::2']), /% Interface has to be specified for a link-local nexthop/);
  assert.match(run(st, 'R1', ['show ipv6 interface g0/0']).out, /Joined group address\(es\):\n    FF02::1\n    FF02::1:FF00:1\n/);
  cfg(st, 'R1', ['ipv6 unicast-routing', 'int g0/1', 'ipv6 address 2001:db8:12::1/64']);
  assert.match(run(st, 'R1', ['show ipv6 interface g0/0']).out, /    FF02::2\n/);
  assert.match(run(st, 'PC1', ['ipconfig']).out, /IPv6 Address[. ]+: 2001:db8:1:1:250:/);
  // static routes both ways, then end-to-end
  cfg(st, 'R1', ['ipv6 route 2001:db8:3:3::/64 g0/1 fe80::2']);
  assert.match(run(st, 'PC1', ['ping 2001:db8:3:3::100']).out, /Received = 0/);
  cfg(st, 'R2', ['int g0/1', 'ipv6 address 2001:db8:12::2/64', 'exit', 'ipv6 route ::/0 2001:db8:12::1']);
  assert.match(run(st, 'PC1', ['ping 2001:db8:3:3::100']).out, /Received = 4/);
  assert.match(run(st, 'R1', ['ping 2001:db8:3:3::100']).out, /!!!!!/);
  assert.match(run(st, 'R1', ['ping 2001:db8:9::9']).out, /% No valid route for destination/);
  assert.match(run(st, 'R1', ['show ipv6 neighbors']).out, /^FE80::2\s+0 [0-9a-f.]+  REACH Gi0\/1$/m);
  assert.match(run(st, 'R2', ['traceroute 2001:db8:1:1::12']).out, /^  1 2001:DB8:12::1 .*\n  2 2001:DB8:1:1::12 /m);
  const rc = run(st, 'R1', ['show running-config']).out;
  assert.match(rc, /^ipv6 unicast-routing$/m);
  assert.match(rc, /^ ipv6 address FE80::1 link-local\n ipv6 address 2001:DB8:1:1::1\/64$/m);
  assert.match(rc, /^ipv6 route 2001:DB8:3:3::\/64 GigabitEthernet0\/1 FE80::2$/m);
  // floating static: a worse distance only takes over when the main route goes away
  cfg(st, 'R1', ['ipv6 route 2001:db8:3:3::/64 2001:db8:12::2 5']);
  assert.match(run(st, 'R1', ['show ipv6 route static']).out, /via FE80::2, GigabitEthernet0\/1/);
  cfg(st, 'R1', ['no ipv6 route 2001:db8:3:3::/64 g0/1 fe80::2']);
  assert.match(run(st, 'R1', ['show ipv6 route static']).out, /^S   2001:DB8:3:3::\/64 \[5\/0\]\n     via 2001:DB8:12::2$/m);
  // routing off: the router stops forwarding and advertising
  cfg(st, 'R1', ['no ipv6 unicast-routing']);
  assert.match(run(st, 'PC2', ['ping 2001:db8:3:3::100']).out, /Received = 0/);
  assert.doesNotMatch(run(st, 'PC1', ['ipconfig']).out, /IPv6 Address\./);
});

test('OSPF: adjacency rules, DR election, SPF, defaults, distance, running-config', () => {
  const st = labOf('ospf-config');
  const ospf = (r: string, lines: string[]) => cfg(st, r, ['router ospf 1', ...lines]);
  ospf('R1', ['network 10.0.0.0 0.255.255.255 area 0', 'network 192.168.1.0 0.0.0.255 area 0', 'passive-interface g0/0']);
  ospf('R2', ['network 10.0.0.0 0.255.255.255 area 0']);
  ospf('R3', ['network 10.0.0.0 0.255.255.255 area 0', 'network 192.168.3.0 0.0.0.255 area 0']);
  assert.match(run(st, 'R1', ['show ip ospf neighbor']).out, /^2\.2\.2\.2\s+1\s+FULL\/(DR|BDR)\s/m);
  // a passive interface forms no neighbour but its network is advertised
  assert.match(run(st, 'R1', ['show ip ospf interface g0/0']).out, /No Hellos \(Passive interface\)/);
  assert.match(run(st, 'R3', ['show ip route ospf']).out, /192\.168\.1\.0\/24 \[110\/2\] via 10\.0\.13\.1/);
  // ECMP to the far link, and its display
  assert.match(run(st, 'R1', ['show ip route ospf']).out, /10\.0\.23\.0 \[110\/2\] via 10\.0\.1[23]\.2, 00:00:15, GigabitEthernet0\/[12]\n {19}\[110\/2\] via/);
  // hello mismatch: the neighbour goes down, with a log on both sides
  const s2 = newSession('R2', 'config');
  execLine(st, s2, 'interface g0/1');
  const r = execLine(st, s2, 'ip ospf hello-interval 5');
  assert.match(r.out + Object.values(r.logs).flat().join('\n'), /Nbr 1\.1\.1\.1 on GigabitEthernet0\/1 from FULL to DOWN/);
  execLine(st, s2, 'no ip ospf hello-interval');
  // an inbound ACL that denies everything also drops OSPF hellos
  cfg(st, 'R1', ['access-list 99 deny any', 'int g0/1', 'ip access-group 99 in']);
  assert.doesNotMatch(run(st, 'R1', ['show ip ospf neighbor']).out, /^2\.2\.2\.2/m);
  cfg(st, 'R1', ['int g0/1', 'no ip access-group 99 in']);
  assert.match(run(st, 'R1', ['show ip ospf neighbor']).out, /^2\.2\.2\.2/m);
  // default-information originate needs a default route unless "always"
  ospf('R3', ['default-information originate']);
  assert.doesNotMatch(run(st, 'R1', ['show ip route']).out, /O\*E2.*via 10\.0\.13\.2/);
  ospf('R3', ['default-information originate always']);
  ospf('R2', ['default-information originate']);
  assert.match(run(st, 'R1', ['show ip route']).out, /^O\*E2  0\.0\.0\.0\/0 \[110\/1\] via 10\.0\.1[23]\.2/m);
  // a static route (distance 1) beats OSPF; a floating static (distance 120) does not
  cfg(st, 'R1', ['ip route 192.168.3.0 255.255.255.0 10.0.12.2 120']);
  assert.match(run(st, 'R1', ['show ip route 192.168.3.0']).out, /Known via "ospf 1"/);
  cfg(st, 'R1', ['int g0/2', 'shutdown']);
  assert.match(run(st, 'R1', ['show ip route 192.168.3.0']).out, /Known via "ospf 1".*\n.*\n  \* 10\.0\.12\.2, from 3\.3\.3\.3/);
  cfg(st, 'R2', ['router ospf 1', 'no network 10.0.0.0 0.255.255.255 area 0']);
  assert.match(run(st, 'R1', ['show ip route 192.168.3.0']).out, /Known via "static", distance 120/);
  cfg(st, 'R2', ['router ospf 1', 'network 10.0.0.0 0.255.255.255 area 0']);
  cfg(st, 'R1', ['int g0/2', 'no shutdown']);
  // area mismatch is logged once and blocks the adjacency
  const s3 = newSession('R3', 'config');
  execLine(st, s3, 'router ospf 1');
  execLine(st, s3, 'no network 10.0.0.0 0.255.255.255 area 0');
  execLine(st, s3, 'network 10.0.23.0 0.0.0.3 area 0');
  const m = execLine(st, s3, 'network 10.0.13.0 0.0.0.3 area 1');
  assert.match(Object.values(m.logs).flat().join('\n') + m.out, /mismatched area ID/);
  assert.doesNotMatch(JSON.stringify(execLine(st, s3, 'no network 192.168.3.0 0.0.0.255 area 0').logs), /mismatched area ID/);
  execLine(st, s3, 'network 192.168.3.0 0.0.0.255 area 1');
  assert.match(run(st, 'R1', ['show ip route']).out, /^O IA  192\.168\.3\.0\/24 \[110\/3\] via 10\.0\.12\.2/m);
  // running-config
  const rc = run(st, 'R1', ['show running-config']).out;
  assert.match(rc, /^router ospf 1\n passive-interface GigabitEthernet0\/0\n network 10\.0\.0\.0 0\.255\.255\.255 area 0\n network 192\.168\.1\.0 0\.0\.0\.255 area 0\n!$/m);
  assert.match(run(st, 'R3', ['show running-config']).out, /^ default-information originate always$/m);
  // DR election: highest priority, then router ID; not pre-emptive; clear ip ospf process
  const dr = labOf('ospf-dr');
  const nb0 = run(dr, 'R1', ['show ip ospf neighbor']).out;
  assert.match(nb0, /^4\.4\.4\.4\s+1\s+FULL\/DR /m);
  assert.match(nb0, /^3\.3\.3\.3\s+1\s+FULL\/BDR /m);
  cfg(dr, 'R1', ['int g0/0', 'ip ospf priority 100']);
  assert.match(run(dr, 'R2', ['show ip ospf neighbor']).out, /^1\.1\.1\.1\s+100\s+2WAY\/DROTHER/m);
  assert.match(run(dr, 'R4', ['clear ip ospf process']).out, /^$/);
  const s4 = newSession('R4', 'priv');
  execLine(dr, s4, 'clear ip ospf process');
  assert.equal(prompt(dr, s4), 'Reset ALL OSPF processes? [no]: ');
  execLine(dr, s4, 'no');
  assert.match(run(dr, 'R2', ['show ip ospf neighbor']).out, /^4\.4\.4\.4\s+1\s+FULL\/DR/m);
  run(dr, 'R4', ['clear ip ospf process', 'yes']);
  const nb = run(dr, 'R2', ['show ip ospf neighbor']).out;
  assert.match(nb, /^3\.3\.3\.3\s+1\s+FULL\/DR/m);
  assert.match(nb, /^1\.1\.1\.1\s+100\s+FULL\/BDR/m);
  // router-id: immediate without neighbours, needs a clear with them
  assert.match(cfg(dr, 'R2', ['router ospf 1', 'router-id 22.22.22.22']), /clear ip ospf process/);
  assert.match(run(dr, 'R2', ['show ip protocols']).out, /Router ID 2\.2\.2\.2/);
  run(dr, 'R2', ['clear ip ospf process', 'yes']);
  assert.match(run(dr, 'R1', ['show ip ospf neighbor']).out, /^22\.22\.22\.22\s/m);
});

const SOLUTIONS: Record<string, [string, string[]][]> = {
  'ch11-sdn/api1': [['PC1', ['curl -k -X POST -u devnet:Labpane1 https://10.10.10.50/api/v1/auth/token']]],
  'ch11-sdn/api2': [['PC1', ['curl -k -H "X-Auth-Token: $TOKEN" https://10.10.10.50/api/v1/network-device']], ['SW2', ['conf t', 'int g0/1', 'description $SERIAL:SW1', 'end']]],
  'ch11-sdn/api3': [['SW2', ['conf t', 'ip default-gateway 192.168.10.1', 'end']]],
  'ch11-data/api4': [['PC1', ['curl -k -H "X-Auth-Token: $TOKEN" https://10.10.10.50/api/v1/network-device/$ID:SW2/vlan']]],
  'ch11-data/api5': [['PC1', [`curl -k -X POST -H "X-Auth-Token: $TOKEN" -H "Content-Type: application/json" -d '{"vlanId": 30, "name": "VOICE"}' https://10.10.10.50/api/v1/network-device/$ID:SW1/vlan`]]],
  'ch11-data/api6': [['PC1', [`curl -k -X POST -H "X-Auth-Token: $TOKEN" -H "Content-Type: application/json" -d '{"vlanId": 40, "name": "CAMERAS"}' https://10.10.10.50/api/v1/network-device/$ID:SW1/vlan`]]],
  'ch11-data/api7': [['PC1', [`curl -k -X PUT -H "X-Auth-Token: $TOKEN" -H "Content-Type: application/json" -d '{"name": "Fa0/5", "description": "UNUSED", "adminStatus": "DOWN"}' https://10.10.10.50/api/v1/network-device/$ID:SW2/interface`]]],
  'ch11-data/api8': [['PC1', ['curl -k -X DELETE -H "X-Auth-Token: $TOKEN" https://10.10.10.50/api/v1/network-device/$ID:SW1/vlan/30']]],
  'ch10-rf/wl1': [],
  'ch10-rf/wl2': [['SW1', ['conf t', 'int g0/1', 'sw mode trunk', 'sw trunk allowed vlan 10,99', 'sw trunk native vlan 99', 'end']]],
  'ch10-security/wl3': [['WLC', ['config interface create staff 10', 'config interface address dynamic-interface staff 10.0.10.5 255.255.255.0 10.0.10.1']]],
  'ch10-security/wl4': [['WLC', ['config wlan create 1 STAFF Staff-WiFi', 'config wlan interface 1 staff', 'config wlan security wpa akm 802.1x disable 1', 'config wlan security wpa akm psk enable 1', 'config wlan security wpa akm psk set-key ascii Sup3rSecret! 1', 'config wlan enable 1']]],
  'ch10-security/wl5': [['WLC', ['config radius auth add 1 10.0.99.50 1812 ascii R4dius!', 'config wlan create 2 CORP Corp', 'config wlan radius_server auth add 2 1', 'config wlan enable 2']]],
  'ch10-security/wl6': [['WLC', ['config wlan disable 1', 'config wlan security wpa wpa2 disable 1', 'config wlan security wpa wpa3 enable 1', 'config wlan security wpa akm psk disable 1', 'config wlan security wpa akm sae enable 1', 'config wlan enable 1']]],
  'ch10-security/wl7': [['SW1', ['conf t', 'int fa0/2', 'sw access vlan 99', 'end']]],
  'ch11-data/an1': [['DEV', ['ansible-inventory --graph', 'ansible switches -m ping']]],
  'ch11-data/an2': [['SW2', ['conf t', 'line vty 0 4', 'transport input ssh', 'end']], ['DEV', ['ansible switches -m ping']]],
  'ch11-data/an3': [['DEV', ["@file vlans.yml\n---\n- name: VLANs on the access switches\n  hosts: switches\n  gather_facts: false\n  tasks:\n    - name: Add the VLANs\n      cisco.ios.ios_vlans:\n        config:\n          - vlan_id: 50\n            name: USERS\n          - vlan_id: 60\n            name: CAMERAS\n        state: merged\n", 'ansible-playbook vlans.yml']]],
  'ch11-data/an4': [['DEV', ['ansible-playbook vlans.yml --check']]],
  'ch11-data/an5': [['DEV', ["@file uplinks.yml\n- name: Describe uplinks\n  hosts: switches\n  gather_facts: false\n  tasks:\n    - name: Uplink description\n      cisco.ios.ios_config:\n        parents: interface GigabitEthernet0/1\n        lines:\n          - description Managed by Ansible\n        save_when: modified\n", 'ansible-playbook uplinks.yml']]],
  'ch11-data/an6': [['DEV', ["@file facts.yml\n- name: Facts\n  hosts: switches\n  gather_facts: false\n  tasks:\n    - cisco.ios.ios_facts:\n    - ansible.builtin.debug:\n        msg: \"{{ inventory_hostname }} runs {{ ansible_net_version }} serial {{ ansible_net_serialnum }}\"\n", 'ansible-playbook facts.yml']]],
  // Python runs in the browser; these model answers make the same requests with curl from DEV.
  'ch11-data/py1': [['DEV', ['curl -k -X POST -u devnet:Labpane1 https://10.10.10.50/api/v1/auth/token', 'curl -k -H "X-Auth-Token: %TOKEN%" https://10.10.10.50/api/v1/network-device']]],
  'ch11-data/py2': [['DEV', ['curl -k -H "X-Auth-Token: %TOKEN%" https://10.10.10.50/api/v1/network-device?hostname=SW1', `curl -k -X POST -H "X-Auth-Token: %TOKEN%" -H "Content-Type: application/json" -d '{"vlanId": 70, "name": "PRINTERS"}' https://10.10.10.50/api/v1/network-device/%SW1_ID%/vlan`]]],
  'ch11-data/py3': [['SW1', ['conf t', 'interface fa0/10', 'description PRINTER', 'switchport mode access', 'switchport access vlan 70', 'end', 'write memory']]],
  'ch10-security/wl8': [['WLC', ['config interface create guest 30', 'config interface address dynamic-interface guest 10.0.30.5 255.255.255.0 10.0.30.1', 'config wlan create 3 GUEST Guest-WiFi', 'config wlan interface 3 guest', 'config wlan broadcast-ssid disable 3', 'config wlan security wpa akm 802.1x disable 3', 'config wlan security wpa akm psk enable 3', 'config wlan security wpa akm psk set-key ascii Welcome2Lab 3', 'config wlan enable 3']]],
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
  'ch09-l2sec/sim1': [['SW1', ['conf t', 'int fa0/1', 'sw port-security', 'sw port-security mac-address sticky', 'end']], ['PC1', ['ping 192.168.10.1']]],
  'ch09-l2sec/sim2': [['SW1', ['conf t', 'int fa0/2', 'switchport port-security', 'switchport port-security maximum 2', 'switchport port-security violation restrict', 'end']]],
  'ch09-l2sec/sim3': [['PC1', ['macaddress 0050.7966.00bb', 'ping 192.168.10.1']]],
  'ch09-l2sec/sim4': [['SW1', ['conf t', 'int fa0/3', 'no switchport port-security mac-address 0050.7966.00aa', 'switchport port-security mac-address 0050.7966.0003', 'shutdown', 'no shutdown', 'end']]],
  'ch09-l2sec/sim5': [['SW1', ['conf t', 'errdisable recovery cause psecure-violation', 'errdisable recovery interval 30', 'end']]],
  'ch09-l2sec/sim6': [['SW1', ['conf t', 'ip dhcp snooping', 'ip dhcp snooping vlan 10', 'int g0/1', 'ip dhcp snooping trust', 'end']]],
  'ch09-l2sec/sim7': [['SW1', ['conf t', 'no ip dhcp snooping information option', 'end']]],
  'ch09-l2sec/sim8': [['SW1', ['conf t', 'ip arp inspection vlan 10', 'int g0/1', 'ip arp inspection trust', 'end']]],
  'ch09-l2sec/sim9': [],
  'ch09-acl/sim1': [['R1', ['conf t', 'access-list 10 deny host 192.168.10.11', 'access-list 10 permit any', 'int g0/2', 'ip access-group 10 out', 'end']]],
  'ch09-acl/sim2': [['R1', ['conf t', 'ip access-list extended NO-WEB', 'deny tcp 192.168.20.0 0.0.0.255 host 10.0.0.10 eq www', 'permit ip any any', 'int g0/1', 'ip access-group NO-WEB in', 'end']]],
  'ch09-acl/sim3': [['R1', ['conf t', 'ip access-list standard 10', '15 deny host 192.168.10.12', 'end']]],
  'ch09-acl/sim4': [['R1', ['conf t', 'no access-list 100', 'access-list 100 deny tcp host 192.168.10.11 host 10.0.0.10 eq www', 'access-list 100 permit ip any any', 'end']]],
  'ch09-acl/sim5': [['R1', ['conf t', 'int g0/2', 'no ip access-group 20 in', 'ip access-group 20 out', 'end']]],
  'ch09-access/sim1': [['R1', ['conf t', 'access-list 5 permit 192.168.20.0 0.0.0.255', 'line vty 0 4', 'access-class 5 in', 'password cisco', 'login', 'end']]],
  'ch08-dhcp-dns/sim1': [['R1', ['conf t', 'ip dhcp excluded-address 192.168.10.1 192.168.10.10', 'ip dhcp pool LAN10', 'network 192.168.10.0 255.255.255.0', 'default-router 192.168.10.1', 'dns-server 8.8.8.8', 'end']], ['PC1', ['ipconfig /renew']]],
  'ch08-dhcp-dns/sim2': [['PC2', ['ipconfig /renew']]],
  'ch08-dhcp-dns/sim3': [['R1', ['conf t', 'ip dhcp pool LAN20', 'network 192.168.20.0 255.255.255.0', 'default-router 192.168.20.1', 'end']], ['R2', ['conf t', 'int g0/0', 'ip helper-address 10.0.0.1', 'end']], ['PC3', ['ipconfig /renew']]],
  'ch08-dhcp-dns/sim4': [['R1', ['conf t', 'ip dhcp excluded-address 192.168.20.2 192.168.20.20', 'end', 'clear ip dhcp binding *']], ['PC3', ['ipconfig /renew']]],
  'ch08-nat/sim1': [['R1', ['conf t', 'int g0/0', 'ip nat inside', 'int g0/1', 'ip nat outside', 'exit', 'access-list 1 permit 192.168.1.0 0.0.0.255', 'ip nat inside source list 1 interface g0/1 overload', 'end']], ['PC1', ['ping 8.8.8.8']]],
  'ch08-nat/sim2': [['R1', ['conf t', 'ip nat inside source static 192.168.1.100 203.0.113.5', 'end']]],
  'ch08-nat/sim3': [['R1', ['conf t', 'no ip nat inside source list 1 interface g0/1 overload', 'ip nat pool PUBLIC 203.0.113.2 203.0.113.3 netmask 255.255.255.248', 'ip nat inside source list 1 pool PUBLIC', 'end', 'clear ip nat translation *']], ['PC1', ['ping 8.8.8.8']], ['PC2', ['ping 8.8.8.8']]],
  'ch08-nat/sim4': [['R1', ['conf t', 'int g0/0', 'no ip nat outside', 'ip nat inside', 'int g0/1', 'no ip nat inside', 'ip nat outside', 'exit', 'no access-list 1', 'access-list 1 permit 192.168.1.0 0.0.0.255', 'end']], ['PC1', ['ping 8.8.8.8']]],
  'ch08-fhrp/sim1': [['R1', ['conf t', 'int g0/0', 'standby 1 ip 192.168.1.254', 'standby 1 priority 110', 'standby 1 preempt', 'end']], ['R2', ['conf t', 'int g0/0', 'standby 1 ip 192.168.1.254', 'end']]],
  'ch08-fhrp/sim2': [['R1', ['conf t', 'interface range g0/0 - 1', 'shutdown', 'end']]],
  'ch08-fhrp/sim3': [['R1', ['conf t', 'interface range g0/0 - 1', 'no shutdown', 'end']]],
  'ch08-fhrp/sim4': [['R2', ['conf t', 'int g0/0', 'no standby 2 ip', 'standby 1 ip 192.168.1.254', 'end']]],
  'ch08-fhrp/sim5': [['R1', ['conf t', 'int g0/0', 'shutdown', 'no shutdown', 'standby 1 preempt', 'end']]],
  'ch08-ops/sim1': [['R1', ['conf t', 'ntp server 10.1.1.2', 'end']]],
  'ch08-ops/sim2': [['SW1', ['conf t', 'ntp server 192.168.1.1', 'end']]],
  'ch08-ops/sim3': [['R1', ['conf t', 'logging host 192.168.1.50', 'logging trap notifications', 'end']]],
  'ch08-ops/sim4': [['R1', ['conf t', 'access-list 10 permit host 192.168.1.10', 'snmp-server community LABRO ro 10', 'snmp-server location Rack 4', 'end']]],
  'ch09-access/sim2': [['R1', ['conf t', 'ip domain-name lab.local', 'crypto key generate rsa modulus 2048', 'ip ssh version 2', 'username admin secret Lab2026!', 'line vty 0 4', 'login local', 'transport input ssh', 'end']]],
  'ch03-format/sim1': [['R1', ['conf t', 'int g0/0', 'ipv6 address 2001:db8:1:1::1/64', 'ipv6 address fe80::1 link-local', 'end']]],
  'ch03-types/sim1': [['R1', ['conf t', 'int g0/1', 'ipv6 enable', 'end']]],
  'ch03-slaac/sim1': [['R1', ['conf t', 'ipv6 unicast-routing', 'end']]],
  'ch03-slaac/sim2': [['R1', ['conf t', 'int g0/1', 'ipv6 address 2001:db8:12::/64 eui-64', 'end']]],
  'ch03-slaac/sim3': [['R2', ['conf t', 'int g0/1', 'ipv6 address autoconfig default', 'end']]],
  'ch03-slaac/sim4': [['R1', ['conf t', 'ipv6 unicast-routing', 'end']]],
  'ch06-static/sim1': [['R1', ['conf t', 'ipv6 route 2001:db8:3:3::/64 g0/1 fe80::2', 'end']]],
  'ch06-static/sim2': [['R2', ['conf t', 'no ipv6 route 2001:db8:1:2::/64 2001:db8:12::1', 'ipv6 route 2001:db8:1:1::/64 2001:db8:12::1', 'end']]],
  'ch06-tools/sim1': [['PC1', ['tracert 2001:db8:3:3::100']]],
  'ch07-concepts/sim1': [],
  'ch07-concepts/sim2': [['R1', ['conf t', 'int g0/2', 'ip ospf cost 10', 'end']]],
  'ch07-concepts/sim3': [['R1', ['conf t', 'int g0/2', 'ip ospf cost 2', 'end']]],
  'ch07-concepts/sim4': ['R1', 'R2', 'R3'].map((r) => [r, ['conf t', 'router ospf 1', 'auto-cost reference-bandwidth 10000', 'end']] as [string, string[]]),
  'ch07-rid-dr/sim1': [['R1', ['conf t', 'router ospf 1', 'router-id 11.11.11.11', 'end', 'clear ip ospf process', 'yes']]],
  'ch07-rid-dr/sim2': [['R1', ['conf t', 'int g0/0', 'ip ospf priority 0', 'end']]],
  'ch07-rid-dr/sim3': [['R2', ['conf t', 'int g0/0', 'ip ospf priority 200', 'end']], ['R4', ['clear ip ospf process', 'yes']], ['R3', ['clear ip ospf process', 'yes']]],
  'ch07-config/sim1': [
    ['R1', ['conf t', 'router ospf 1', 'network 10.0.0.0 0.255.255.255 area 0', 'network 192.168.1.0 0.0.0.255 area 0', 'end']],
    ['R2', ['conf t', 'router ospf 1', 'network 10.0.0.0 0.255.255.255 area 0', 'end']],
    ['R3', ['conf t', 'router ospf 1', 'network 10.0.0.0 0.255.255.255 area 0', 'network 192.168.3.0 0.0.0.255 area 0', 'end']],
  ],
  'ch07-config/sim2': [['R1', ['conf t', 'router ospf 1', 'passive-interface g0/0', 'end']], ['R3', ['conf t', 'router ospf 1', 'passive-interface g0/0', 'end']]],
  'ch07-config/sim3': ['R1', 'R2', 'R3'].map((r) => [r, ['conf t', 'int lo0', 'ip ospf 1 area 0', 'end']] as [string, string[]]),
  'ch07-config/sim4': [['R2', ['conf t', 'router ospf 1', 'default-information originate', 'end']]],
  'ch07-troubleshoot/sim1': [['R3', ['conf t', 'router ospf 1', 'no network 10.0.13.0 0.0.0.3 area 1', 'network 10.0.13.0 0.0.0.3 area 0', 'end']]],
  'ch07-troubleshoot/sim2': [['R2', ['conf t', 'int g0/1', 'no ip ospf hello-interval', 'end']]],
  'ch07-troubleshoot/sim3': [['R2', ['conf t', 'router ospf 1', 'router-id 2.2.2.2', 'end', 'clear ip ospf process', 'yes']]],
  'ch07-troubleshoot/sim4': [['R3', ['conf t', 'router ospf 1', 'network 192.168.3.0 0.0.0.255 area 0', 'end']]],
  // basics, interfaces, addressing
  'ch01-cli/sim1': [['SW1', ['conf t', 'hostname HQ-SW1', 'enable secret Cl4ss!', 'end']]],
  'ch01-cli/sim2': [['SW1', ['conf t', 'line con 0', 'password cisco', 'login', 'exit', 'banner motd #Authorized access only#', 'end']]],
  'ch01-cli/sim3': [['SW1', ['conf t', 'int vlan 1', 'ip address 192.168.1.2 255.255.255.0', 'no shut', 'exit', 'ip default-gateway 192.168.1.1', 'end']]],
  'ch01-cli/sim4': [['SW1', ['conf t', 'username admin secret Adm1n', 'line vty 0 15', 'login local', 'end']]],
  'ch01-cli/sim5': [['SW1', ['conf t', 'service password-encryption', 'end', 'copy running-config startup-config']]],
  'ch01-switching/sim1': [['PC1', ['ping 192.168.1.12']]],
  'ch01-switching/sim2': [['PC1', ['ping 192.168.1.13']]],
  'ch01-switching/sim3': [['SW1', ['clear mac address-table dynamic']]],
  'ch01-arp/sim1': [['PC1', ['arp -d', 'ping 192.168.1.12']]],
  'ch01-arp/sim2': [['PC1', ['ping 172.16.0.10']]],
  'ch01-arp/sim3': [],
  'ch01-interfaces/sim1': [['SW1', ['conf t', 'int fa0/2', 'no shutdown', 'end']]],
  'ch01-interfaces/sim2': [['SW2', ['conf t', 'int g0/1', 'no speed', 'end']]],
  'ch01-interfaces/sim3': [['R1', ['conf t', 'int g0/0', 'no speed', 'no duplex', 'end']]],
  'ch01-interfaces/sim4': [['SW1', ['conf t', 'int g0/1', 'description Uplink to SW2', 'int g0/2', 'description To R1', 'end']]],
  'ch02-troubleshoot/sim1': [['PC1', ['ipconfig 192.168.1.11 255.255.255.0 192.168.1.1']]],
  'ch02-troubleshoot/sim2': [['PC2', ['ipconfig 192.168.1.12 255.255.255.0 192.168.1.1']]],
  'ch02-troubleshoot/sim3': [['R1', ['conf t', 'int g0/1', 'ip address 172.16.0.1 255.255.255.0', 'end']]],
  'ch12-mixed/sim1': [['SW1', ['conf t', 'int fa0/2', 'switchport access vlan 20', 'end']]],
  'ch12-mixed/sim2': [['R1', ['conf t', 'int g0/0.10', 'encapsulation dot1q 10', 'end']]],
  'ch12-mixed/sim3': [['R2', ['conf t', 'router ospf 1', 'no network 10.0.12.0 0.0.0.3 area 1', 'network 10.0.12.0 0.0.0.3 area 0', 'end']]],
  'ch12-mixed/sim4': [['SRV', ['ipconfig 10.2.2.10 255.255.255.0 10.2.2.1']]],
  'ch12-mixed/sim5': [['R2', ['conf t', 'ip access-list extended TO-SRV', 'no 10', 'no 20', '10 permit tcp 192.168.10.0 0.0.0.255 host 10.2.2.10 eq 80', '20 deny tcp 192.168.20.0 0.0.0.255 host 10.2.2.10 eq 80', 'end']]],
  'ch03-format/sim2': [['R1', ['conf t', 'int g0/0', 'ipv6 address 2001:0DB8:0000:000A:0000:0000:0000:0001/64', 'end']]],
  'ch03-format/sim3': [['R1', ['conf t', 'int g0/1', 'ipv6 address 2001:db8:0:b::/64 eui-64', 'end']]],
  'ch03-format/sim4': [], // R1 already met R2 in sim2's ping check
  'ch03-types/sim2': [['R1', ['conf t', 'int g0/2', 'ipv6 enable', 'end']]],
  'ch03-types/sim3': [['R1', ['conf t', 'int range g0/0 - 2', 'ipv6 address fe80::1 link-local', 'end']]],
  'ch03-types/sim4': [['R1', ['conf t', 'int lo0', 'ipv6 address fd00:0:0:1::1/64', 'end']]],
  'ch03-types/sim5': [['R1', ['conf t', 'ipv6 unicast-routing', 'end']]],
  'ch05-election/sim4': [],
  'ch05-rstp/sim3': [],
  'ch05-rstp/sim4': [['SW3', ['conf t', 'int g0/1', 'spanning-tree vlan 20 cost 10', 'end']]],
  'ch06-table/sim1': [],
  'ch06-table/sim2': [['R1', ['conf t', 'ip route 192.168.3.128 255.255.255.128 10.0.12.2', 'end']]],
  'ch06-path/sim1': [],
  'ch06-path/sim2': [],
  'ch06-path/sim3': [],
  'ch06-tools/sim2': [],
  'ch06-tools/sim3': [['R2', ['conf t', 'ip route 10.0.13.0 255.255.255.252 10.0.12.1', 'end']]],
  'ch07-rid-dr/sim4': [['R1', ['conf t', 'router ospf 1', 'no router-id', 'end', 'clear ip ospf process', 'yes']]],
  'ch07-rid-dr/sim5': [['R3', ['conf t', 'int lo1', 'ip address 33.33.33.33 255.255.255.255', 'end', 'clear ip ospf process', 'yes']]],
  'ch09-access/sim3': [['R1', ['conf t', 'line con 0', 'exec-timeout 5 0', 'logging synchronous', 'line vty 0 4', 'exec-timeout 5 0', 'end']]],
  'ch09-access/sim4': [['R1', ['conf t', 'access-list 20 permit host 192.168.1.10', 'line vty 0 4', 'access-class 20 in', 'end']]],
  // OSPFv3
  'ch07-ospfv3/sim1': [],
  'ch07-ospfv3/sim2': [['R1', ['conf t', 'int g0/2', 'ipv6 ospf cost 10', 'end']]],
  'ch07-ospfv3/sim3': [['R1', ['conf t', 'int g0/1', 'ipv6 ospf network point-to-point', 'end']], ['R2', ['conf t', 'int g0/1', 'ipv6 ospf network point-to-point', 'end']]],
  'ch07-ospfv3/sim4': [['R1', ['conf t', 'int g0/1', 'shutdown', 'end']]],
  'ch07-ospfv3/sim5': [
    ['R1', ['conf t', 'ipv6 router ospf 1', 'router-id 1.1.1.1', 'exit', 'int range g0/0 - 2', 'ipv6 ospf 1 area 0', 'end']],
    ['R2', ['conf t', 'ipv6 router ospf 1', 'router-id 2.2.2.2', 'exit', 'int g0/1', 'ipv6 ospf 1 area 0', 'int g0/2', 'ipv6 ospf 1 area 0', 'end']],
  ],
  'ch07-ospfv3/sim6': [['R3', ['conf t', 'ipv6 unicast-routing', 'ipv6 router ospf 1', 'router-id 3.3.3.3', 'exit', 'int g0/0', 'ipv6 ospf 1 area 0', 'int g0/1', 'ipv6 ospf 1 area 0', 'int g0/2', 'ipv6 ospf 1 area 0', 'end']]],
  'ch07-ospfv3/sim7': [['R1', ['conf t', 'ipv6 router ospf 1', 'passive-interface g0/0', 'end']], ['R3', ['conf t', 'ipv6 router ospf 1', 'passive-interface g0/0', 'end']]],
  'ch07-ospfv3/sim8': [['R2', ['conf t', 'ipv6 router ospf 1', 'default-information originate', 'end']]],
  'ch07-ospfv3/sim9': [['R1', ['conf t', 'int g0/2', 'ipv6 ospf 1 area 0', 'end']]],
  'ch07-ospfv3/sim10': [['R2', ['conf t', 'int g0/1', 'no ipv6 ospf hello-interval', 'end']]],
  'ch07-ospfv3/sim11': [['R2', ['conf t', 'ipv6 router ospf 1', 'no passive-interface g0/2', 'end']]],
  'ch07-ospfv3/sim12': [['R3', ['conf t', 'int g0/0', 'ipv6 ospf 1 area 0', 'end']]],
  'ch08-dhcp-dns/dns1': [['R1', ['conf t', 'ip dhcp pool USERS', 'dns-server 10.2.2.53', 'end']], ['PC1', ['ipconfig /renew']]],
  'ch08-dhcp-dns/dns2': [['R1', ['conf t', 'ip domain-lookup', 'ip name-server 10.2.2.53', 'ip host FILES 10.2.2.90', 'end']]],
  'ch08-dhcp-dns/dns3': [['R1', ['conf t', 'ip access-list extended TO-SERVERS', 'permit udp 192.168.10.0 0.0.0.255 host 10.2.2.53 eq domain', 'end']]],
  'ch09-vpn/gre1': [['HQ', ['conf t', 'interface tunnel0', 'ip address 172.16.0.1 255.255.255.252', 'tunnel source g0/1', 'tunnel destination 198.51.100.1', 'end']]],
  'ch09-vpn/gre2': [['BR', ['conf t', 'int tu0', 'ip address 172.16.0.2 255.255.255.252', 'tunnel source g0/1', 'tunnel destination 203.0.113.1', 'end']]],
  'ch09-vpn/gre3': [['HQ', ['conf t', 'ip route 192.168.50.0 255.255.255.0 172.16.0.2', 'end']], ['BR', ['conf t', 'ip route 192.168.10.0 255.255.255.0 172.16.0.1', 'end']]],
  'ch09-vpn/gre4': [
    ['HQ', ['conf t', 'router ospf 1', 'network 172.16.0.0 0.0.0.3 area 0', 'network 192.168.10.0 0.0.0.255 area 0', 'exit', 'no ip route 192.168.50.0 255.255.255.0 172.16.0.2', 'end']],
    ['BR', ['conf t', 'router ospf 1', 'network 172.16.0.0 0.0.0.3 area 0', 'network 192.168.50.0 0.0.0.255 area 0', 'exit', 'no ip route 192.168.10.0 255.255.255.0 172.16.0.1', 'end']],
  ],
  'ch09-vpn/gre5': [['BR', ['conf t', 'interface tunnel0', 'tunnel destination 203.0.113.1', 'end']]],
  'ch09-vpn/gre6': [['HQ', ['conf t', 'ip access-list extended FROM-ISP', 'permit gre host 198.51.100.1 host 203.0.113.1', 'end']]],
  'ch11-ai/ai1': [['R3', ['conf t', 'interface g0/2', 'no ip ospf hello-interval', 'end']]],
  'ch11-ai/ai2': [['R3', ['conf t', 'router ospf 1', 'network 192.168.3.0 0.0.0.255 area 0', 'passive-interface g0/0', 'end']]],
  'ch11-ai/ai3': [],
  ...SOLUTIONS_GAPS,
  ...SOLUTIONS_WARMUP,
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
            const out = execForCheck(st, c.node, c.command).out;
            const hit = new RegExp(c.expect, 'm').test(out);
            return { label: c.label, ok: c.absent ? !hit : hit, out };
          });
        if (sol.length && !sol.every(([dev]) => st.devices[dev].kind === 'host')) {
          assert.ok(results().some((r) => !r.ok), `${it.id}: all checks already pass before the answer`);
        }
        // API answers carry live values: $TOKEN (the newest token), $ID:<dev> and $SERIAL:<dev> from the controller's view
        const fill = (l: string) =>
          l
            .replace('$TOKEN', () => Object.values(st.devices).find((x) => x.host?.api)?.host?.api?.tokens.at(-1) ?? 'none')
            .replace(/\$ID:(\w+)/, (_, n) => deviceId(st.devices[n]))
            .replace(/\$SERIAL:(\w+)/, (_, n) => serialOf(st.devices[n]));
        for (const [dev, lines] of sol) {
          // '@file name\n...' writes a file on an automation host (what the Files view does)
          for (const l of lines.filter((x) => x.startsWith('@file '))) {
            const [head, ...body] = l.split('\n');
            st.devices[dev].host!.dev!.files[head.slice(6)] = body.join('\n');
          }
          run(st, dev, lines.filter((x) => !x.startsWith('@file ')).map(fill));
        }
        for (const r of results()) assert.ok(r.ok, `${it.id}: "${r.label}" failed after the model answer:\n${r.out}`);
      }
    }
  }
  assert.equal(n, Object.keys(SOLUTIONS).length);
});

test('reload brings back the saved configuration and forgets the unsaved; erase empties it', () => {
  const st = lab([['SW1', 'switch']], []);
  const s = newSession('SW1', 'priv');
  for (const l of ['configure terminal', 'hostname S1', 'enable secret cisco', 'username admin secret pass1234', 'vlan 10', 'interface fa0/1', 'switchport access vlan 10', 'end', 'copy running-config startup-config'])
    execLine(st, s, l);
  const saved = execLine(st, s, 'show running-config').out;
  for (const l of ['configure terminal', 'hostname CHANGED', 'end']) execLine(st, s, l);
  assert.match(execLine(st, s, 'reload').out, /Proceed with reload\? \[confirm\]/);
  assert.match(execLine(st, s, '').out, /Press RETURN/);
  assert.equal(s.mode, 'user');
  assert.equal(execLine(st, newSession('SW1', 'priv'), 'show running-config').out, saved);
  execLine(st, s, 'enable');
  execLine(st, s, 'erase startup-config');
  assert.match(execLine(st, s, '').out, /Erase of nvram: complete/);
  assert.match(execLine(st, s, 'show startup-config').out, /not present/);
  execLine(st, s, 'reload');
  execLine(st, s, '');
  assert.match(execLine(st, newSession('SW1', 'priv'), 'show running-config').out, /hostname Switch/);
});

test('everyday commands: voice VLAN, show history, accepted lines kept in running-config, DAI per VLAN', () => {
  const st = lab([['SW1', 'switch'], ['R1', 'router']], []);
  cfg(st, 'SW1', ['interface fa0/2', 'switchport mode access', 'switchport voice vlan 20', 'storm-control broadcast level 20']);
  const sw = run(st, 'SW1', ['show running-config interface fa0/2', 'show interfaces fa0/2 switchport', 'show ip arp inspection vlan 10', 'show history']).out;
  assert.match(sw, / switchport voice vlan 20\n/);
  assert.match(sw, / storm-control broadcast level 20\n/);
  assert.match(sw, /Voice VLAN: 20 \(VLAN0020\)/);
  assert.match(sw, /\s+10\s+Disabled\s+Inactive/);
  assert.match(sw, /show interfaces fa0\/2 switchport\n/);
  const r = cfg(st, 'R1', ['login block-for 60 attempts 3 within 30', 'no ip http server', 'interface g0/0', 'no ip redirects', 'ip mtu 1400']);
  assert.doesNotMatch(r, /% Invalid/);
  const run1 = run(st, 'R1', ['show running-config']).out;
  for (const want of [/^login block-for 60 attempts 3 within 30$/m, /^no ip http server$/m, /^ no ip redirects$/m, /^ ip mtu 1400$/m]) assert.match(run1, want);
  assert.match(run(st, 'R1', ['show login']).out, /If more than 3 login failures occur in 30 seconds/);
  assert.match(run(st, 'R1', ['show users', 'show flash', 'show privilege']).out, /con 0[\s\S]*bytes total[\s\S]*privilege level is 15/);
});

test('PC variables: the API token and device ids are saved for the next curl; set, echo and unset names', () => {
  const st = buildLab(simDefs().get('api-lab')!);
  const pc = (l: string) => run(st, 'PC1', [l]).out;
  assert.match(pc('curl -k -H "X-Auth-Token: $TOKEN" https://10.10.10.50/api/v1/network-device'), /\$TOKEN is not set on this PC/);
  assert.match(pc('curl -k -X POST -u devnet:Labpane1 https://10.10.10.50/api/v1/auth/token'), /Saved on this PC as \$TOKEN/);
  const inv = pc('curl -k -H "X-Auth-Token: $TOKEN" https://10.10.10.50/api/v1/network-device');
  assert.match(inv, /"count": \d/);
  assert.match(inv, /\$SW1_ID/);
  assert.match(pc('curl -k -H "X-Auth-Token: %TOKEN%" https://10.10.10.50/api/v1/network-device/${SW2_ID}/vlan'), /"vlanId"/);
  assert.equal(pc('set SITE=Bucharest'), '');
  assert.match(pc('echo $SITE'), /^Bucharest/);
  assert.match(pc('set'), /SITE=Bucharest[\s\S]*TOKEN=/);
  // single quotes keep $ literally (JSON bodies)
  assert.match(pc(`echo '$SITE'`), /\$SITE/);
});

test('automation host endpoints: files, Python requests and netmiko reach the lab; WLC GUI applies CLI lines', async () => {
  const L = await import('./sim/labs.js');
  assert.ok(L.simDeploy('automation-lab').ok);
  const f = L.devSave('automation-lab', 'DEV', 'x.py', 'print(1)') as { files: { name: string }[] };
  assert.ok(f.files.some((x) => x.name === 'x.py'));
  assert.match(String((L.devSave('automation-lab', 'DEV', '../etc', 'x') as { error: string }).error), /File names/);
  const tok = L.devHttp('automation-lab', 'DEV', { method: 'POST', url: 'https://10.10.10.50/api/v1/auth/token', user: 'devnet:Labpane1' }) as { status: number; body: string };
  assert.equal(tok.status, 200);
  const token = JSON.parse(tok.body).Token;
  const inv = L.devHttp('automation-lab', 'DEV', { method: 'GET', url: 'https://10.10.10.50/api/v1/network-device', headers: { 'X-Auth-Token': token } }) as { status: number; body: string };
  assert.ok(JSON.parse(inv.body).count >= 2);
  assert.match(String((L.devHttp('automation-lab', 'DEV', { method: 'GET', url: 'http://10.10.10.50/api/v1/network-device' }) as { error: string }).error), /refused/);
  const bad = L.devSsh('automation-lab', 'DEV', { host: '10.10.10.2', username: 'admin', password: 'wrong', commands: [] }) as { error: string };
  assert.match(bad.error, /Authentication/);
  const ok = L.devSsh('automation-lab', 'DEV', { host: '10.10.10.2', username: 'admin', password: 'Labpane1', commands: ['vlan 80', 'name TEST'], config: true }) as { output: string };
  assert.ok('output' in ok);
  const sh = L.devSsh('automation-lab', 'DEV', { host: '10.10.10.2', username: 'admin', password: 'Labpane1', commands: ['show vlan brief'] }) as { output: string };
  assert.match(sh.output, /^80\s+TEST/m);
  assert.match(String((L.devSsh('automation-lab', 'DEV', { host: '10.10.10.3', username: 'admin', password: 'Labpane1', commands: [] }) as { error: string }).error), /Timeout|refused/i);

  assert.ok(L.simDeploy('wlc-lab').ok);
  const r1 = L.wlcApply('wlc-lab', 'WLC', ['config wlan create 3 GUEST Guest-WiFi', 'config wlan security wpa akm 802.1x disable 3', 'config wlan security wpa akm psk enable 3', 'config wlan enable 3']) as { error?: string; view: any };
  assert.match(String(r1.error), /PSK but no key/);
  const r2 = L.wlcApply('wlc-lab', 'WLC', ['config wlan security wpa akm psk set-key ascii Welcome2Lab 3', 'config wlan enable 3', 'save config']) as { error?: string; message?: string; view: any };
  assert.equal(r2.error, undefined);
  assert.equal(r2.message, 'Configuration saved.');
  const w3 = r2.view.wlans.find((w: any) => w.id === 3);
  assert.ok(w3.enabled && w3.psk && !w3.dot1x && w3.hasKey && w3.pskKey === '********');
  assert.equal(r2.view.unsaved, false);
  L.simDestroy('automation-lab');
  L.simDestroy('wlc-lab');
});
