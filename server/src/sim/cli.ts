// The simulator's IOS command line: modes, keyword abbreviation, '?', Tab, error messages and show output.
import {
  allowedSet, findIface, formatVlanList, isIp, isMask, lenToMask, maskToLen, network, newIface, parseIfName, parseVlanList,
  shortIf, sortIfaces, broadcastOf, ipToInt, sameNet, intToIp,
  type Device, type Iface, type SimState, type Acl, type PortSecurity, type NatConfig, type AaaConfig,
  newDevice,
} from './model.js';
import { apConsole, apiConsole, curl, varLine, wlcLine, WLC_PROMPT } from './apps.js';
import { devLine, devPrompt } from './ansible.js';
import {
  baseMac, carries, l3Ifaces, lineStatus, tunnelSrcIp, linkUp, logChanges, opMode, peerOf, ping, probe, protoUp, routingTable,
  snapshot, timestamp, vlanExists, type RouteEntry, dnsQuery, l2Ports, physUp, logicalOf, bundleState, members, poOf, channelProto,
  stpVlan, stpForwarding, L2_FIELDS, isSw, type StpBridge, tcpConnect, dhcpRenew, errRecover,
  l3Ifaces6, routingTable6, lookup6, isRouting6, v6On, refreshSlaac, type Route6, negotiate, duplexMismatch,
  udpExchange, lookup, emitLog, spanDst,
} from './net.js';
import { fmt6, isIp6, isLinkLocal, linkLocalOf, norm6, parse6, parsePrefix, net6, inPrefix6, solicited } from './v6.js';
import { aclCheck, addEntry, cfgAce, fmtAce, isExtNumber, isStdNumber, parseAce } from './sec.js';
import { SEVERITY, forwardSyslog, hsrpPeers, hsrpPrio, ntpState, vmacOf, vrrpDownMs, vrrpMac, vrrpPeers, vrrpPrio } from './svc.js';
import { areaStr, cfgOf, chooseRid, clearOspf, ifOf, isPassive as isPassiveIf, ospfIfaces, ospfRouter, type Fam } from './ospf.js';

export type Mode = 'user' | 'priv' | 'config' | 'if' | 'ifrange' | 'subif' | 'vlan' | 'line' | 'nacl-std' | 'nacl-ext' | 'dhcp' | 'router' | 'router6' | 'tacacs' | 'radius' | 'sg-tacacs' | 'sg-radius' | 'raguard';
export interface Session {
  dev: string;
  mode: Mode;
  ifs: string[]; // interfaces being configured
  vlans: number[]; // VLANs being configured
  line?: 'con' | 'vty';
  acl?: string; // named ACL being edited
  pool?: string; // DHCP pool being edited
  confirm?: 'clear-ospf' | 'clear-ospf6' | 'erase' | 'reload' | 'counters'; // waiting for an answer to a [yes/no] or [confirm] question
  hist?: string[]; // commands typed in this session, for show history
  srv?: string; // AAA server being configured (tacacs server / radius server)
  sg?: string; // AAA server group being configured
  pol?: string; // RA guard policy being configured
  copy?: CopyJob; // a copy command waiting for answers
  ask?: string; // the question it is waiting on
}
export interface Result {
  out: string; // text to print after the command (each line ends with \n)
  logs: Record<string, string[]>; // log lines for consoles of other devices
}

export const newSession = (dev: string, mode: Mode = 'user'): Session => ({ dev, mode, ifs: [], vlans: [] });

// ---------- command patterns ----------

type Spec = { t: 'kw'; w: string[]; opt?: boolean } | { t: 'p'; p: string; opt?: boolean };
interface Tok { s: string; at: number }
interface Ctx {
  st: SimState;
  d: Device;
  sess: Session;
  no: boolean;
  v: (string | undefined)[]; // one value per spec: full keyword, parameter text, or undefined (optional left out)
  at: (i: number) => number; // token index of spec i, for '^' errors
  raw: string;
  now: number;
  out: string[];
}
type Kinds = Device['kind'][];
interface Cmd {
  p: string[]; // patterns
  modes: Mode[];
  kinds?: Kinds;
  noP?: string[]; // patterns allowed after "no"
  h: (c: Ctx) => void;
}

class Invalid extends Error {
  constructor(public tok: number) {
    super('invalid');
  }
}

const P: Record<string, { help: string; take: (t: Tok[], i: number, raw: string) => { n: number; v: string } | undefined }> = {
  '<vlan>': { help: '<1-4094>  VLAN ID', take: (t, i) => (/^\d+$/.test(t[i].s) && +t[i].s >= 1 && +t[i].s <= 4094 ? { n: 1, v: String(+t[i].s) } : undefined) },
  '<vlans>': { help: 'WORD  VLAN IDs of the allowed VLANs when this port is in trunking mode', take: (t, i) => (parseVlanList(t[i].s) ? { n: 1, v: t[i].s } : undefined) },
  '<ip>': { help: 'A.B.C.D  IP address', take: (t, i) => (isIp(t[i].s) ? { n: 1, v: t[i].s } : undefined) },
  '<mask>': { help: 'A.B.C.D  IP subnet mask', take: (t, i) => (isIp(t[i].s) ? { n: 1, v: t[i].s } : undefined) },
  '<n>': { help: '<0-4294967295>  Number', take: (t, i) => (/^\d+$/.test(t[i].s) ? { n: 1, v: t[i].s } : undefined) },
  '<ad>': { help: '<1-255>  Distance metric for this route', take: (t, i) => (/^\d+$/.test(t[i].s) && +t[i].s >= 1 && +t[i].s <= 255 ? { n: 1, v: t[i].s } : undefined) },
  '<line#>': { help: '<0-15>  First Line number', take: (t, i) => (/^\d+$/.test(t[i].s) && +t[i].s <= 15 ? { n: 1, v: t[i].s } : undefined) },
  '<word>': { help: 'WORD', take: (t, i) => ({ n: 1, v: t[i].s }) },
  '<ip6>': { help: 'X:X:X:X::X  IPv6 address', take: (t, i) => (isIp6(t[i].s) ? { n: 1, v: norm6(t[i].s)! } : undefined) },
  '<pfx6>': { help: 'X:X:X:X::X/<0-128>  IPv6 prefix', take: (t, i) => (parsePrefix(t[i].s) ? { n: 1, v: t[i].s } : undefined) },
  '<line>': { help: 'LINE', take: (t, i, raw) => ({ n: t.length - i, v: raw.slice(t[i].at).trim() }) },
  '<if>': {
    help: 'Interface name, e.g. GigabitEthernet0/1',
    take: (t, i) => {
      const one = parseIfName(t[i].s);
      if (one) return { n: 1, v: one };
      if (i + 1 < t.length && /^[a-z-]+$/i.test(t[i].s) && /^\d/.test(t[i + 1].s)) {
        const two = parseIfName(t[i].s + t[i + 1].s);
        if (two) return { n: 2, v: two };
      }
      return undefined;
    },
  },
};

function parsePattern(p: string): Spec[] {
  return p.split(' ').map((w) => {
    const opt = w.startsWith('[') && w.endsWith(']');
    if (opt) w = w.slice(1, -1);
    if (w.startsWith('{')) return { t: 'kw', w: w.slice(1, -1).split('|').map((x) => x.toLowerCase()), opt };
    if (w.startsWith('<')) return { t: 'p', p: w, opt };
    return { t: 'kw', w: [w.toLowerCase()], opt };
  });
}

const HELP: Record<string, string> = {
  enable: 'Turn on privileged commands', disable: 'Turn off privileged commands', exit: 'Exit from the EXEC', logout: 'Exit from the EXEC',
  configure: 'Enter configuration mode', terminal: 'Configure from the terminal', copy: 'Copy from one file to another',
  'running-config': 'Current operating configuration', 'startup-config': 'Contents of startup configuration', write: 'Write running configuration to memory',
  memory: 'Write to NV memory', clear: 'Reset functions', 'mac': 'MAC configuration', 'address-table': 'MAC forwarding table', dynamic: 'dynamic entry type',
  'arp-cache': 'Clear the entire ARP cache', ping: 'Send echo messages', traceroute: 'Trace route to destination', show: 'Show running system information',
  vlan: 'VLAN commands', brief: 'VTP all VLAN status in brief', id: 'VTP VLAN status by VLAN id', interfaces: 'Interface status and configuration',
  switchport: 'Set switching mode characteristics', trunk: 'Set trunking mode to TRUNK unconditionally', status: 'Show interface line status',
  ip: 'IP information', interface: 'Select an interface to configure', route: 'IP routing table', arp: 'ARP table', version: 'System hardware and software status',
  hostname: 'Set system\'s network name', routing: 'Enable IP routing', 'default-gateway': 'Specify default gateway (if not routing IP)',
  'domain-lookup': 'Enable IP Domain Name System hostname translation', 'domain-name': 'Define the default domain name', secret: 'Assign the privileged level secret',
  password: 'Assign the terminal connection password', line: 'Configure a terminal line', console: 'Primary terminal line', vty: 'Virtual terminal',
  end: 'Exit from configure mode', do: 'To run exec commands in config mode', no: 'Negate a command or set its defaults', shutdown: 'Shutdown the selected interface',
  description: 'Interface specific description', mode: 'Set trunking mode of the interface', access: 'Set access mode characteristics of the interface',
  native: 'Set trunking native characteristics when interface is in trunking mode', allowed: 'Set allowed VLAN characteristics when interface is in trunking mode',
  add: 'add VLANs to the current list', remove: 'remove VLANs from the current list', except: 'all VLANs except the following', all: 'all VLANs', none: 'no VLANs',
  encapsulation: 'Set encapsulation type for an interface', dot1q: 'IEEE 802.1Q Virtual LAN', nonegotiate: 'Device will not engage in negotiation protocol on this interface',
  address: 'Set the IP address of an interface', name: 'Ascii name of the VLAN', range: 'interface range command', login: 'Enable password checking',
  'logging': 'Modify message logging facilities', synchronous: 'Synchronized message output', 'exec-timeout': 'Set the EXEC timeout', include: 'Include lines that match',
  exclude: 'Exclude lines that match', begin: 'Begin with the line that matches', section: 'Filter a section of output', auto: 'Set trunking mode dynamic negotiation parameter to AUTO',
  desirable: 'Set trunking mode dynamic negotiation parameter to DESIRABLE', speed: 'Configure speed operation.', duplex: 'Configure duplex operation.',
  source: 'specify source address or name', repeat: 'specify repeat count', static: 'Static routes', connected: 'Connected networks', 'service': 'Modify use of network based services',
  'password-encryption': 'Encrypt system passwords', banner: 'Define a login banner', motd: 'Set Message of the Day banner', username: 'Establish User Name Authentication',
  privilege: 'Set user privilege level', transport: 'Define transport protocols for line', input: 'Define which protocols to use when connecting to the terminal server',
  description_: '', clock: 'Display the system clock', history: 'Display the session command history', 'terminal_': '', length: 'Set number of lines on a screen',
  monitor: 'Copy debug output to the current terminal line',
};

// ---------- small helpers ----------

const pad = (s: string | number, n: number) => String(s).padEnd(n);
const padL = (s: string | number, n: number) => String(s).padStart(n);
const vlanName = (v: number) => `VLAN${String(v).padStart(4, '0')}`;
const isSwitch = (d: Device) => d.kind === 'switch' || d.kind === 'l3switch';
const isL2 = (f: Iface) => (f.kind === 'phys' || f.kind === 'po') && f.switchport;
const routes = (d: Device) => d.kind === 'router' || (d.kind === 'l3switch' && d.ipRouting);

function promptOf(d: Device, mode: Mode) {
  const h = d.hostname;
  return {
    user: `${h}>`, priv: `${h}#`, config: `${h}(config)#`, if: `${h}(config-if)#`, ifrange: `${h}(config-if-range)#`,
    subif: `${h}(config-subif)#`, vlan: `${h}(config-vlan)#`, line: `${h}(config-line)#`,
    'nacl-std': `${h}(config-std-nacl)#`, 'nacl-ext': `${h}(config-ext-nacl)#`, dhcp: `${h}(dhcp-config)#`, router: `${h}(config-router)#`, router6: `${h}(config-rtr)#`,
    tacacs: `${h}(config-server-tacacs)#`, radius: `${h}(config-radius-server)#`, 'sg-tacacs': `${h}(config-sg-tacacs+)#`, 'sg-radius': `${h}(config-sg-radius)#`, raguard: `${h}(config-ra-guard)#`,
  }[mode];
}
export const prompt = (st: SimState, s: Session) => {
  const d = st.devices[s.dev];
  if (s.confirm === 'clear-ospf' || s.confirm === 'clear-ospf6') return 'Reset ALL OSPF processes? [no]: ';
  if (s.confirm) return '';
  if (s.ask) return s.ask;
  if (d.host?.wlc) return WLC_PROMPT;
  if (d.host?.dev) return devPrompt(d, d.host.dev);
  return d.kind === 'host' ? `${d.name}>` : promptOf(d, s.mode);
};

function tokenize(line: string): Tok[] {
  const out: Tok[] = [];
  const re = /\S+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) out.push({ s: m[0], at: m.index });
  return out;
}

// ---------- the command table ----------

const EXEC: Mode[] = ['user', 'priv'];
const PRIV: Mode[] = ['priv'];
const CFG: Mode[] = ['config'];
const IFM: Mode[] = ['if', 'ifrange', 'subif'];
const SW: Kinds = ['switch', 'l3switch'];
const L3: Kinds = ['router', 'l3switch'];
const ALLDEV: Kinds = ['switch', 'l3switch', 'router'];

function eachIf(c: Ctx, fn: (f: Iface) => void) {
  for (const n of c.sess.ifs) {
    const f = findIface(c.d, n);
    if (f) fn(f);
  }
}
function needSwitchport(c: Ctx, f: Iface): boolean {
  if (!isL2(f)) {
    throw new Invalid(c.at(0));
  }
  return true;
}

const CMDS: Cmd[] = [
  // --- exec ---
  { p: ['enable'], modes: EXEC, h: (c) => void (c.sess.mode = 'priv') },
  { p: ['disable'], modes: PRIV, h: (c) => void (c.sess.mode = 'user') },
  { p: ['exit', 'logout'], modes: EXEC, h: (c) => void (c.sess.mode = 'user') },
  {
    p: ['configure [terminal]'], modes: PRIV,
    h: (c) => {
      c.sess.mode = 'config';
      c.out.push('Enter configuration commands, one per line.  End with CNTL/Z.');
    },
  },
  {
    p: ['copy running-config startup-config'], modes: PRIV,
    h: (c) => {
      saveStartup(c);
      c.out.push('Destination filename [startup-config]? ', 'Building configuration...', '[OK]');
    },
  },
  {
    p: ['write [memory]'], modes: PRIV,
    h: (c) => {
      saveStartup(c);
      c.out.push('Building configuration...', '[OK]');
    },
  },
  { p: ['clear mac address-table dynamic', 'clear mac address-table'], modes: PRIV, kinds: SW, h: (c) => void (c.d.mac = []) },
  { p: ['clear arp-cache'], modes: PRIV, kinds: ALLDEV, h: (c) => void (c.d.arp = []) },
  { p: ['terminal length <n>', 'terminal monitor', 'terminal no monitor'], modes: EXEC, h: () => {} },
  {
    p: ['ping ipv6 <word>', 'ping ipv6 <word> repeat <n>', 'ping <word>', 'ping <word> repeat <n>', 'ping <word> source <line>', 'ping <word> repeat <n> source <line>', 'ping <word> source <word> repeat <n>'],
    modes: EXEC, kinds: ALLDEV,
    h: (c) => {
      let dst = c.v[1] === 'ipv6' ? c.v[2]! : c.v[1]!;
      if (isIp6(dst)) return pingV6(c, dst);
      if (!isIp(dst)) {
        const ip = routerResolve(c, dst);
        if (!ip) return;
        dst = ip;
      }
      const vals = c.v.slice(2);
      let count = 5;
      let src: string | undefined;
      for (let i = 0; i < vals.length; i += 2) {
        if (vals[i] === 'repeat') count = Math.min(100, Math.max(1, Number(vals[i + 1])));
        if (vals[i] === 'source') {
          const s = vals[i + 1]!;
          const ifn = parseIfName(s.replace(/\s+/g, ''));
          const own = l3Ifaces(c.st, c.d, false);
          const hit = isIp(s) ? own.find((x) => x.ip === s) : own.find((x) => x.iface.name === ifn);
          if (!hit) {
            c.out.push(isIp(s) ? '% Invalid source address- IP address not on any of our up interfaces' : '% Invalid source interface - IP not enabled or interface is down');
            return;
          }
          src = hit.ip;
        }
      }
      c.out.push('Type escape sequence to abort.', `Sending ${count}, 100-byte ICMP Echos to ${dst}, timeout is 2 seconds:`);
      if (src) c.out.push(`Packet sent with a source address of ${src} `);
      const marks = ping(c.st, c.d, dst, count, src, c.now);
      for (let i = 0; i < marks.length; i += 70) c.out.push(marks.slice(i, i + 70).join(''));
      const ok = marks.filter((m) => m === '!').length;
      const pct = Math.floor((ok * 100) / count);
      c.out.push(`Success rate is ${pct} percent (${ok}/${count})${ok ? ', round-trip min/avg/max = 1/1/2 ms' : ''}`);
    },
  },
  {
    p: ['traceroute <word>', 'traceroute ipv6 <word>'], modes: EXEC, kinds: ALLDEV,
    h: (c) => {
      let dst = c.v[1] === 'ipv6' ? c.v[2]! : c.v[1]!;
      if (isIp6(dst)) dst = norm6(dst)!;
      else if (!isIp(dst)) {
        const ip = routerResolve(c, dst);
        if (!ip) return;
        dst = ip;
      }
      c.out.push('Type escape sequence to abort.', `Tracing the route to ${dst}`, 'VRF info: (vrf in name/id, vrf out name/id)');
      traceLines(c, dst, (hop, from, times) => c.out.push(`  ${hop} ${from ? from + ' ' : ''}${times.map((t) => (t === undefined ? '*' : `${t} msec`)).join(' ')}`.replace(/  +\*/, ' *')));
    },
  },
  // --- show ---
  { p: ['show running-config', 'show running-config interface <if>'], modes: PRIV, h: (c) => showRun(c) },
  { p: ['show startup-config'], modes: PRIV, h: (c) => void c.out.push(...(c.d.startup ? c.d.startup.split('\n') : ['startup-config is not present'])) },
  { p: ['show version'], modes: EXEC, h: (c) => showVersion(c) },
  { p: ['show clock'], modes: EXEC, h: (c) => void c.out.push(`*${timestamp(c.now).slice(7)} UTC ${new Date(c.now).toUTCString().slice(0, 16).replace(',', '')}`) },
  { p: ['show vlan', 'show vlan brief', 'show vlan id <vlan>'], modes: EXEC, kinds: SW, h: (c) => showVlan(c) },
  { p: ['show interfaces trunk', 'show interfaces <if> trunk'], modes: EXEC, kinds: SW, h: (c) => showTrunk(c) },
  { p: ['show interfaces status', 'show interfaces status err-disabled'], modes: EXEC, kinds: SW, h: (c) => showStatus(c) },
  { p: ['show interfaces <if> switchport', 'show interfaces switchport'], modes: EXEC, kinds: SW, h: (c) => showSwitchport(c) },
  { p: ['show interfaces description'], modes: EXEC, kinds: ALLDEV, h: (c) => showDescr(c) },
  { p: ['show interfaces', 'show interfaces <if>'], modes: EXEC, kinds: ALLDEV, h: (c) => showInterfaces(c) },
  { p: ['show ip interface brief'], modes: EXEC, kinds: ALLDEV, h: (c) => showIpIntBrief(c) },
  { p: ['show ip route', 'show ip route {static|connected|ospf}', 'show ip route <ip>'], modes: EXEC, kinds: ALLDEV, h: (c) => showIpRoute(c) },
  { p: ['show arp', 'show ip arp'], modes: EXEC, kinds: ALLDEV, h: (c) => showArp(c) },
  {
    p: ['show mac address-table', 'show mac address-table dynamic', 'show mac address-table vlan <vlan>', 'show mac address-table interface <if>', 'show mac address-table dynamic vlan <vlan>', 'show mac address-table dynamic interface <if>', 'show mac address-table count'],
    modes: EXEC, kinds: SW, h: (c) => showMac(c),
  },
  { p: ['show history'], modes: EXEC, h: (c) => void c.out.push(...(c.sess.hist ?? []).slice(-10).map((l) => `  ${l}`)) },
  // --- everyday exec commands people type out of habit ---
  {
    p: ['show users'], modes: EXEC,
    h: (c) => void c.out.push('    Line       User       Host(s)              Idle       Location', '*  0 con 0                idle                 00:00:00', '', '  Interface    User               Mode         Idle     Peer Address'),
  },
  { p: ['show privilege'], modes: EXEC, h: (c) => void c.out.push(`Current privilege level is ${c.sess.mode === 'user' ? 1 : 15}`) },
  {
    p: ['show flash', 'show flash:', 'dir', 'dir flash:', 'dir bootflash:'], modes: EXEC,
    h: (c) => {
      const sw = isSwitch(c.d);
      const files: [string, number][] = sw ? [['c2960-lanbasek9-mz.152-7.E.bin', 26468964], ['vlan.dat', 1048]] : [['isr4300-universalk9.16.09.05.SPA.bin', 433150972]];
      for (const [n, t] of Object.entries(c.d.flash ?? {})) files.push([n, t.length]);
      if (c.d.startup) files.push(['startup-config (nvram:)', c.d.startup.length]);
      c.out.push(`Directory of ${sw ? 'flash' : 'bootflash'}:/`, '');
      files.forEach(([f, n], i) => c.out.push(`${padL(i + 1, 5)}  -rw-  ${padL(n, 10)}  Dec 12 2026 09:00:00 +00:00  ${f}`));
      const total = sw ? 64016384 : 7194652672;
      const used = files.reduce((a, [, n]) => a + n, 0);
      c.out.push('', `${total} bytes total (${total - used} bytes free)`);
    },
  },
  {
    p: ['show processes cpu', 'show processes cpu sorted', 'show processes cpu history'], modes: EXEC,
    h: (c) =>
      void c.out.push(
        'CPU utilization for five seconds: 2%/0%; one minute: 1%; five minutes: 1%',
        ' PID Runtime(ms)     Invoked      uSecs   5Sec   1Min   5Min TTY Process',
        '   1           4         312         12  0.00%  0.00%  0.00%   0 Chunk Manager',
        '  58         212       11034         19  0.15%  0.07%  0.05%   0 ARP Input',
        '  92         180        2210         81  0.07%  0.04%  0.03%   0 IP Input',
        ...(c.d.ospf ? [' 166          96        1543         62  0.07%  0.03%  0.02%   0 OSPF-1 Hello'] : []),
      ),
  },
  {
    p: ['show line', 'show line console 0', 'show line vty <n> [<n>]'], modes: EXEC,
    h: (c) => {
      c.out.push('   Tty Typ     Tx/Rx    A Modem  Roty AccO AccI   Uses   Noise  Overruns   Int', '*    0 CTY              -    -      -    -    -      0       0     0/0       -');
      for (let i = 0; i < 5; i++) c.out.push(`   ${padL(i + 1, 3)} VTY              -    -      -    -    -      0       0     0/0       -`);
    },
  },
  {
    p: ['show ssh'], modes: EXEC,
    h: (c) => void c.out.push(c.d.ssh?.on ? '%No SSHv2 server connections running.' : '%No SSHv1 server connections running.\n%No SSHv2 server connections running.'),
  },
  {
    p: ['show hosts'], modes: EXEC,
    h: (c) => {
      const dom = c.d.extra.find((x) => x.startsWith('ip domain-name '))?.slice(15);
      const ns = c.d.extra.filter((x) => x.startsWith('ip name-server ')).map((x) => x.slice(15));
      c.out.push(
        `Default domain is ${dom ?? 'not set'}`,
        `Name/address lookup uses ${c.d.domainLookup ? 'domain service' : 'static mappings'}`,
        `Name servers are ${ns.length ? ns.join(', ') : '255.255.255.255'}`,
        '',
        'Codes: UN - unknown, EX - expired, OK - OK, ?? - revalidate',
        '       temp - temporary, perm - permanent',
        '       NA - Not Applicable None - Not defined',
        '',
        'Host                      Port  Flags      Age Type   Address(es)',
      );
      for (const l of c.d.extra.filter((x) => x.startsWith('ip host '))) {
        const [, , name, ip] = l.split(' ');
        c.out.push(`${pad(name, 26)}None  (perm, OK)  0   IP     ${ip}`);
      }
    },
  },
  { p: ['show ip default-gateway'], modes: EXEC, kinds: ALLDEV, h: (c) => void c.out.push(c.d.defaultGateway ?? '0.0.0.0') },
  {
    p: ['show ip dhcp conflict'], modes: EXEC, kinds: ALLDEV,
    h: (c) => void c.out.push('IP address        Detection method   Detection time          VRF'),
  },
  {
    p: ['show login'], modes: EXEC,
    h: (c) => {
      const m = c.d.extra.map((x) => /^login block-for (\d+) attempts (\d+) within (\d+)/.exec(x)).find(Boolean);
      if (!m) return void c.out.push('     No login delay has been applied.', '     No Quiet-Mode access list has been configured.', '', `     ${c.d.hostname} NOT enabled to watch for login Attacks`);
      c.out.push(
        '     A default login delay of 1 seconds is applied.',
        '     No Quiet-Mode access list has been configured.',
        '',
        `     Router enabled to watch for login Attacks.`,
        `     If more than ${m[2]} login failures occur in ${m[3]} seconds or less,`,
        `     logins will be disabled for ${m[1]} seconds.`,
        '',
        '     Router presently in Normal-Mode.',
        '     Current Watch Window',
        `         Time remaining: ${m[3]} seconds.`,
        '         Login failures for current window: 0.',
        '     Total login failures: 0.',
      );
    },
  },
  {
    p: ['show snmp'], modes: EXEC,
    h: (c) => {
      const s = c.d.snmp;
      if (!s || !Object.keys(s.communities).length) return void c.out.push('%SNMP agent not enabled');
      c.out.push(`Chassis: FTX1234A5BC`, ...(s.contact ? [`Contact: ${s.contact}`] : []), ...(s.location ? [`Location: ${s.location}`] : []), '0 SNMP packets input', '    0 Bad SNMP version errors', '    0 Unknown community name', '0 SNMP packets output', '', `SNMP logging: ${s.hosts.length ? 'enabled' : 'disabled'}`);
      for (const h of s.hosts) c.out.push(`    Logging to ${h.ip}.162, 0/10, 0 sent, 0 dropped.`);
    },
  },
  { p: ['show spanning-tree', 'show spanning-tree vlan <vlan>'], modes: EXEC, kinds: ['router'], h: (c) => void c.out.push('No spanning tree instance exists.') },
  {
    p: ['erase startup-config', 'erase nvram:', 'write erase'], modes: PRIV,
    h: (c) => {
      c.out.push('Erasing the nvram filesystem will remove all configuration files! Continue? [confirm]');
      c.sess.confirm = 'erase';
    },
  },
  {
    p: ['reload'], modes: PRIV,
    h: (c) => {
      if ((c.d.startup ?? '') !== runningConfig(c.st, c.d, false)) c.out.push('', 'System configuration has been modified. Changes that are not saved are lost on reload.');
      c.out.push('Proceed with reload? [confirm]');
      c.sess.confirm = 'reload';
    },
  },
  {
    p: ['clear counters', 'clear counters <if>'], modes: PRIV,
    h: (c) => {
      c.out.push(`Clear "show interface" counters on ${c.v[2] ? 'this interface' : 'all interfaces'} [confirm]`);
      c.sess.confirm = 'counters';
    },
  },
  {
    p: ['debug ip ospf {adj|hello|events|packet}', 'debug ip packet', 'debug ip icmp', 'debug ip nat', 'debug ip dhcp server {events|packet}', 'debug ipv6 ospf {adj|hello}', 'debug standby', 'debug spanning-tree events'],
    modes: PRIV,
    h: (c) => {
      const what = c.raw.trim().replace(/^de\w*\s+/i, '');
      c.out.push(`${what.toUpperCase().replace(/^IP /, 'IP ')} debugging is on`, '(Labpane: debug output is not simulated; use show commands and the console log messages.)');
    },
  },
  { p: ['undebug all', 'no debug all', 'un all'], modes: PRIV, h: (c) => void c.out.push('All possible debugging has been turned off') },

  // --- global configuration ---
  { p: ['hostname <word>'], modes: CFG, h: (c) => void (c.d.hostname = c.v[1]!.slice(0, 63)) },
  {
    p: ['vlan <vlans>'], noP: ['vlan <vlans>'], modes: CFG, kinds: SW,
    h: (c) => {
      const ids = parseVlanList(c.v[1]!)!;
      if (c.no) {
        for (const v of ids) {
          if (v === 1 || (v >= 1002 && v <= 1005)) c.out.push(`%Default VLAN ${v} may not be deleted.`);
          else delete c.d.vlans[String(v)];
        }
        return;
      }
      if (ids.some((v) => v >= 1002 && v <= 1005)) return void c.out.push(`%Default VLAN ${ids.find((v) => v >= 1002)} may not be modified.`);
      for (const v of ids) if (!c.d.vlans[String(v)]) c.d.vlans[String(v)] = vlanName(v);
      c.sess.vlans = ids;
      c.sess.mode = 'vlan';
    },
  },
  {
    p: ['interface <if>'], noP: ['interface <if>'], modes: CFG, kinds: ALLDEV,
    h: (c) => {
      const name = c.v[1]!;
      let f = findIface(c.d, name);
      if (c.no) {
        if (f && (f.kind === 'subif' || f.kind === 'loop' || (f.kind === 'svi' && f.name !== 'Vlan1'))) {
          c.d.ifaces = c.d.ifaces.filter((x) => x !== f);
          c.d.routes = c.d.routes.filter((r) => r.iface !== f!.name);
        } else throw new Invalid(c.at(1));
        return;
      }
      if (!f) f = createIface(c, name);
      c.sess.ifs = [f.name];
      c.sess.mode = f.kind === 'subif' ? 'subif' : 'if';
    },
  },
  {
    p: ['interface range <line>'], modes: CFG, kinds: ALLDEV,
    h: (c) => {
      const names = expandRange(c.d, c.v[2]!);
      if (!names) throw new Invalid(c.at(2));
      c.sess.ifs = names;
      c.sess.mode = 'ifrange';
    },
  },
  { p: ['ip routing'], noP: ['ip routing'], modes: CFG, kinds: L3, h: (c) => void (c.d.ipRouting = c.d.kind === 'router' ? true : !c.no) },
  {
    p: ['ip default-gateway <ip>'], noP: ['ip default-gateway', 'ip default-gateway <ip>'], modes: CFG, kinds: ALLDEV,
    h: (c) => void (c.d.defaultGateway = c.no ? undefined : c.v[2]),
  },
  {
    p: ['ip route <ip> <mask> <ip> [<ad>]', 'ip route <ip> <mask> <if> [<ad>]', 'ip route <ip> <mask> <if> <ip> [<ad>]'],
    noP: ['ip route <ip> <mask>', 'ip route <ip> <mask> <ip> [<ad>]', 'ip route <ip> <mask> <if> [<ad>]', 'ip route <ip> <mask> <if> <ip> [<ad>]'],
    modes: CFG, kinds: L3,
    h: (c) => ipRoute(c),
  },
  { p: ['ip domain-lookup'], noP: ['ip domain-lookup'], modes: CFG, kinds: ALLDEV, h: (c) => void (c.d.domainLookup = !c.no) },
  {
    p: ['ip host <word> <ip>'], noP: ['ip host <word>', 'ip host <word> <ip>'], modes: CFG, kinds: ALLDEV,
    h: (c) => {
      const name = c.v[2]!;
      c.d.extra = c.d.extra.filter((l) => !l.toLowerCase().startsWith(`ip host ${name.toLowerCase()} `));
      if (!c.no) c.d.extra.push(`ip host ${name} ${c.v[3]}`);
    },
  },
  { p: ['ip domain-name <word>'], noP: ['ip domain-name', 'ip domain-name <word>'], modes: CFG, kinds: ALLDEV, h: (c) => extraLine(c, 'ip domain-name', c.v[2]) },
  { p: ['enable secret <word>'], noP: ['enable secret', 'enable secret <word>'], modes: CFG, kinds: ALLDEV, h: (c) => void (c.d.enableSecret = c.no ? undefined : c.v[2]) },
  { p: ['enable password <word>'], noP: ['enable password', 'enable password <word>'], modes: CFG, kinds: ALLDEV, h: (c) => extraLine(c, 'enable password', c.v[2]) },
  // accepted and kept in running-config; not modelled further
  { p: ['login block-for <n> attempts <n> within <n>'], noP: ['login block-for'], modes: CFG, kinds: ALLDEV, h: (c) => extraLine(c, 'login block-for', c.no ? undefined : `${c.v[2]} attempts ${c.v[4]} within ${c.v[6]}`) },
  { p: ['security passwords min-length <n>'], noP: ['security passwords min-length'], modes: CFG, kinds: ALLDEV, h: (c) => extraLine(c, 'security passwords min-length', c.v[3]) },
  {
    p: ['service timestamps {log|debug} {datetime|uptime} [<line>]'], noP: ['service timestamps {log|debug}', 'service timestamps'], modes: CFG, kinds: ALLDEV,
    h: (c) => extraLine(c, `service timestamps ${c.v[2] ?? 'log'}`, c.no ? undefined : c.raw.trim().split(/\s+/).slice(3).join(' ')),
  },
  { p: ['ip name-server <line>'], noP: ['ip name-server', 'ip name-server <line>'], modes: CFG, kinds: ALLDEV, h: (c) => extraLine(c, 'ip name-server', c.v[2]) },
  ...(['ip http server', 'ip http secure-server'] as const).map(
    (k): Cmd => ({ p: [k], noP: [k], modes: CFG, kinds: ALLDEV, h: (c) => void (c.d.extra = [...c.d.extra.filter((x) => x !== `no ${k}`), ...(c.no ? [`no ${k}`] : [])]) }),
  ),
  { p: ['config-register <word>'], modes: CFG, kinds: ALLDEV, h: (c) => extraLine(c, 'config-register', c.v[1]) },
  { p: ['boot system <line>'], noP: ['boot system', 'boot system <line>'], modes: CFG, kinds: ALLDEV, h: (c) => extraLine(c, 'boot system', c.v[2]) },
  {
    p: ['default interface <if>'], modes: CFG, kinds: ALLDEV,
    h: (c) => {
      const f = findIface(c.d, parseIfName(c.v[2]!) ?? '');
      if (!f) throw new Invalid(c.at(2));
      const nf = newIface(f.name, f.kind, f.mac, f.switchport && isSwitch(c.d));
      if (f.kind === 'phys' && c.d.kind === 'router') nf.adminUp = false;
      if (f.kind === 'svi') nf.adminUp = false;
      c.d.ifaces[c.d.ifaces.indexOf(f)] = nf;
      c.out.push(`Interface ${f.name} set to default configuration`);
    },
  },
  { p: ['service password-encryption'], noP: ['service password-encryption'], modes: CFG, kinds: ALLDEV, h: (c) => extraLine(c, 'service password-encryption', '') },
  { p: ['banner {motd|login|exec} <line>'], noP: ['banner {motd|login|exec}'], modes: CFG, kinds: ALLDEV, h: (c) => extraLine(c, `banner ${c.v[1]}`, c.v[2]) },
  {
    p: ['username <word> {secret|password} <word>', 'username <word> privilege <n> {secret|password} <word>'], noP: ['username <word>'], modes: CFG, kinds: ALLDEV,
    h: (c) => extraLine(c, `username ${c.v[1]}`, c.no ? undefined : c.raw.trim().split(/\s+/).slice(2).join(' ')),
  },
  {
    p: ['line console <line#>', 'line vty <line#> [<line#>]'], modes: CFG, kinds: ALLDEV,
    h: (c) => {
      c.sess.line = c.v[1] === 'console' ? 'con' : 'vty';
      c.sess.mode = 'line';
    },
  },
  {
    p: ['end'], modes: ['config', 'if', 'ifrange', 'subif', 'vlan', 'line', 'nacl-std', 'nacl-ext', 'dhcp', 'router', 'router6', 'tacacs', 'radius', 'sg-tacacs', 'sg-radius', 'raguard'],
    h: (c) => leaveConfig(c),
  },
  {
    p: ['exit'], modes: ['config', 'if', 'ifrange', 'subif', 'vlan', 'line', 'nacl-std', 'nacl-ext', 'dhcp', 'router', 'router6', 'tacacs', 'radius', 'sg-tacacs', 'sg-radius', 'raguard'],
    h: (c) => {
      if (c.sess.mode === 'config') return leaveConfig(c);
      c.sess.mode = 'config';
      c.sess.ifs = [];
      c.sess.vlans = [];
      c.sess.acl = c.sess.pool = c.sess.srv = c.sess.sg = c.sess.pol = undefined;
    },
  },
  { p: ['do <line>'], modes: ['config', 'if', 'ifrange', 'subif', 'vlan', 'line', 'nacl-std', 'nacl-ext', 'dhcp', 'router', 'router6', 'tacacs', 'radius', 'sg-tacacs', 'sg-radius', 'raguard'], h: (c) => doExec(c) },

  // --- vlan mode ---
  {
    p: ['name <word>'], noP: ['name', 'name <word>'], modes: ['vlan'],
    h: (c) => {
      for (const v of c.sess.vlans) {
        if (v === 1) c.out.push('%Default VLAN 1 may not have its name changed.');
        else c.d.vlans[String(v)] = c.no ? vlanName(v) : c.v[1]!.slice(0, 32);
      }
    },
  },

  // --- line mode ---
  { p: ['password <word>'], noP: ['password'], modes: ['line'], h: (c) => lineSet(c, 'password', c.no ? undefined : `password ${c.v[1]}`) },
  { p: ['login', 'login local'], noP: ['login'], modes: ['line'], h: (c) => lineSet(c, 'login', c.no ? undefined : c.raw.trim().replace(/^\S+/, 'login')) },
  { p: ['logging synchronous'], noP: ['logging synchronous'], modes: ['line'], h: (c) => lineSet(c, 'logging synchronous', c.no ? undefined : 'logging synchronous') },
  { p: ['privilege level <n>'], noP: ['privilege level', 'privilege level <n>'], modes: ['line'], h: (c) => lineSet(c, 'privilege level', c.no ? undefined : `privilege level ${c.v[2]}`) },
  { p: ['history size <n>'], noP: ['history size', 'history size <n>'], modes: ['line'], h: (c) => lineSet(c, 'history size', c.no ? undefined : `history size ${c.v[2]}`) },
  { p: ['exec-timeout <n> [<n>]'], noP: ['exec-timeout'], modes: ['line'], h: (c) => lineSet(c, 'exec-timeout', c.no ? undefined : `exec-timeout ${c.v[1]} ${c.v[2] ?? 0}`) },
  { p: ['transport input {ssh|telnet|all|none}', 'transport input telnet ssh', 'transport input ssh telnet'], modes: ['line'], h: (c) => lineSet(c, 'transport input', c.raw.trim().split(/\s+/).slice(2).join(' ').replace(/^/, 'transport input ')) },

  // --- interface mode ---
  {
    p: ['shutdown'], noP: ['shutdown'], modes: IFM, kinds: ALLDEV,
    h: (c) =>
      eachIf(c, (f) => {
        f.adminUp = c.no;
        if (!c.no) f.errDisabled = undefined;
      }),
  },
  // interface lines accepted and kept in running-config; not modelled further
  ...(
    [
      ['mtu <n>', 'mtu'],
      ['ip mtu <n>', 'ip mtu'],
      ['ip proxy-arp', 'ip proxy-arp'],
      ['ip redirects', 'ip redirects'],
      ['ip unreachables', 'ip unreachables'],
      ['load-interval <n>', 'load-interval'],
      ['keepalive [<n>]', 'keepalive'],
      ['mac-address <word>', 'mac-address'],
      ['ip tcp adjust-mss <n>', 'ip tcp adjust-mss'],
      ['ipv6 nd ra suppress [all]', 'ipv6 nd ra suppress'],
      ['ip ospf authentication [message-digest]', 'ip ospf authentication'],
      ['ip ospf message-digest-key <n> md5 <word>', 'ip ospf message-digest-key'],
      ['storm-control {broadcast|multicast|unicast} level <line>', 'storm-control'],
      ['storm-control action {shutdown|trap}', 'storm-control action'],
      ['spanning-tree bpdufilter {enable|disable}', 'spanning-tree bpdufilter'],
      ['spanning-tree link-type {point-to-point|shared}', 'spanning-tree link-type'],
      ['switchport protected', 'switchport protected'],
    ] as const
  ).map(([pat, key]): Cmd => ({
    p: [pat], noP: [key, pat], modes: IFM, kinds: ALLDEV,
    h: (c) =>
      eachIf(c, (f) => {
        const k = key === 'storm-control' ? `storm-control ${c.v[1]}` : key;
        // "no ip redirects" style lines are the ones that show in the config
        const defaultsOn = key === 'ip proxy-arp' || key === 'ip redirects' || key === 'ip unreachables';
        f.extra = (f.extra ?? []).filter((x) => !(x === k || x.startsWith(k + ' ') || x === `no ${k}`));
        if (defaultsOn) {
          if (c.no) f.extra.push(`no ${k}`);
        } else if (!c.no) f.extra.push(c.v.filter((x) => x !== undefined).join(' '));
      }),
  })),
  {
    p: ['ip address dhcp'], modes: IFM, kinds: ALLDEV,
    h: (c) => void c.out.push('% Labpane: a router or switch as a DHCP client is not simulated yet. Give this interface a static address; PCs in the labs use DHCP (ipconfig /renew).'),
  },
  {
    p: ['switchport voice vlan <vlan>'], noP: ['switchport voice vlan', 'switchport voice vlan <vlan>'], modes: ['if', 'ifrange'], kinds: SW,
    h: (c) =>
      eachIf(c, (f) => {
        if (!needSwitchport(c, f)) return;
        f.voiceVlan = c.no ? undefined : Number(c.v[3]);
        if (f.voiceVlan && !c.d.vlans[String(f.voiceVlan)]) {
          c.d.vlans[String(f.voiceVlan)] = vlanName(f.voiceVlan);
          c.out.push(`% Access VLAN does not exist. Creating vlan ${f.voiceVlan}`);
        }
      }),
  },
  {
    p: ['tunnel source <line>', 'tunnel destination <ip>', 'tunnel mode gre ip'], noP: ['tunnel source', 'tunnel source <line>', 'tunnel destination', 'tunnel destination <ip>', 'tunnel mode gre ip'], modes: IFM, kinds: ALLDEV,
    h: (c) =>
      eachIf(c, (f) => {
        if (f.kind !== 'tunnel') throw new Invalid(c.at(0));
        if (c.v[1] === 'mode') return;
        if (c.v[1] === 'destination') return void (f.tunDst = c.no ? undefined : c.v[2]);
        if (c.no) return void (f.tunSrc = undefined);
        const raw = c.v[2]!.replace(/\s+/g, '');
        if (isIp(raw)) return void (f.tunSrc = raw);
        const n = parseIfName(raw);
        const s = n && findIface(c.d, n);
        if (!s || s === f) throw new Invalid(c.at(2));
        f.tunSrc = s.name;
      }),
  },
  {
    p: ['description <line>'], noP: ['description', 'description <line>'], modes: IFM, kinds: ALLDEV,
    h: (c) => eachIf(c, (f) => void (f.description = c.no ? undefined : c.v[1]!.slice(0, 240))),
  },
  {
    p: ['switchport mode {access|trunk}', 'switchport mode dynamic {auto|desirable}'], noP: ['switchport mode', 'switchport mode {access|trunk}', 'switchport mode dynamic {auto|desirable}'],
    modes: ['if', 'ifrange'], kinds: SW,
    h: (c) =>
      eachIf(c, (f) => {
        needSwitchport(c, f);
        if (c.no) return void (f.mode = 'dynamic auto');
        const m = (c.v[2] === 'dynamic' ? `dynamic ${c.v[3]}` : c.v[2]) as Iface['mode'];
        if (m === 'trunk' && c.d.kind === 'l3switch' && f.trunkEncap !== 'dot1q') {
          return void c.out.push('Command rejected: An interface whose trunk encapsulation is "Auto" can not be configured to "trunk" mode.');
        }
        if (m.startsWith('dynamic') && f.nonegotiate) return void c.out.push("Command rejected: Conflict between 'nonegotiate' and 'dynamic' status.");
        f.mode = m;
      }),
  },
  {
    p: ['switchport access vlan <vlan>'], noP: ['switchport access vlan', 'switchport access vlan <vlan>'], modes: ['if', 'ifrange'], kinds: SW,
    h: (c) => {
      const v = c.no ? 1 : Number(c.v[3]);
      if (!c.no && !c.d.vlans[String(v)]) {
        if (v >= 1002 && v <= 1005) return void c.out.push(`Command rejected: VLAN ${v} not valid for this command.`);
        c.out.push(`% Access VLAN does not exist. Creating vlan ${v}`);
        c.d.vlans[String(v)] = vlanName(v);
      }
      eachIf(c, (f) => needSwitchport(c, f) && void (f.accessVlan = v));
    },
  },
  {
    p: ['switchport trunk native vlan <vlan>'], noP: ['switchport trunk native vlan', 'switchport trunk native vlan <vlan>'], modes: ['if', 'ifrange'], kinds: SW,
    h: (c) => eachIf(c, (f) => needSwitchport(c, f) && void (f.nativeVlan = c.no ? 1 : Number(c.v[4]))),
  },
  {
    p: ['switchport trunk allowed vlan <vlans>', 'switchport trunk allowed vlan {add|remove|except} <vlans>', 'switchport trunk allowed vlan {all|none}'],
    noP: ['switchport trunk allowed vlan', 'switchport trunk allowed vlan <vlans>'], modes: ['if', 'ifrange'], kinds: SW,
    h: (c) =>
      eachIf(c, (f) => {
        needSwitchport(c, f);
        if (c.no) return void (f.allowed = '1-4094');
        const op = c.v[4]!;
        const cur = new Set(allowedSet(f.allowed));
        const list = () => parseVlanList(c.v[5]!)!;
        let next: Set<number>;
        if (op === 'all') next = new Set(parseVlanList('1-4094'));
        else if (op === 'none') next = new Set();
        else if (op === 'add') next = new Set([...cur, ...list()]);
        else if (op === 'remove') next = new Set([...cur].filter((v) => !list().includes(v)));
        else if (op === 'except') {
          const ex = new Set(list());
          next = new Set(parseVlanList('1-4094')!.filter((v) => !ex.has(v)));
        } else next = new Set(parseVlanList(op)!);
        f.allowed = next.size === 4094 ? '1-4094' : next.size === 0 ? 'none' : formatVlanList(next);
      }),
  },
  {
    p: ['switchport trunk encapsulation {dot1q|negotiate|isl}'], noP: ['switchport trunk encapsulation'], modes: ['if', 'ifrange'], kinds: ['l3switch'],
    h: (c) =>
      eachIf(c, (f) => {
        needSwitchport(c, f);
        if (c.v[3] === 'isl') return void c.out.push('% ISL is not modelled in this simulator: use dot1q (802.1Q), the only trunking protocol on the CCNA exam.');
        f.trunkEncap = c.no ? undefined : (c.v[3] as 'dot1q' | 'negotiate');
        if (f.mode === 'trunk' && f.trunkEncap !== 'dot1q') f.mode = 'dynamic auto';
      }),
  },
  {
    p: ['switchport nonegotiate'], noP: ['switchport nonegotiate'], modes: ['if', 'ifrange'], kinds: SW,
    h: (c) =>
      eachIf(c, (f) => {
        needSwitchport(c, f);
        if (!c.no && f.mode.startsWith('dynamic')) return void c.out.push("Command rejected: Conflict between 'nonegotiate' and 'dynamic' status.");
        f.nonegotiate = !c.no;
      }),
  },
  {
    p: ['switchport'], noP: ['switchport'], modes: ['if', 'ifrange'], kinds: ['l3switch'],
    h: (c) =>
      eachIf(c, (f) => {
        if (f.kind !== 'phys' && f.kind !== 'po') throw new Invalid(c.at(0));
        if (c.no && f.switchport) {
          f.switchport = false;
          c.d.mac = c.d.mac.filter((e) => e.port !== f.name);
        } else if (!c.no && !f.switchport) {
          f.switchport = true;
          f.ip = f.mask = undefined;
        }
      }),
  },
  {
    p: ['ip address <ip> <mask>'], noP: ['ip address', 'ip address <ip> <mask>'], modes: IFM, kinds: ALLDEV,
    h: (c) => eachIf(c, (f) => ipAddress(c, f)),
  },
  {
    p: ['encapsulation dot1q <vlan> [native]'], noP: ['encapsulation dot1q', 'encapsulation dot1q <vlan>'], modes: ['subif'], kinds: L3,
    h: (c) =>
      eachIf(c, (f) => {
        if (c.no) {
          f.dot1q = undefined;
          f.ip = f.mask = undefined;
          return;
        }
        const v = Number(c.v[2]);
        const clash = c.d.ifaces.find((x) => x !== f && x.kind === 'subif' && x.name.split('.')[0] === f.name.split('.')[0] && x.dot1q?.vlan === v);
        if (clash) return void c.out.push(`Configuration of multiple subinterfaces of the same main\ninterface with the same VID (${v}) is not permitted.\nThis VID is already configured on ${clash.name}.`);
        f.dot1q = { vlan: v, native: c.v[3] === 'native' };
      }),
  },
  {
    p: ['speed {10|100|1000|auto}'], noP: ['speed'], modes: IFM, kinds: ALLDEV,
    h: (c) => eachIf(c, (f) => void (f.speed = c.no || c.v[1] === 'auto' ? undefined : c.v[1])),
  },
  {
    p: ['duplex {full|half|auto}'], noP: ['duplex'], modes: IFM, kinds: ALLDEV,
    h: (c) => eachIf(c, (f) => void (f.duplex = c.no || c.v[1] === 'auto' ? undefined : c.v[1])),
  },
];

// ---------- stage 2: spanning tree, EtherChannel, CDP and LLDP ----------

const PRIO_HELP = [
  '% Bridge Priority must be in increments of 4096.',
  '% Allowed values are:',
  '  0     4096  8192  12288 16384 20480 24576 28672',
  '  32768 36864 40960 45056 49152 53248 57344 61440',
];

function stpSetPrio(c: Ctx, vlans: number[], prio: number | undefined) {
  const st = (c.d.stp ??= {});
  const prioMap = (st.prio ??= {});
  for (const v of vlans) {
    if (prio === undefined) delete prioMap[String(v)];
    else prioMap[String(v)] = prio;
  }
}

/** Copy a port-channel's layer 2 settings to its members (IOS does this when you configure the port-channel). */
function syncMembers(d: Device, po: Iface) {
  for (const m of d.ifaces) {
    if (m.kind !== 'phys' || !m.channel || `Port-channel${m.channel.group}` !== po.name) continue;
    for (const k of L2_FIELDS) (m as any)[k] = (po as any)[k];
  }
}

CMDS.push(
  // global
  {
    p: ['spanning-tree mode {pvst|rapid-pvst|mst}'], noP: ['spanning-tree mode'], modes: CFG, kinds: SW,
    h: (c) => {
      if (c.v[2] === 'mst') return void c.out.push('% MST is not modelled in this simulator: use pvst or rapid-pvst (the CCNA exam covers PVST+ and Rapid PVST+).');
      (c.d.stp ??= {}).mode = c.no ? undefined : (c.v[2] as 'pvst' | 'rapid-pvst');
    },
  },
  {
    p: ['spanning-tree vlan <vlans> priority <n>'], noP: ['spanning-tree vlan <vlans> priority', 'spanning-tree vlan <vlans> priority <n>'], modes: CFG, kinds: SW,
    h: (c) => {
      const vl = parseVlanList(c.v[2]!)!;
      if (c.no) return stpSetPrio(c, vl, undefined);
      const n = Number(c.v[4]);
      if (n % 4096 || n > 61440) return void c.out.push(...PRIO_HELP);
      stpSetPrio(c, vl, n);
    },
  },
  {
    p: ['spanning-tree vlan <vlans> root {primary|secondary}'], noP: ['spanning-tree vlan <vlans> root'], modes: CFG, kinds: SW,
    h: (c) => {
      const vl = parseVlanList(c.v[2]!)!;
      if (c.no) return stpSetPrio(c, vl, undefined);
      for (const v of vl) {
        if (c.v[4] === 'secondary') {
          stpSetPrio(c, [v], 28672);
          continue;
        }
        // primary: 24576, or 4096 below the current root if that is already lower
        const root = [...stpVlan(c.st, v).values()].find((b) => b.dev !== c.d.name);
        const rootPrio = root ? root.rootPrio - v : 32768;
        const rootIsMe = root && root.rootMac === baseMac(c.d);
        let p = 24576;
        if (root && !rootIsMe && rootPrio <= 24576) p = Math.max(0, rootPrio - 4096);
        stpSetPrio(c, [v], p);
      }
    },
  },
  {
    p: ['spanning-tree vlan <vlans>'], noP: ['spanning-tree vlan <vlans>'], modes: CFG, kinds: SW,
    h: (c) => {
      const vl = parseVlanList(c.v[2]!)!;
      const st = (c.d.stp ??= {});
      const off = new Set(st.off ?? []);
      for (const v of vl) c.no ? off.add(v) : off.delete(v);
      st.off = [...off].sort((a, b) => a - b);
    },
  },
  {
    p: ['spanning-tree portfast default', 'spanning-tree portfast edge default'], noP: ['spanning-tree portfast default', 'spanning-tree portfast edge default'], modes: CFG, kinds: SW,
    h: (c) => {
      (c.d.stp ??= {}).portfastDefault = !c.no;
      if (!c.no) c.out.push('%Warning: this command enables portfast by default on all interfaces. You', ' should now disable portfast explicitly on switched ports leading to hubs,', ' switches and bridges as they may create temporary bridging loops.');
    },
  },
  {
    p: ['spanning-tree portfast bpduguard default', 'spanning-tree portfast edge bpduguard default'], noP: ['spanning-tree portfast bpduguard default', 'spanning-tree portfast edge bpduguard default'], modes: CFG, kinds: SW,
    h: (c) => void ((c.d.stp ??= {}).bpduguardDefault = !c.no),
  },
  { p: ['cdp run'], noP: ['cdp run'], modes: CFG, kinds: ALLDEV, h: (c) => void (c.d.cdp = c.no ? false : undefined) },
  { p: ['lldp run'], noP: ['lldp run'], modes: CFG, kinds: ALLDEV, h: (c) => void (c.d.lldp = c.no ? undefined : true) },
  {
    p: ['port-channel load-balance {src-mac|dst-mac|src-dst-mac|src-ip|dst-ip|src-dst-ip}'], noP: ['port-channel load-balance'], modes: CFG, kinds: SW,
    h: (c) => void (c.d.lb = c.no ? undefined : c.v[2]),
  },
  // interface
  {
    p: ['spanning-tree portfast', 'spanning-tree portfast {edge|trunk|disable}', 'spanning-tree portfast edge trunk'], noP: ['spanning-tree portfast', 'spanning-tree portfast {edge|trunk|disable}', 'spanning-tree portfast edge trunk'], modes: ['if', 'ifrange'], kinds: SW,
    h: (c) =>
      eachIf(c, (f) => {
        needSwitchport(c, f);
        if (c.no) return void (f.stp && (f.stp.portfast = undefined));
        const how = c.v[3] === 'trunk' || c.v[3 + 1] === 'trunk' ? 'trunk' : c.v[2] === 'disable' || c.v[3] === 'disable' ? 'disable' : 'edge';
        (f.stp ??= {}).portfast = how;
        if (how === 'disable') return;
        c.out.push(
          '%Warning: portfast should only be enabled on ports connected to a single',
          ' host. Connecting hubs, concentrators, switches, bridges, etc... to this',
          ' interface  when portfast is enabled, can cause temporary bridging loops.',
          ' Use with CAUTION',
          '',
        );
        if (how === 'edge') c.out.push(`%Portfast has been configured on ${f.name} but will only`, ' have effect when the interface is in a non-trunking mode.');
      }),
  },
  {
    p: ['spanning-tree bpduguard {enable|disable}'], noP: ['spanning-tree bpduguard', 'spanning-tree bpduguard {enable|disable}'], modes: ['if', 'ifrange'], kinds: SW,
    h: (c) => eachIf(c, (f) => needSwitchport(c, f) && void ((f.stp ??= {}).bpduguard = c.no ? undefined : c.v[2] === 'enable')),
  },
  {
    p: ['spanning-tree guard {root|none}'], noP: ['spanning-tree guard', 'spanning-tree guard root'], modes: ['if', 'ifrange'], kinds: SW,
    h: (c) => eachIf(c, (f) => needSwitchport(c, f) && void ((f.stp ??= {}).rootGuard = !c.no && c.v[2] === 'root' ? true : undefined)),
  },
  {
    p: ['spanning-tree cost <n>', 'spanning-tree vlan <vlans> cost <n>'], noP: ['spanning-tree cost', 'spanning-tree vlan <vlans> cost'], modes: ['if', 'ifrange'], kinds: SW,
    h: (c) =>
      eachIf(c, (f) => {
        needSwitchport(c, f);
        const s = (f.stp ??= {});
        if (c.v[1] === 'vlan') {
          const vc = (s.vlanCost ??= {});
          for (const v of parseVlanList(c.v[2]!)!) c.no ? delete vc[String(v)] : (vc[String(v)] = Number(c.v[4]));
        } else s.cost = c.no ? undefined : Number(c.v[2]);
      }),
  },
  {
    p: ['spanning-tree port-priority <n>', 'spanning-tree vlan <vlans> port-priority <n>'], noP: ['spanning-tree port-priority', 'spanning-tree vlan <vlans> port-priority'], modes: ['if', 'ifrange'], kinds: SW,
    h: (c) => {
      const n = Number(c.v[1] === 'vlan' ? c.v[4] : c.v[2]);
      if (!c.no && (n % 16 || n > 240)) return void c.out.push('% Port Priority in increments of 16 is required', '% Allowed values are:', '  0   16  32  48  64  80  96  112 128 144 160 176 192 208 224 240');
      eachIf(c, (f) => {
        needSwitchport(c, f);
        const s = (f.stp ??= {});
        if (c.v[1] === 'vlan') {
          const vp = (s.vlanPrio ??= {});
          for (const v of parseVlanList(c.v[2]!)!) c.no ? delete vp[String(v)] : (vp[String(v)] = n);
        } else s.prio = c.no ? undefined : n;
      });
    },
  },
  {
    p: ['channel-group <n> mode {on|active|passive|desirable|auto}'], noP: ['channel-group', 'channel-group <n>', 'channel-group <n> mode {on|active|passive|desirable|auto}'], modes: ['if', 'ifrange'], kinds: SW,
    h: (c) =>
      eachIf(c, (f) => {
        if (f.kind !== 'phys') throw new Invalid(c.at(0));
        if (c.no) return void (f.channel = undefined);
        const g = Number(c.v[1]);
        if (g < 1 || g > 48) throw new Invalid(c.at(1));
        const mode = c.v[3] as NonNullable<Iface['channel']>['mode'];
        const others = c.d.ifaces.filter((m) => m !== f && m.channel?.group === g);
        if (others.some((m) => channelProto(m.channel!.mode) !== channelProto(mode))) {
          return void c.out.push(`Command rejected (Port-channel${g}, ${f.name}): Invalid etherchnl mode`);
        }
        let po = findIface(c.d, `Port-channel${g}`);
        if (!po) {
          po = newIface(`Port-channel${g}`, 'po', baseMac(c.d), f.switchport);
          for (const k of L2_FIELDS) (po as any)[k] = (f as any)[k];
          c.d.ifaces.push(po);
          sortIfaces(c.d);
          c.out.push(`Creating a port-channel interface Port-channel ${g}`, '');
        } else for (const k of L2_FIELDS) (f as any)[k] = (po as any)[k];
        f.channel = { group: g, mode };
      }),
  },
  { p: ['cdp enable'], noP: ['cdp enable'], modes: IFM, kinds: ALLDEV, h: (c) => eachIf(c, (f) => void (f.cdp = c.no ? false : undefined)) },
  { p: ['lldp transmit'], noP: ['lldp transmit'], modes: IFM, kinds: ALLDEV, h: (c) => eachIf(c, (f) => void (f.lldpTx = c.no ? false : undefined)) },
  { p: ['lldp receive'], noP: ['lldp receive'], modes: IFM, kinds: ALLDEV, h: (c) => eachIf(c, (f) => void (f.lldpRx = c.no ? false : undefined)) },
  // shows
  { p: ['show spanning-tree', 'show spanning-tree vlan <vlan>'], modes: EXEC, kinds: SW, h: (c) => showStp(c) },
  { p: ['show spanning-tree summary'], modes: EXEC, kinds: SW, h: (c) => showStpSummary(c) },
  { p: ['show spanning-tree interface <if>'], modes: EXEC, kinds: SW, h: (c) => showStpIf(c) },
  { p: ['show spanning-tree root'], modes: EXEC, kinds: SW, h: (c) => showStpRoot(c) },
  { p: ['show etherchannel summary'], modes: EXEC, kinds: SW, h: (c) => showEcSummary(c) },
  { p: ['show etherchannel load-balance'], modes: EXEC, kinds: SW, h: (c) => void c.out.push('EtherChannel Load-Balancing Configuration:', `        ${c.d.lb ?? 'src-mac'}`, '') },
  { p: ['show cdp'], modes: EXEC, kinds: ALLDEV, h: (c) => void c.out.push(...(c.d.cdp === false ? ['% CDP is not enabled'] : ['Global CDP information:', '\tSending CDP packets every 60 seconds', '\tSending a holdtime value of 180 seconds', '\tSending CDPv2 advertisements is  enabled'])) },
  { p: ['show cdp neighbors', 'show cdp neighbors detail', 'show cdp neighbors <if>', 'show cdp neighbors <if> detail'], modes: EXEC, kinds: ALLDEV, h: (c) => showCdp(c) },
  { p: ['show lldp'], modes: EXEC, kinds: ALLDEV, h: (c) => void c.out.push(...(!c.d.lldp ? ['% LLDP is not enabled'] : ['', 'Global LLDP Information:', '    Status: ACTIVE', '    LLDP advertisements are sent every 30 seconds', '    LLDP hold time advertised is 120 seconds', '    LLDP interface reinitialisation delay is 2 seconds'])) },
  { p: ['show lldp neighbors', 'show lldp neighbors detail'], modes: EXEC, kinds: ALLDEV, h: (c) => showLldp(c) },
);

// ---------- stage 2 show output ----------

const vlanTag = (v: number) => `VLAN${String(v).padStart(4, '0')}`;
function stpVlansOf(c: Ctx): number[] {
  return Object.keys(c.d.vlans).map(Number).filter((v) => v < 1002).sort((a, b) => a - b);
}
const stpRow = (c: Ctx, p: StpBridge['ports'][number], first: string) =>
  `${pad(first, 20)}${pad(p.role, 5)}${p.state === 'BKN' ? 'BKN*' : pad(p.state, 4)}${pad(p.cost, 10)}${pad(`${p.prio}.${p.num}`, 9)}P2p${p.edge ? ' Edge' : ''}${p.inc ? ' *ROOT_Inc' : ''}`;

function showStp(c: Ctx) {
  const only = c.v[3] ? Number(c.v[3]) : undefined;
  const rstp = c.d.stp?.mode === 'rapid-pvst';
  let any = false;
  for (const v of only !== undefined ? [only] : stpVlansOf(c)) {
    const br = stpVlan(c.st, v).get(c.d.name);
    if (!br || !br.ports.length) continue;
    any = true;
    const isRoot = !br.rootPort;
    const rp = br.rootPort ? findIface(c.d, br.rootPort)! : undefined;
    c.out.push(
      '',
      vlanTag(v),
      `  Spanning tree enabled protocol ${rstp ? 'rstp' : 'ieee'}`,
      `  Root ID    Priority    ${br.rootPrio}`,
      `             Address     ${br.rootMac}`,
      ...(isRoot ? ['             This bridge is the root'] : [`             Cost        ${br.rootCost}`, `             Port        ${portNumOf(c, rp!)} (${rp!.name})`]),
      '             Hello Time   2 sec  Max Age 20 sec  Forward Delay 15 sec',
      '',
      `  Bridge ID  Priority    ${br.prio}  (priority ${br.prio - v} sys-id-ext ${v})`,
      `             Address     ${br.mac}`,
      '             Hello Time   2 sec  Max Age 20 sec  Forward Delay 15 sec',
      '             Aging Time  300 sec',
      '',
      'Interface           Role Sts Cost      Prio.Nbr Type',
      '------------------- ---- --- --------- -------- --------------------------------',
    );
    for (const p of br.ports) c.out.push(stpRow(c, p, shortIf(p.port)));
  }
  if (!any) c.out.push(only !== undefined ? `Spanning tree instance(s) for vlan ${only} does not exist.` : 'No spanning tree instance exists.');
  c.out.push('');
}
const portNumOf = (c: Ctx, f: Iface) => stpNum(c.d, f);
function stpNum(d: Device, f: Iface) {
  if (f.kind === 'po') return 64 + Number(f.name.slice('Port-channel'.length));
  return d.ifaces.filter((x) => x.kind === 'phys').indexOf(f) + 1;
}

function showStpSummary(c: Ctx) {
  const rows: [string, number, number][] = [];
  const roots: string[] = [];
  for (const v of stpVlansOf(c)) {
    const br = stpVlan(c.st, v).get(c.d.name);
    if (!br || !br.ports.length) continue;
    if (!br.rootPort) roots.push(vlanTag(v));
    rows.push([vlanTag(v), br.ports.filter((p) => p.state !== 'FWD').length, br.ports.filter((p) => p.state === 'FWD').length]);
  }
  const en = (b: boolean | undefined) => (b ? 'enabled' : 'disabled');
  c.out.push(
    `Switch is in ${c.d.stp?.mode ?? 'pvst'} mode`,
    `Root bridge for: ${roots.length ? roots.join(', ') : 'none'}`,
    'Extended system ID                      is enabled',
    `Portfast Default                        is ${en(c.d.stp?.portfastDefault)}`,
    `PortFast BPDU Guard Default             is ${en(c.d.stp?.bpduguardDefault)}`,
    'Portfast BPDU Filter Default            is disabled',
    'Loopguard Default                       is disabled',
    'EtherChannel misconfig guard            is enabled',
    'UplinkFast                              is disabled',
    'BackboneFast                            is disabled',
    'Configured Pathcost method used is short',
    '',
    'Name                   Blocking Listening Learning Forwarding STP Active',
    '---------------------- -------- --------- -------- ---------- ----------',
  );
  for (const [n, b, f] of rows) c.out.push(`${pad(n, 23)}${padL(b, 8)}${padL(0, 10)}${padL(0, 9)}${padL(f, 11)}${padL(b + f, 11)}`);
  const tb = rows.reduce((a, r) => a + r[1], 0);
  const tf = rows.reduce((a, r) => a + r[2], 0);
  c.out.push('---------------------- -------- --------- -------- ---------- ----------', `${pad(`${rows.length} vlan${rows.length === 1 ? '' : 's'}`, 23)}${padL(tb, 8)}${padL(0, 10)}${padL(0, 9)}${padL(tf, 11)}${padL(tb + tf, 11)}`, '');
}

function showStpIf(c: Ctx) {
  const f = findIface(c.d, c.v[3]!);
  if (!f) throw new Invalid(c.at(3));
  const lg = f.kind === 'phys' ? logicalOf(c.st, c.d, f) : f;
  const rows: string[] = [];
  for (const v of stpVlansOf(c)) {
    const p = lg && stpVlan(c.st, v).get(c.d.name)?.ports.find((x) => x.port === lg.name);
    if (p) rows.push(stpRow(c, p, vlanTag(v)));
  }
  if (!rows.length) return void c.out.push(`no spanning tree info available for ${f.name}`);
  c.out.push('Vlan                Role Sts Cost      Prio.Nbr Type', '------------------- ---- --- --------- -------- --------------------------------', ...rows, '');
}

function showStpRoot(c: Ctx) {
  c.out.push(
    '                                        Root    Hello Max Fwd',
    'Vlan                   Root ID          Cost    Time  Age Dly  Root Port',
    '---------------- -------------------- --------- ----- --- ---  ------------',
  );
  for (const v of stpVlansOf(c)) {
    const br = stpVlan(c.st, v).get(c.d.name);
    if (!br || !br.ports.length) continue;
    c.out.push(`${pad(vlanTag(v), 17)}${pad(`${br.rootPrio} ${br.rootMac}`, 21)}${padL(br.rootCost, 9)}${padL(2, 6)}${padL(20, 4)}${padL(15, 4)}  ${br.rootPort ? shortIf(br.rootPort) : ''}`.trimEnd());
  }
}

function showEcSummary(c: Ctx) {
  const pos = c.d.ifaces.filter((f) => f.kind === 'po');
  c.out.push(
    'Flags:  D - down        P - bundled in port-channel',
    '        I - stand-alone s - suspended',
    '        H - Hot-standby (LACP only)',
    '        R - Layer3      S - Layer2',
    '        U - in use      f - failed to allocate aggregator',
    '',
    '        M - not in use, minimum links not met',
    '        u - unsuitable for bundling',
    '        w - waiting to be aggregated',
    '        d - default port',
    '',
    '        A - formed by Auto LAG',
    '',
    '',
    `Number of channel-groups in use: ${pos.length}`,
    `Number of aggregators:           ${pos.length}`,
    '',
    'Group  Port-channel  Protocol    Ports',
    '------+-------------+-----------+-----------------------------------------------',
  );
  for (const po of pos) {
    const g = Number(po.name.slice('Port-channel'.length));
    const ms = members(c.st, c.d, po, 'any');
    const proto = ms.length ? channelProto(ms[0].channel!.mode) : '-';
    const flag = `${po.switchport ? 'S' : 'R'}${linkUp(c.st, c.d, po) ? 'U' : 'D'}`;
    const list = ms.map((m) => pad(`${shortIf(m.name)}(${bundleState(c.st, c.d, m)})`, 12)).join('');
    c.out.push(`${pad(g, 7)}${pad(`Po${g}(${flag})`, 16)}${pad(proto, 10)}${list}`.trimEnd());
  }
  c.out.push('');
}

function cdpIf(name: string) {
  const s = shortIf(name);
  return s.replace(/^Gi/, 'Gig ').replace(/^Fa/, 'Fas ').replace(/^Po/, 'Port-channel ');
}
const caps = (d: Device) => (d.kind === 'router' ? 'R B S I' : d.kind === 'l3switch' ? 'R S I' : 'S I');
const capWords = (d: Device) => (d.kind === 'router' ? 'Router Source-Route-Bridge Switch IGMP' : d.kind === 'l3switch' ? 'Router Switch IGMP' : 'Switch IGMP');
function holdOf(a: string, b: string) {
  let h = 0;
  for (const ch of a + b) h = (h * 33 + ch.charCodeAt(0)) >>> 0;
  return 125 + (h % 50);
}
function mgmtIp(c: Ctx, d: Device, f: Iface) {
  if (f.ip && !isL2(f) && protoUp(c.st, d, f)) return f.ip;
  return l3Ifaces(c.st, d)[0]?.ip;
}
function neighbours(c: Ctx, proto: 'cdp' | 'lldp') {
  const out: { local: Iface; dev: Device; port: Iface }[] = [];
  for (const f of c.d.ifaces) {
    if (f.kind !== 'phys' || !physUp(c.st, c.d, f)) continue;
    if (proto === 'cdp' && f.cdp === false) continue;
    if (proto === 'lldp' && f.lldpRx === false) continue;
    const p = peerOf(c.st, c.d, f);
    if (!p || p[0].kind === 'host') continue;
    if (proto === 'cdp' && (p[0].cdp === false || p[1].cdp === false)) continue;
    if (proto === 'lldp' && (!p[0].lldp || p[1].lldpTx === false)) continue;
    out.push({ local: f, dev: p[0], port: p[1] });
  }
  return out;
}
const devId = (d: Device) => d.hostname + (d.extra.find((x) => x.startsWith('ip domain-name '))?.replace('ip domain-name ', '.') ?? '');

function showCdp(c: Ctx) {
  if (c.d.cdp === false) return void c.out.push('% CDP is not enabled');
  const detail = c.v.includes('detail');
  const onlyIf = c.v[3] && c.v[3] !== 'detail' ? c.v[3] : undefined;
  const ns = neighbours(c, 'cdp').filter((n) => !onlyIf || n.local.name === onlyIf);
  if (detail) {
    for (const n of ns) {
      const ip = mgmtIp(c, n.dev, n.port);
      const lp = logicalOf(c.st, n.dev, n.port);
      c.out.push(
        '-------------------------',
        `Device ID: ${devId(n.dev)}`,
        'Entry address(es): ',
        ...(ip ? [`  IP address: ${ip}`] : []),
        `Platform: cisco ${n.dev.model},  Capabilities: ${capWords(n.dev)} `,
        `Interface: ${n.local.name},  Port ID (outgoing port): ${n.port.name}`,
        `Holdtime : ${holdOf(c.d.name, n.dev.name)} sec`,
        '',
        'Version :',
        isSw(n.dev) ? `Cisco IOS Software, C${n.dev.kind === 'switch' ? '2960' : '3560'} Software, Version 15.2(7)E, RELEASE SOFTWARE (fc1)` : 'Cisco IOS XE Software, Version 16.09.05',
        '',
        'advertisement version: 2',
        ...(n.port.switchport && lp ? [`Native VLAN: ${opMode(c.st, n.dev, lp) === 'trunk' ? lp.nativeVlan : lp.accessVlan}`] : []),
        `Duplex: ${n.port.duplex ?? 'full'}`,
        'Management address(es): ',
        ...(ip ? [`  IP address: ${ip}`] : []),
        '',
      );
    }
    c.out.push('', `Total cdp entries displayed : ${ns.length}`);
    return;
  }
  c.out.push(
    'Capability Codes: R - Router, T - Trans Bridge, B - Source Route Bridge',
    '                  S - Switch, H - Host, I - IGMP, r - Repeater, P - Phone, ',
    '                  D - Remote, C - CVTA, M - Two-port Mac Relay ',
    '',
    'Device ID        Local Intrfce     Holdtme    Capability  Platform  Port ID',
  );
  for (const n of ns) c.out.push(`${pad(devId(n.dev).slice(0, 16), 17)}${pad(cdpIf(n.local.name), 18)}${pad(holdOf(c.d.name, n.dev.name), 11)}${padL(caps(n.dev), 10)}  ${pad(n.dev.model.slice(0, 9), 10)}${cdpIf(n.port.name)}`);
  c.out.push('', `Total cdp entries displayed : ${ns.length}`);
}

function showLldp(c: Ctx) {
  if (!c.d.lldp) return void c.out.push('% LLDP is not enabled');
  const ns = neighbours(c, 'lldp');
  const cap = (d: Device) => (d.kind === 'router' ? 'R' : d.kind === 'l3switch' ? 'B,R' : 'B');
  if (c.v[3] === 'detail') {
    for (const n of ns) {
      const ip = mgmtIp(c, n.dev, n.port);
      c.out.push(
        '------------------------------------------------',
        `Local Intf: ${shortIf(n.local.name)}`,
        `Chassis id: ${baseMac(n.dev)}`,
        `Port id: ${shortIf(n.port.name)}`,
        `Port Description: ${n.port.description ?? n.port.name}`,
        `System Name: ${devId(n.dev)}`,
        '',
        'System Description: ',
        isSw(n.dev) ? `Cisco IOS Software, C${n.dev.kind === 'switch' ? '2960' : '3560'} Software, Version 15.2(7)E, RELEASE SOFTWARE (fc1)` : 'Cisco IOS XE Software, Version 16.09.05',
        '',
        `Time remaining: ${holdOf(n.dev.name, c.d.name) - 60} seconds`,
        `System Capabilities: ${cap(n.dev)}`,
        `Enabled Capabilities: ${cap(n.dev)}`,
        'Management Addresses:',
        ...(ip ? [`    IP: ${ip}`] : ['    - not advertised']),
        'Auto Negotiation - supported, enabled',
        '',
      );
    }
    c.out.push('', `Total entries displayed: ${ns.length}`);
    return;
  }
  c.out.push(
    'Capability codes:',
    '    (R) Router, (B) Bridge, (T) Telephone, (C) DOCSIS Cable Device',
    '    (W) WLAN Access Point, (P) Repeater, (S) Station, (O) Other',
    '',
    'Device ID           Local Intf     Hold-time  Capability      Port ID',
  );
  for (const n of ns) c.out.push(`${pad(devId(n.dev).slice(0, 19), 20)}${pad(shortIf(n.local.name), 15)}${pad(120, 11)}${pad(cap(n.dev), 16)}${shortIf(n.port.name)}`);
  c.out.push('', `Total entries displayed: ${ns.length}`, '');
}

// ---------- stage 3: port security, errdisable recovery, ACLs, DHCP, DHCP snooping, DAI, telnet ----------

const NACL: Mode[] = ['nacl-std', 'nacl-ext'];
const IF2: Mode[] = ['if', 'ifrange'];
const MAC_RE = /^[0-9a-f]{4}\.[0-9a-f]{4}\.[0-9a-f]{4}$/i;
const psecOf = (f: Iface) => (f.psec ??= { on: false, max: 1, violation: 'shutdown', sticky: false, macs: [], count: 0 });
const dhcpOf = (d: Device) => (d.dhcp ??= { pools: {}, excluded: [], bindings: [] });
const snoopOf = (d: Device) => (d.snoop ??= { on: false, vlans: [], bindings: [] });
const daiOf = (d: Device) => (d.dai ??= { vlans: [], drops: {} });
const poolOf = (c: Ctx) => dhcpOf(c.d).pools[c.sess.pool!] ?? (dhcpOf(c.d).pools[c.sess.pool!] = {});

function setVlans(cur: number[], add: number[], no: boolean) {
  const s = new Set(cur);
  for (const v of add) no ? s.delete(v) : s.add(v);
  return [...s].sort((a, b) => a - b);
}

/** Parse and add one ACE; a bad word gets the '^' under it like IOS. */
function aceInto(c: Ctx, acl: Acl, action: 'permit' | 'deny', text: string, tok0: number, seq?: number) {
  const words = text.split(/\s+/).filter(Boolean);
  const r = parseAce(acl.kind, action, words);
  if (!r.e) {
    if (r.msg) return void c.out.push(`% ${r.msg}`);
    throw new Invalid(tok0 + r.bad!);
  }
  const err = addEntry(acl, r.e, seq);
  if (err) c.out.push(err);
}

CMDS.push(
  // --- access lists ---
  {
    p: ['access-list <n> {permit|deny} <line>', 'access-list <n> remark <line>'], noP: ['access-list <n>'], modes: CFG, kinds: ALLDEV,
    h: (c) => {
      const n = Number(c.v[1]);
      const kind = isStdNumber(n) ? 'standard' : isExtNumber(n) ? 'extended' : undefined;
      if (!kind) throw new Invalid(c.at(1));
      const acls = (c.d.acls ??= {});
      if (c.no) return void delete acls[String(n)];
      if (acls[String(n)] && acls[String(n)].kind !== kind) throw new Invalid(c.at(1));
      const acl: Acl = acls[String(n)] ?? { kind, named: false, entries: [] };
      if (c.v[2] === 'remark') addEntry(acl, { action: 'remark', text: c.v[3]!.slice(0, 100) });
      else aceInto(c, acl, c.v[2] as 'permit' | 'deny', c.v[3]!, c.at(3));
      if (acl.entries.length) acls[String(n)] = acl;
    },
  },
  {
    p: ['ip access-list {standard|extended} <word>'], noP: ['ip access-list {standard|extended} <word>'], modes: CFG, kinds: ALLDEV,
    h: (c) => {
      const kind = c.v[2] as 'standard' | 'extended';
      const name = c.v[3]!;
      if (/^\d+$/.test(name) && !(kind === 'standard' ? isStdNumber(+name) : isExtNumber(+name))) throw new Invalid(c.at(3));
      const acls = (c.d.acls ??= {});
      if (c.no) return void delete acls[name];
      const ex = acls[name];
      if (ex && ex.kind !== kind) return void c.out.push(`% A named ${ex.kind} IP access list with this name already exists`);
      acls[name] ??= { kind, named: !/^\d+$/.test(name), entries: [] };
      c.sess.acl = name;
      c.sess.mode = kind === 'standard' ? 'nacl-std' : 'nacl-ext';
    },
  },
  {
    p: ['{permit|deny} <line>', '<n> {permit|deny} <line>', 'remark <line>'], noP: ['<n>', '{permit|deny} <line>', 'remark <line>'], modes: NACL, kinds: ALLDEV,
    h: (c) => {
      const acl = c.d.acls?.[c.sess.acl ?? ''];
      if (!acl) return;
      if (c.v[0] === 'remark') {
        if (c.no) acl.entries = acl.entries.filter((e) => !(e.action === 'remark' && e.text === c.v[1]));
        else addEntry(acl, { action: 'remark', text: c.v[1]!.slice(0, 100) });
        return;
      }
      if (/^\d+$/.test(c.v[0]!)) {
        const seq = Number(c.v[0]);
        if (seq < 1 || seq > 2147483647) throw new Invalid(c.at(0));
        if (c.no) return void (acl.entries = acl.entries.filter((e) => e.seq !== seq));
        return aceInto(c, acl, c.v[1] as 'permit' | 'deny', c.v[2]!, c.at(2), seq);
      }
      if (c.no) {
        const r = parseAce(acl.kind, c.v[0] as 'permit' | 'deny', c.v[1]!.split(/\s+/));
        if (!r.e) throw new Invalid(c.at(1) + (r.bad ?? 0));
        const want = fmtAce(acl, { ...r.e, seq: 0, matches: 0 });
        acl.entries = acl.entries.filter((e) => fmtAce(acl, e) !== want);
        return;
      }
      aceInto(c, acl, c.v[0] as 'permit' | 'deny', c.v[1]!, c.at(1));
    },
  },
  {
    p: ['ip access-group <word> {in|out}'], noP: ['ip access-group <word> {in|out}', 'ip access-group {in|out}'], modes: IFM, kinds: ALLDEV,
    h: (c) =>
      eachIf(c, (f) => {
        if (isL2(f)) return void c.out.push('% Port ACLs on switch ports are not modelled in this simulator: apply the ACL to a routed interface, subinterface or SVI.');
        const dir = c.v[3] ?? c.v[2];
        const name = c.v[3] ? c.v[2] : undefined;
        if (dir === 'in') f.aclIn = c.no ? undefined : name;
        else f.aclOut = c.no ? undefined : name;
      }),
  },
  {
    p: ['access-class <word> {in|out}'], noP: ['access-class <word> {in|out}'], modes: ['line'], kinds: ALLDEV,
    h: (c) => lineSet(c, 'access-class', c.no ? undefined : `access-class ${c.v[1]} ${c.v[2]}`),
  },
  { p: ['show access-lists [<word>]', 'show ip access-lists [<word>]'], modes: EXEC, kinds: ALLDEV, h: (c) => showAcl(c) },
  { p: ['show ip interface', 'show ip interface <if>'], modes: EXEC, kinds: ALLDEV, h: (c) => showIpInterface(c) },

  // --- port security ---
  {
    p: ['switchport port-security'], noP: ['switchport port-security'], modes: IF2, kinds: SW,
    h: (c) =>
      eachIf(c, (f) => {
        needSwitchport(c, f);
        if (c.no) {
          if (f.psec) {
            f.psec.on = false;
            f.psec.macs = f.psec.macs.filter((m) => m.type !== 'dynamic');
            f.psec.count = 0;
          }
          return;
        }
        if (f.mode !== 'access' && f.mode !== 'trunk') return void c.out.push(`Command rejected: ${f.name} is a dynamic port.`);
        psecOf(f).on = true;
        c.d.mac = c.d.mac.filter((e) => e.port !== f.name);
      }),
  },
  {
    p: ['switchport port-security maximum <n>'], noP: ['switchport port-security maximum', 'switchport port-security maximum <n>'], modes: IF2, kinds: SW,
    h: (c) => {
      const n = c.no ? 1 : Number(c.v[3]);
      if (n < 1 || n > 8192) throw new Invalid(c.at(3));
      eachIf(c, (f) => {
        needSwitchport(c, f);
        const ps = psecOf(f);
        if (ps.macs.length > n) return void c.out.push('Maximum is less than number of currently secured mac-addresses.');
        ps.max = n;
      });
    },
  },
  {
    p: ['switchport port-security mac-address sticky', 'switchport port-security mac-address sticky <word>', 'switchport port-security mac-address <word>'],
    noP: ['switchport port-security mac-address sticky', 'switchport port-security mac-address sticky <word>', 'switchport port-security mac-address <word>'],
    modes: IF2, kinds: SW,
    h: (c) => {
      const sticky = c.v[3] === 'sticky';
      const mac = (sticky ? c.v[4] : c.v[3])?.toLowerCase();
      if (mac !== undefined && !MAC_RE.test(mac)) throw new Invalid(c.at(sticky ? 4 : 3));
      eachIf(c, (f) => {
        needSwitchport(c, f);
        const ps = psecOf(f);
        if (sticky && !mac) {
          ps.sticky = !c.no;
          // turning sticky on converts what was learned; turning it off makes sticky entries dynamic again
          for (const m of ps.macs) if (m.type === (c.no ? 'sticky' : 'dynamic')) m.type = c.no ? 'dynamic' : 'sticky';
          return;
        }
        if (c.no) return void (ps.macs = ps.macs.filter((m) => m.mac !== mac));
        const have = ps.macs.find((m) => m.mac === mac);
        if (have) return void (have.type = sticky ? 'sticky' : 'static');
        if (ps.macs.length >= ps.max) return void c.out.push(`Total secure mac-addresses on interface ${f.name} has reached maximum limit.`);
        ps.macs.push({ mac: mac!, vlan: f.accessVlan, type: sticky ? 'sticky' : 'static' });
      });
    },
  },
  {
    p: ['switchport port-security violation {protect|restrict|shutdown}'], noP: ['switchport port-security violation', 'switchport port-security violation {protect|restrict|shutdown}'], modes: IF2, kinds: SW,
    h: (c) => eachIf(c, (f) => needSwitchport(c, f) && void (psecOf(f).violation = c.no ? 'shutdown' : (c.v[3] as PortSecurity['violation']))),
  },
  {
    p: ['switchport port-security aging time <n>'], noP: ['switchport port-security aging time', 'switchport port-security aging time <n>'], modes: IF2, kinds: SW,
    h: (c) => eachIf(c, (f) => needSwitchport(c, f) && void (psecOf(f).aging = c.no ? undefined : Number(c.v[4]))),
  },
  { p: ['show port-security', 'show port-security interface <if>', 'show port-security address'], modes: EXEC, kinds: SW, h: (c) => showPsec(c) },
  {
    p: ['clear port-security {all|dynamic|sticky}', 'clear port-security {all|dynamic|sticky} interface <if>'], modes: PRIV, kinds: SW,
    h: (c) => {
      const which = c.v[2]!;
      for (const f of c.d.ifaces) {
        if (!f.psec || (c.v[4] && f.name !== c.v[4])) continue;
        f.psec.macs = f.psec.macs.filter((m) => !(which === 'all' ? m.type !== 'static' : m.type === which));
      }
    },
  },

  // --- errdisable recovery ---
  {
    p: ['errdisable recovery cause {all|bpduguard|psecure-violation|dhcp-rate-limit|arp-inspection|storm-control}'], noP: ['errdisable recovery cause {all|bpduguard|psecure-violation|dhcp-rate-limit|arp-inspection|storm-control}'], modes: CFG, kinds: SW,
    h: (c) => {
      const er = (c.d.errRecovery ??= { causes: [] });
      er.causes = er.causes.filter((x) => x !== c.v[3]);
      if (!c.no) er.causes.push(c.v[3]!);
    },
  },
  {
    p: ['errdisable recovery interval <n>'], noP: ['errdisable recovery interval', 'errdisable recovery interval <n>'], modes: CFG, kinds: SW,
    h: (c) => {
      const n = Number(c.v[3] ?? 300);
      if (!c.no && (n < 30 || n > 86400)) throw new Invalid(c.at(3));
      (c.d.errRecovery ??= { causes: [] }).interval = c.no ? undefined : n;
    },
  },
  { p: ['show errdisable recovery'], modes: EXEC, kinds: SW, h: (c) => showErrRecovery(c) },

  // --- DHCP server and relay ---
  {
    p: ['ip dhcp pool <word>'], noP: ['ip dhcp pool <word>'], modes: CFG, kinds: ALLDEV,
    h: (c) => {
      const dh = dhcpOf(c.d);
      const name = c.v[3]!;
      if (c.no) {
        delete dh.pools[name];
        dh.bindings = dh.bindings.filter((b) => b.pool !== name);
        return;
      }
      dh.pools[name] ??= {};
      c.sess.pool = name;
      c.sess.mode = 'dhcp';
    },
  },
  {
    p: ['network <ip> <mask>'], noP: ['network', 'network <ip> <mask>'], modes: ['dhcp'], kinds: ALLDEV,
    h: (c) => {
      const p = poolOf(c);
      if (c.no) return void (p.network = p.mask = undefined);
      if (!isMask(c.v[2]!)) throw new Invalid(c.at(2));
      p.network = network(c.v[1]!, c.v[2]!);
      p.mask = c.v[2];
    },
  },
  {
    p: ['default-router <line>', 'dns-server <line>'], noP: ['default-router', 'dns-server', 'default-router <line>', 'dns-server <line>'], modes: ['dhcp'], kinds: ALLDEV,
    h: (c) => {
      const p = poolOf(c);
      const key = c.v[0] === 'default-router' ? 'gw' : 'dns';
      if (c.no) return void (p[key] = undefined);
      const ips = c.v[1]!.split(/\s+/).filter(Boolean);
      const bad = ips.findIndex((x) => !isIp(x));
      if (bad >= 0 || ips.length > 8) throw new Invalid(c.at(1) + (bad >= 0 ? bad : 8));
      p[key] = ips;
    },
  },
  { p: ['domain-name <word>'], noP: ['domain-name', 'domain-name <word>'], modes: ['dhcp'], kinds: ALLDEV, h: (c) => void (poolOf(c).domain = c.no ? undefined : c.v[1]) },
  {
    p: ['lease <n> [<n>] [<n>]', 'lease infinite'], noP: ['lease', 'lease <n> [<n>] [<n>]', 'lease infinite'], modes: ['dhcp'], kinds: ALLDEV,
    h: (c) => void (poolOf(c).lease = c.no ? undefined : c.v.slice(1).filter((x) => x !== undefined).join(' ')),
  },
  {
    p: ['ip dhcp excluded-address <ip> [<ip>]'], noP: ['ip dhcp excluded-address <ip> [<ip>]'], modes: CFG, kinds: ALLDEV,
    h: (c) => {
      const a = c.v[3]!;
      const b = c.v[4] ?? a;
      if (ipToInt(b) < ipToInt(a)) throw new Invalid(c.at(4));
      const dh = dhcpOf(c.d);
      dh.excluded = dh.excluded.filter(([x, y]) => !(x === a && y === b));
      if (!c.no) dh.excluded.push([a, b]);
    },
  },
  { p: ['service dhcp'], noP: ['service dhcp'], modes: CFG, kinds: ALLDEV, h: (c) => void (dhcpOf(c.d).off = c.no || undefined) },
  { p: ['ip dhcp relay information trust-all'], noP: ['ip dhcp relay information trust-all'], modes: CFG, kinds: ALLDEV, h: (c) => void (dhcpOf(c.d).trustAll = !c.no || undefined) },
  {
    p: ['ip helper-address <ip>'], noP: ['ip helper-address', 'ip helper-address <ip>'], modes: IFM, kinds: L3,
    h: (c) =>
      eachIf(c, (f) => {
        if (isL2(f)) throw new Invalid(c.at(0));
        const ip = c.v[2];
        const next = c.no ? (ip ? (f.helper ?? []).filter((x) => x !== ip) : []) : [...new Set([...(f.helper ?? []), ip!])];
        f.helper = next.length ? next : undefined;
      }),
  },
  { p: ['ip dhcp relay information trusted'], noP: ['ip dhcp relay information trusted'], modes: IFM, kinds: L3, h: (c) => eachIf(c, (f) => void (f.relayTrusted = !c.no || undefined)) },
  { p: ['show ip dhcp binding', 'show ip dhcp binding <ip>'], modes: EXEC, kinds: ALLDEV, h: (c) => showDhcpBinding(c) },
  { p: ['show ip dhcp pool', 'show ip dhcp pool <word>'], modes: EXEC, kinds: ALLDEV, h: (c) => showDhcpPool(c) },
  {
    p: ['clear ip dhcp binding *', 'clear ip dhcp binding <ip>'], modes: PRIV, kinds: ALLDEV,
    h: (c) => {
      const dh = dhcpOf(c.d);
      dh.bindings = c.v[4] === '*' ? [] : dh.bindings.filter((b) => b.ip !== c.v[4]);
    },
  },

  // --- DHCP snooping and dynamic ARP inspection ---
  { p: ['ip dhcp snooping'], noP: ['ip dhcp snooping'], modes: CFG, kinds: SW, h: (c) => void (snoopOf(c.d).on = !c.no) },
  {
    p: ['ip dhcp snooping vlan <vlans>'], noP: ['ip dhcp snooping vlan <vlans>'], modes: CFG, kinds: SW,
    h: (c) => void (snoopOf(c.d).vlans = setVlans(snoopOf(c.d).vlans, parseVlanList(c.v[4]!)!, c.no)),
  },
  { p: ['ip dhcp snooping information option'], noP: ['ip dhcp snooping information option'], modes: CFG, kinds: SW, h: (c) => void (snoopOf(c.d).noOpt82 = c.no || undefined) },
  { p: ['ip dhcp snooping trust'], noP: ['ip dhcp snooping trust'], modes: IF2, kinds: SW, h: (c) => eachIf(c, (f) => needSwitchport(c, f) && void (f.snoopTrust = !c.no || undefined)) },
  {
    p: ['ip dhcp snooping limit rate <n>'], noP: ['ip dhcp snooping limit rate', 'ip dhcp snooping limit rate <n>'], modes: IF2, kinds: SW,
    h: (c) => eachIf(c, (f) => needSwitchport(c, f) && void (f.snoopRate = c.no ? undefined : Number(c.v[5]))),
  },
  {
    p: ['ip arp inspection vlan <vlans>'], noP: ['ip arp inspection vlan <vlans>'], modes: CFG, kinds: SW,
    h: (c) => void (daiOf(c.d).vlans = setVlans(daiOf(c.d).vlans, parseVlanList(c.v[4]!)!, c.no)),
  },
  { p: ['ip arp inspection trust'], noP: ['ip arp inspection trust'], modes: IF2, kinds: SW, h: (c) => eachIf(c, (f) => needSwitchport(c, f) && void (f.daiTrust = !c.no || undefined)) },
  { p: ['show ip dhcp snooping'], modes: EXEC, kinds: SW, h: (c) => showSnoop(c) },
  { p: ['show ip dhcp snooping binding'], modes: EXEC, kinds: SW, h: (c) => showSnoopBinding(c) },
  { p: ['show ip arp inspection', 'show ip arp inspection vlan <vlans>'], modes: EXEC, kinds: SW, h: (c) => showDai(c) },
  { p: ['show ip arp inspection interfaces'], modes: EXEC, kinds: SW, h: (c) => showDaiIfs(c) },
  { p: ['clear ip dhcp snooping binding *', 'clear ip dhcp snooping binding'], modes: PRIV, kinds: SW, h: (c) => void (snoopOf(c.d).bindings = []) },
  { p: ['clear ip arp inspection statistics'], modes: PRIV, kinds: SW, h: (c) => void (c.d.dai && ((c.d.dai.drops = {}), (c.d.dai.fwd = {}))) },

  // --- telnet (a connection test: the simulator does not open remote sessions) ---
  {
    p: ['telnet <ip> [<n>]'], modes: EXEC, kinds: ALLDEV,
    h: (c) => {
      const ip = c.v[1]!;
      const port = c.v[2] ? Number(c.v[2]) : 23;
      const r = tcpConnect(c.st, c.d, ip, port, c.now);
      const head = `Trying ${ip}${port !== 23 ? `, ${port}` : ''} ...`;
      if (r === 'refused') return void c.out.push(head, '% Connection refused by remote host', '');
      if (r === 'timeout') return void c.out.push(head, '% Connection timed out; remote host not responding', '');
      if (r === 'unreachable') return void c.out.push(head, '% Destination unreachable; gateway or host down', '');
      c.out.push(`${head} Open`, '');
      const target = Object.values(c.st.devices).find((d) => d.ifaces.some((f) => f.ip === ip));
      const vty = target?.lines.vty ?? [];
      const login = vty.find((l) => l.startsWith('login')) ?? 'login';
      if (port === 23 && target && target.kind !== 'host' && login === 'login' && !vty.some((l) => l.startsWith('password'))) c.out.push('', 'Password required, but none set', '');
      else c.out.push(`[Connected: TCP ${port} on ${target?.hostname ?? ip} accepted the connection. The simulator does not log in to remote devices: use their console.]`, '');
      c.out.push(`[Connection to ${ip} closed by foreign host]`);
    },
  },
);

// ---------- stage 3 show output ----------

function aclOrder(a: string, b: string) {
  const na = /^\d+$/.test(a);
  const nb = /^\d+$/.test(b);
  if (na && nb) return Number(a) - Number(b);
  if (na !== nb) return na ? -1 : 1;
  return a.localeCompare(b);
}

function showAcl(c: Ctx) {
  const name = c.v[1] === 'ip' ? c.v[3] : c.v[2];
  for (const k of Object.keys(c.d.acls ?? {}).sort(aclOrder)) {
    if (name && k !== name) continue;
    const acl = c.d.acls![k];
    c.out.push(`${acl.kind === 'standard' ? 'Standard' : 'Extended'} IP access list ${k}`);
    for (const e of acl.entries) {
      if (e.action === 'remark') continue;
      c.out.push(`    ${e.seq} ${fmtAce(acl, e)}${e.matches ? ` (${e.matches} match${e.matches === 1 ? '' : 'es'})` : ''}`);
    }
  }
}

function showIpInterface(c: Ctx) {
  const name = c.v[3];
  const list = name ? [findIface(c.d, name)] : c.d.ifaces;
  if (name && !list[0]) throw new Invalid(c.at(3));
  for (const f of list as Iface[]) {
    c.out.push(`${f.name} is ${lineStatus(c.st, c.d, f)}, line protocol is ${protoUp(c.st, c.d, f) ? 'up' : 'down'}`);
    if (isL2(f) || !f.ip || !f.mask) {
      c.out.push('  Internet protocol processing disabled');
      continue;
    }
    c.out.push(`  Internet address is ${f.ip}/${maskToLen(f.mask)}`, '  Broadcast address is 255.255.255.255', '  Address determined by setup command', '  MTU is 1500 bytes');
    const hs = f.helper ?? [];
    if (!hs.length) c.out.push('  Helper address is not set');
    else if (hs.length === 1) c.out.push(`  Helper address is ${hs[0]}`);
    else c.out.push(`  Helper addresses are ${hs[0]}`, ...hs.slice(1).map((h) => `                       ${h}`));
    c.out.push(
      '  Directed broadcast forwarding is disabled',
      '  Outgoing Common access list is not set ',
      `  Outgoing access list is ${f.aclOut ?? 'not set'}`,
      '  Inbound Common access list is not set ',
      `  Inbound  access list is ${f.aclIn ?? 'not set'}`,
      '  Proxy ARP is enabled',
      '  Local Proxy ARP is disabled',
      '  Security level is default',
      '  Split horizon is enabled',
      '  ICMP redirects are always sent',
      '  ICMP unreachables are always sent',
      '  ICMP mask replies are never sent',
    );
  }
}

const VIOL = { shutdown: 'Shutdown', restrict: 'Restrict', protect: 'Protect' } as const;
const PSEC_TAIL = ['Total Addresses in System (excluding one mac per port)     : ', 'Max Addresses limit in System (excluding one mac per port) : 4096'];

function showPsec(c: Ctx) {
  const ports = c.d.ifaces.filter((f) => f.psec?.on);
  const extra = ports.reduce((n, f) => n + Math.max(0, f.psec!.macs.length - 1), 0);
  if (c.v[2] === 'interface') {
    const f = findIface(c.d, c.v[3]!);
    if (!f) throw new Invalid(c.at(3));
    const ps = f.psec;
    const on = !!ps?.on;
    const status = !on ? 'Secure-down' : f.errDisabled === 'psecure-violation' ? 'Secure-shutdown' : linkUp(c.st, c.d, f) ? 'Secure-up' : 'Secure-down';
    const p = ps ?? { max: 1, violation: 'shutdown', macs: [], count: 0, sticky: false, on: false };
    c.out.push(
      `Port Security              : ${on ? 'Enabled' : 'Disabled'}`,
      `Port Status                : ${status}`,
      `Violation Mode             : ${VIOL[p.violation]}`,
      `Aging Time                 : ${ps?.aging ?? 0} mins`,
      'Aging Type                 : Absolute',
      'SecureStatic Address Aging : Disabled',
      `Maximum MAC Addresses      : ${p.max}`,
      `Total MAC Addresses        : ${p.macs.length}`,
      `Configured MAC Addresses   : ${p.macs.filter((m) => m.type === 'static').length}`,
      `Sticky MAC Addresses       : ${p.macs.filter((m) => m.type === 'sticky').length}`,
      `Last Source Address:Vlan   : ${ps?.last ?? '0000.0000.0000:0'}`,
      `Security Violation Count   : ${p.count}`,
      '',
    );
    return;
  }
  if (c.v[2] === 'address') {
    c.out.push(
      '               Secure Mac Address Table',
      '-----------------------------------------------------------------------------',
      'Vlan    Mac Address       Type                          Ports   Remaining Age',
      '                                                                   (mins)    ',
      '----    -----------       ----                          -----   -------------',
    );
    for (const f of ports) {
      for (const m of f.psec!.macs) {
        const type = m.type === 'static' ? 'SecureConfigured' : m.type === 'sticky' ? 'SecureSticky' : 'SecureDynamic';
        c.out.push(`${padL(m.vlan, 4)}    ${pad(m.mac, 18)}${pad(type, 30)}${pad(shortIf(f.name), 8)}    -`);
      }
    }
    c.out.push('-----------------------------------------------------------------------------', PSEC_TAIL[0] + extra, PSEC_TAIL[1], '');
    return;
  }
  c.out.push(
    'Secure Port  MaxSecureAddr  CurrentAddr  SecurityViolation  Security Action',
    '                (Count)       (Count)          (Count)',
    '---------------------------------------------------------------------------',
  );
  for (const f of ports) {
    const p = f.psec!;
    c.out.push(`${padL(shortIf(f.name), 11)}${padL(p.max, 15)}${padL(p.macs.length, 13)}${padL(p.count, 19)}${padL(VIOL[p.violation], 17)}`);
  }
  c.out.push('---------------------------------------------------------------------------', PSEC_TAIL[0] + extra, PSEC_TAIL[1], '');
}

const ERR_CAUSES = ['arp-inspection', 'bpduguard', 'channel-misconfig', 'dhcp-rate-limit', 'link-flap', 'psecure-violation', 'security-violation', 'storm-control', 'udld'];
function showErrRecovery(c: Ctx) {
  const er = c.d.errRecovery ?? { causes: [] };
  const on = (k: string) => er.causes.includes('all') || er.causes.includes(k);
  c.out.push('ErrDisable Reason            Timer Status', '-----------------            --------------');
  for (const k of ERR_CAUSES) c.out.push(`${pad(k, 29)}${on(k) ? 'Enabled' : 'Disabled'}`);
  const iv = er.interval ?? 300;
  c.out.push('', `Timer interval: ${iv} seconds`, '', 'Interfaces that will be enabled at the next timeout:', '');
  const due = c.d.ifaces.filter((f) => f.errDisabled && on(f.errDisabled));
  if (due.length) {
    c.out.push('Interface       Errdisable reason       Time left(sec)', '---------       -----------------       --------------');
    for (const f of due) c.out.push(`${pad(shortIf(f.name), 16)}${pad(f.errDisabled!, 24)}${padL(Math.max(0, Math.ceil((iv * 1000 - (c.now - (f.errAt ?? c.now))) / 1000)), 14)}`);
    c.out.push('');
  }
}

const clientId = (mac: string) => ('01' + mac.replace(/\./g, '')).replace(/(.{4})(?=.)/g, '$1.');
function leaseEnd(c: Ctx, at: number, lease?: string) {
  if (lease === 'infinite') return 'Infinite';
  const [d = '1', h = '0', m = '0'] = (lease ?? '1').split(' ');
  const t = new Date(at + ((+d * 24 + +h) * 60 + +m) * 60000);
  const mon = t.toUTCString().slice(8, 11);
  const hh = t.getUTCHours() % 12 || 12;
  return `${mon} ${String(t.getUTCDate()).padStart(2, '0')} ${t.getUTCFullYear()} ${String(hh).padStart(2, '0')}:${String(t.getUTCMinutes()).padStart(2, '0')} ${t.getUTCHours() < 12 ? 'AM' : 'PM'}`;
}

function showDhcpBinding(c: Ctx) {
  const dh = c.d.dhcp;
  c.out.push('Bindings from all pools not associated with VRF:', 'IP address          Client-ID/              Lease expiration        Type', '                    Hardware address/', '                    User name');
  for (const b of [...(dh?.bindings ?? [])].sort((x, y) => ipToInt(x.ip) - ipToInt(y.ip))) {
    if (c.v[4] && b.ip !== c.v[4]) continue;
    c.out.push(`${pad(b.ip, 20)}${pad(clientId(b.mac), 24)}${pad(leaseEnd(c, b.at, dh!.pools[b.pool]?.lease), 24)}Automatic`);
  }
}

function showDhcpPool(c: Ctx) {
  const dh = c.d.dhcp;
  for (const [name, p] of Object.entries(dh?.pools ?? {})) {
    if (c.v[4] && name !== c.v[4]) continue;
    const leased = dh!.bindings.filter((b) => b.pool === name);
    c.out.push('', `Pool ${name} :`, ' Utilization mark (high/low)    : 100 / 0', ' Subnet size (first/next)       : 0 / 0 ');
    if (!p.network || !p.mask) {
      c.out.push(' Total addresses                : 0', ` Leased addresses               : ${leased.length}`, ' Pending event                  : none', ' 0 subnet is currently in the pool');
      continue;
    }
    const size = 2 ** (32 - maskToLen(p.mask));
    const first = intToIp(ipToInt(p.network) + 1);
    const last = intToIp(ipToInt(p.network) + size - 2);
    const next = leased.length ? intToIp(Math.max(...leased.map((b) => ipToInt(b.ip))) + 1) : first;
    c.out.push(
      ` Total addresses                : ${size - 2}`,
      ` Leased addresses               : ${leased.length}`,
      ' Pending event                  : none',
      ' 1 subnet is currently in the pool :',
      ' Current index        IP address range                    Leased addresses',
      ` ${pad(next, 21)}${pad(first, 17)}- ${pad(last, 18)}${leased.length}`,
    );
  }
}

function showSnoop(c: Ctx) {
  const sn = c.d.snoop;
  const on = !!sn?.on;
  const vl = sn?.vlans ?? [];
  c.out.push(
    `Switch DHCP snooping is ${on ? 'enabled' : 'disabled'}`,
    'Switch DHCP gleaning is disabled',
    'DHCP snooping is configured on following VLANs:',
    vl.length ? formatVlanList(vl) : 'none',
    'DHCP snooping is operational on following VLANs:',
    on && vl.length ? formatVlanList(vl.filter((v) => vlanExists(c.d, v))) || 'none' : 'none',
    'DHCP snooping is configured on the following L3 Interfaces:',
    '',
    `Insertion of option 82 is ${sn?.noOpt82 ? 'disabled' : 'enabled'}`,
    '   circuit-id default format: vlan-mod-port',
    `   remote-id: ${baseMac(c.d)} (MAC)`,
    'Option 82 on untrusted port is not allowed',
    'Verification of hwaddr field is enabled',
    'Verification of giaddr field is enabled',
    'DHCP snooping trust/rate is configured on the following Interfaces:',
    '',
    'Interface                  Trusted    Allow option    Rate limit (pps)',
    '-----------------------    -------    ------------    ----------------   ',
  );
  for (const f of c.d.ifaces.filter((x) => x.snoopTrust || x.snoopRate)) {
    c.out.push(`${pad(f.name, 27)}${pad(f.snoopTrust ? 'yes' : 'no', 11)}${pad(f.snoopTrust ? 'yes' : 'no', 16)}${f.snoopRate ?? 'unlimited'}`, '  Custom circuit-ids:');
  }
}

function showSnoopBinding(c: Ctx) {
  const bs = c.d.snoop?.bindings ?? [];
  c.out.push('MacAddress          IpAddress        Lease(sec)  Type           VLAN  Interface', '------------------  ---------------  ----------  -------------  ----  --------------------');
  for (const b of bs) {
    const mac = b.mac.replace(/\./g, '').replace(/(..)(?=.)/g, '$1:').toUpperCase();
    c.out.push(`${pad(mac, 20)}${pad(b.ip, 17)}${pad(Math.max(0, 86400 - Math.floor((c.now - b.at) / 1000)), 12)}${pad('dhcp-snooping', 15)}${pad(b.vlan, 6)}${b.port}`);
  }
  c.out.push(`Total number of bindings: ${bs.length}`, '');
}

function showDai(c: Ctx) {
  const dai = c.d.dai ?? { vlans: [], drops: {} };
  const want = c.v[5] ? (parseVlanList(c.v[5]) ?? []) : dai.vlans;
  c.out.push('', 'Source Mac Validation      : Disabled', 'Destination Mac Validation : Disabled', 'IP Address Validation      : Disabled', '');
  c.out.push(' Vlan     Configuration    Operation   ACL Match          Static ACL', ' ----     -------------    ---------   ---------          ----------');
  for (const v of want) {
    const conf = dai.vlans.includes(v);
    c.out.push(`${padL(v, 5)}     ${pad(conf ? 'Enabled' : 'Disabled', 17)}${conf && vlanExists(c.d, v) ? 'Active' : 'Inactive'}`);
  }
  c.out.push('', ' Vlan     ACL Logging      DHCP Logging      Probe Logging', ' ----     -----------      ------------      -------------');
  for (const v of want) c.out.push(`${padL(v, 5)}     ${pad('Deny', 17)}${pad('Deny', 18)}Off`);
  c.out.push('', ' Vlan      Forwarded        Dropped     DHCP Drops      ACL Drops', ' ----      ---------        -------     ----------      ---------');
  for (const v of want) {
    const dr = dai.drops[String(v)] ?? 0;
    c.out.push(`${padL(v, 5)}${padL(dai.fwd?.[String(v)] ?? 0, 15)}${padL(dr, 15)}${padL(dr, 15)}${padL(0, 15)}`);
  }
  c.out.push('');
}

function showDaiIfs(c: Ctx) {
  c.out.push('', ' Interface        Trust State     Rate (pps)    Burst Interval', ' ---------------  -----------     ----------    --------------');
  for (const f of c.d.ifaces.filter((x) => x.kind === 'phys' && x.switchport)) {
    c.out.push(` ${pad(shortIf(f.name), 17)}${pad(f.daiTrust ? 'Trusted' : 'Untrusted', 16)}${padL(f.daiTrust ? 'None' : 15, 10)}${padL(f.daiTrust ? 'N/A' : 1, 18)}`);
  }
  c.out.push('');
}

/** Global running-config lines for stage 3 features. */
function stage3Global(d: Device): string[] {
  const l: string[] = [];
  const dh = d.dhcp;
  if (dh?.off) l.push('no service dhcp');
  for (const [a, b] of dh?.excluded ?? []) l.push(`ip dhcp excluded-address ${a}${b !== a ? ' ' + b : ''}`);
  if (dh?.trustAll) l.push('ip dhcp relay information trust-all');
  for (const [name, p] of Object.entries(dh?.pools ?? {})) {
    l.push('!', `ip dhcp pool ${name}`);
    if (p.network) l.push(` network ${p.network} ${p.mask}`);
    if (p.gw) l.push(` default-router ${p.gw.join(' ')} `);
    if (p.dns) l.push(` dns-server ${p.dns.join(' ')} `);
    if (p.domain) l.push(` domain-name ${p.domain}`);
    if (p.lease) l.push(` lease ${p.lease}`);
  }
  if (dh && (dh.excluded.length || Object.keys(dh.pools).length)) l.push('!');
  const sn = d.snoop;
  if (sn?.vlans.length) l.push(`ip dhcp snooping vlan ${formatVlanList(sn.vlans)}`);
  if (sn?.noOpt82) l.push('no ip dhcp snooping information option');
  if (sn?.on) l.push('ip dhcp snooping');
  if (d.dai?.vlans.length) l.push(`ip arp inspection vlan ${formatVlanList(d.dai.vlans)}`);
  for (const k of d.errRecovery?.causes ?? []) l.push(`errdisable recovery cause ${k}`);
  if (d.errRecovery?.interval) l.push(`errdisable recovery interval ${d.errRecovery.interval}`);
  return l;
}

function stage3Acls(d: Device): string[] {
  const l: string[] = [];
  const acls = d.acls ?? {};
  const keys = Object.keys(acls).sort(aclOrder);
  for (const k of keys.filter((x) => !acls[x].named)) for (const e of acls[k].entries) l.push(`access-list ${k} ${cfgAce(acls[k], e)}`);
  for (const k of keys.filter((x) => acls[x].named)) {
    l.push(`ip access-list ${acls[k].kind} ${k}`);
    for (const e of acls[k].entries) l.push(` ${cfgAce(acls[k], e)}`);
  }
  if (keys.length) l.push('!');
  return l;
}

function stage3If(d: Device, f: Iface): string[] {
  const l: string[] = [];
  const ps = f.psec;
  if (ps) {
    if (ps.max !== 1) l.push(` switchport port-security maximum ${ps.max}`);
    if (ps.violation !== 'shutdown') l.push(` switchport port-security violation ${ps.violation}`);
    if (ps.aging) l.push(` switchport port-security aging time ${ps.aging}`);
    if (ps.sticky) l.push(' switchport port-security mac-address sticky');
    for (const m of ps.macs) if (m.type === 'sticky') l.push(` switchport port-security mac-address sticky ${m.mac}`);
    for (const m of ps.macs) if (m.type === 'static') l.push(` switchport port-security mac-address ${m.mac}`);
    if (ps.on) l.push(' switchport port-security');
  }
  if (f.aclIn) l.push(` ip access-group ${f.aclIn} in`);
  if (f.aclOut) l.push(` ip access-group ${f.aclOut} out`);
  for (const h of f.helper ?? []) l.push(` ip helper-address ${h}`);
  if (f.relayTrusted) l.push(' ip dhcp relay information trusted');
  if (f.daiTrust) l.push(' ip arp inspection trust');
  if (f.snoopRate) l.push(` ip dhcp snooping limit rate ${f.snoopRate}`);
  if (f.snoopTrust) l.push(' ip dhcp snooping trust');
  void d;
  return l;
}

// ---------- stage 4: NAT/PAT, HSRP, NTP, syslog, SNMP, SSH and AAA ----------

const natOf = (d: Device) => (d.nat ??= { statics: [], rules: [], pools: {}, trans: [], hits: 0, misses: 0 });
const LEVELS = SEVERITY;
const levelOf = (w: string | undefined, dflt: number) => (w === undefined ? dflt : /^\d$/.test(w) ? Number(w) : LEVELS.indexOf(w));
const hsrpOf = (f: Iface, g: string) => ((f.hsrp ??= {})[g] ??= {});
const LEVEL_KW = `{${LEVELS.join('|')}|0|1|2|3|4|5|6|7}`;

CMDS.push(
  // --- NAT ---
  { p: ['ip nat {inside|outside}'], noP: ['ip nat {inside|outside}'], modes: IFM, kinds: L3, h: (c) => eachIf(c, (f) => void (f.natSide = c.no ? undefined : (c.v[2] as 'inside' | 'outside'))) },
  {
    p: ['ip nat inside source static <ip> <ip>', 'ip nat inside source static {tcp|udp} <ip> <n> <ip> <n>'],
    noP: ['ip nat inside source static <ip> <ip>', 'ip nat inside source static {tcp|udp} <ip> <n> <ip> <n>'], modes: CFG, kinds: L3,
    h: (c) => {
      const nat = natOf(c.d);
      const port = c.v[5] === 'tcp' || c.v[5] === 'udp';
      const e = port ? { proto: c.v[5] as 'tcp' | 'udp', local: c.v[6]!, lport: Number(c.v[7]), global: c.v[8]!, gport: Number(c.v[9]) } : { local: c.v[5]!, global: c.v[6]! };
      const same = (x: NatConfig['statics'][number]) => x.local === e.local && x.global === e.global && x.proto === (e as any).proto && x.lport === (e as any).lport;
      if (c.no) {
        nat.statics = nat.statics.filter((x) => !same(x));
        nat.trans = nat.trans.filter((t) => !(t.il === e.local && t.ig === e.global));
        return;
      }
      if (!port && nat.statics.some((x) => !x.proto && x.local === e.local && x.global !== e.global)) return void c.out.push(`% ${e.local} already mapped (${e.local} -> ${nat.statics.find((x) => x.local === e.local)!.global})`);
      if (!port && nat.statics.some((x) => !x.proto && x.global === e.global && x.local !== e.local)) return void c.out.push(`% similar static entry (${nat.statics.find((x) => x.global === e.global)!.local} -> ${e.global}) already exists`);
      if (!nat.statics.some(same)) nat.statics.push(e);
      if (!port && !nat.trans.some((t) => t.static && t.il === e.local)) nat.trans.push({ proto: 'any', il: e.local, ig: e.global, static: true, at: c.now });
    },
  },
  {
    p: ['ip nat inside source list <word> interface <if> [overload]', 'ip nat inside source list <word> pool <word> [overload]'],
    noP: ['ip nat inside source list <word> interface <if> [overload]', 'ip nat inside source list <word> pool <word> [overload]'], modes: CFG, kinds: L3,
    h: (c) => {
      const nat = natOf(c.d);
      const acl = c.v[5]!;
      const viaIf = c.v[6] === 'interface';
      const r = { acl, iface: viaIf ? c.v[7] : undefined, pool: viaIf ? undefined : c.v[7], overload: c.v[8] === 'overload' };
      nat.rules = nat.rules.filter((x) => x.acl !== acl);
      if (!c.no) nat.rules.push(r);
      else nat.trans = nat.trans.filter((t) => t.static);
    },
  },
  {
    p: ['ip nat pool <word> <ip> <ip> netmask <mask>', 'ip nat pool <word> <ip> <ip> prefix-length <n>'], noP: ['ip nat pool <word>', 'ip nat pool <word> <ip> <ip> netmask <mask>', 'ip nat pool <word> <ip> <ip> prefix-length <n>'], modes: CFG, kinds: L3,
    h: (c) => {
      const nat = natOf(c.d);
      const name = c.v[3]!;
      if (c.no) return void delete nat.pools[name];
      const mask = c.v[6] === 'netmask' ? c.v[7]! : lenToMask(Number(c.v[7]));
      if (!isMask(mask)) throw new Invalid(c.at(7));
      if (ipToInt(c.v[5]!) < ipToInt(c.v[4]!)) return void c.out.push('%End address less than starting address');
      if (!sameNet(c.v[4]!, c.v[5]!, mask)) return void c.out.push('%Start and end addresses on different subnets');
      nat.pools[name] = { start: c.v[4]!, end: c.v[5]!, mask };
    },
  },
  { p: ['show ip nat translations', 'show ip nat translations verbose'], modes: EXEC, kinds: L3, h: (c) => showNatTrans(c) },
  { p: ['show ip nat statistics'], modes: EXEC, kinds: L3, h: (c) => showNatStats(c) },
  {
    p: ['clear ip nat translation *'], modes: PRIV, kinds: L3,
    h: (c) => {
      const nat = c.d.nat;
      if (nat) nat.trans = nat.trans.filter((t) => t.static);
    },
  },
  { p: ['clear ip nat statistics'], modes: PRIV, kinds: L3, h: (c) => void (c.d.nat && ((c.d.nat.hits = 0), (c.d.nat.misses = 0))) },

  // --- HSRP ---
  {
    p: ['standby <n> ip <ip>', 'standby <n> ip'], noP: ['standby <n> ip', 'standby <n> ip <ip>'], modes: IFM, kinds: L3,
    h: (c) =>
      eachIf(c, (f) => {
        const n = Number(c.v[1]);
        if (n > (f.hsrpVer === 2 ? 4095 : 255)) throw new Invalid(c.at(1));
        if (!f.ip) return void c.out.push(`% Warning: address is not within a subnet on this interface`);
        const g = hsrpOf(f, String(n));
        if (c.no) return void (f.hsrp && delete f.hsrp[String(n)]);
        if (c.v[3] && !sameNet(c.v[3], f.ip, f.mask!)) return void c.out.push(`% Warning: address is not within a subnet on this interface`);
        if (c.v[3] === f.ip) return void c.out.push(`% address ${f.ip} in use by ${f.name}`);
        g.ip = c.v[3];
      }),
  },
  {
    p: ['standby <n> priority <n>'], noP: ['standby <n> priority', 'standby <n> priority <n>'], modes: IFM, kinds: L3,
    h: (c) => {
      const p = Number(c.v[3] ?? 100);
      if (p > 255) throw new Invalid(c.at(3));
      eachIf(c, (f) => void (hsrpOf(f, c.v[1]!).prio = c.no ? undefined : p));
    },
  },
  { p: ['standby <n> preempt'], noP: ['standby <n> preempt'], modes: IFM, kinds: L3, h: (c) => eachIf(c, (f) => void (hsrpOf(f, c.v[1]!).preempt = !c.no || undefined)) },
  {
    p: ['standby <n> track <if> [<n>]', 'standby <n> track <if> decrement <n>'], noP: ['standby <n> track <if>'], modes: IFM, kinds: L3,
    h: (c) =>
      eachIf(c, (f) => {
        const g = hsrpOf(f, c.v[1]!);
        const ifn = c.v[3]!;
        g.track = (g.track ?? []).filter((t) => t.iface !== ifn);
        if (!c.no) g.track.push({ iface: ifn, dec: Number(c.v[5] ?? c.v[4] ?? 10) });
        if (!g.track.length) g.track = undefined;
      }),
  },
  { p: ['standby version {1|2}'], noP: ['standby version'], modes: IFM, kinds: L3, h: (c) => eachIf(c, (f) => void (f.hsrpVer = !c.no && c.v[2] === '2' ? 2 : undefined)) },
  { p: ['show standby', 'show standby brief', 'show standby <if>', 'show standby <if> brief'], modes: EXEC, kinds: L3, h: (c) => showStandby(c) },

  // --- NTP and clock ---
  {
    p: ['ntp server <ip>'], noP: ['ntp server <ip>'], modes: CFG, kinds: ALLDEV,
    h: (c) => {
      const n = (c.d.ntp ??= { servers: [] });
      n.servers = n.servers.filter((x) => x !== c.v[2]);
      if (!c.no) n.servers.push(c.v[2]!);
    },
  },
  {
    p: ['ntp master [<n>]'], noP: ['ntp master'], modes: CFG, kinds: ALLDEV,
    h: (c) => {
      const s = Number(c.v[2] ?? 8);
      if (s < 1 || s > 15) throw new Invalid(c.at(2));
      (c.d.ntp ??= { servers: [] }).master = c.no ? undefined : s;
    },
  },
  {
    p: ['clock timezone <word> <word> [<n>]'], noP: ['clock timezone'], modes: CFG, kinds: ALLDEV,
    h: (c) => {
      const h = Number(c.v[3]);
      if (!Number.isInteger(h) || h < -23 || h > 23) throw new Invalid(c.at(3));
      (c.d.ntp ??= { servers: [] }).tz = c.no ? undefined : [c.v[2]!, h, Number(c.v[4] ?? 0)];
    },
  },
  { p: ['clock set <line>'], modes: PRIV, kinds: ALLDEV, h: () => {} },
  { p: ['show ntp status'], modes: EXEC, kinds: ALLDEV, h: (c) => showNtpStatus(c) },
  { p: ['show ntp associations'], modes: EXEC, kinds: ALLDEV, h: (c) => showNtpAssoc(c) },

  // --- syslog ---
  {
    p: ['logging host <ip>', 'logging <ip>'], noP: ['logging host <ip>', 'logging <ip>'], modes: CFG, kinds: ALLDEV,
    h: (c) => {
      const ip = c.v[2] ?? c.v[1];
      const lg = (c.d.logging ??= { hosts: [] });
      lg.hosts = lg.hosts.filter((x) => x !== ip);
      if (!c.no) lg.hosts.push(ip!);
    },
  },
  { p: [`logging trap ${LEVEL_KW}`], noP: ['logging trap'], modes: CFG, kinds: ALLDEV, h: (c) => void ((c.d.logging ??= { hosts: [] }).trap = c.no ? undefined : levelOf(c.v[2], 6)) },
  {
    p: ['logging buffered [<n>]', `logging buffered ${LEVEL_KW}`, `logging buffered <n> ${LEVEL_KW}`], noP: ['logging buffered'], modes: CFG, kinds: ALLDEV,
    h: (c) => {
      const lvl = c.v.slice(2).find((x) => x !== undefined && (LEVELS.includes(x) || /^\d$/.test(x)));
      (c.d.logging ??= { hosts: [] }).buffered = c.no ? undefined : levelOf(lvl, 7);
    },
  },
  { p: [`logging console [${LEVEL_KW}]`], noP: ['logging console'], modes: CFG, kinds: ALLDEV, h: (c) => void ((c.d.logging ??= { hosts: [] }).console = c.no ? -1 : levelOf(c.v[2], 7)) },
  { p: ['show logging'], modes: EXEC, kinds: ALLDEV, h: (c) => showLogging(c) },
  { p: ['clear logging'], modes: PRIV, kinds: ALLDEV, h: (c) => void (c.d.log = []) },

  // --- SNMP ---
  {
    p: ['snmp-server community <word>', 'snmp-server community <word> {ro|rw}', 'snmp-server community <word> {ro|rw} <word>'], noP: ['snmp-server community <word>', 'snmp-server community <word> {ro|rw}', 'snmp-server community <word> {ro|rw} <word>'], modes: CFG, kinds: ALLDEV,
    h: (c) => {
      const sn = (c.d.snmp ??= { communities: {}, hosts: [] });
      if (c.no) return void delete sn.communities[c.v[2]!];
      sn.communities[c.v[2]!] = { mode: (c.v[3] as 'ro' | 'rw') ?? 'ro', acl: c.v[4] };
    },
  },
  { p: ['snmp-server location <line>'], noP: ['snmp-server location', 'snmp-server location <line>'], modes: CFG, kinds: ALLDEV, h: (c) => void ((c.d.snmp ??= { communities: {}, hosts: [] }).location = c.no ? undefined : c.v[2]) },
  { p: ['snmp-server contact <line>'], noP: ['snmp-server contact', 'snmp-server contact <line>'], modes: CFG, kinds: ALLDEV, h: (c) => void ((c.d.snmp ??= { communities: {}, hosts: [] }).contact = c.no ? undefined : c.v[2]) },
  {
    p: ['snmp-server host <ip> version {1|2c} <word>', 'snmp-server host <ip> <word>'], noP: ['snmp-server host <ip>', 'snmp-server host <ip> version {1|2c} <word>', 'snmp-server host <ip> <word>'], modes: CFG, kinds: ALLDEV,
    h: (c) => {
      const sn = (c.d.snmp ??= { communities: {}, hosts: [] });
      sn.hosts = sn.hosts.filter((h) => h.ip !== c.v[2]);
      if (!c.no) sn.hosts.push({ ip: c.v[2]!, ver: c.v[3] === 'version' ? c.v[4]! : '1', community: c.v[3] === 'version' ? c.v[5]! : c.v[3]! });
    },
  },
  { p: ['snmp-server enable traps [<line>]'], noP: ['snmp-server enable traps [<line>]'], modes: CFG, kinds: ALLDEV, h: (c) => extraLine(c, 'snmp-server enable traps', c.v[3] ?? '') },
  { p: ['show snmp community'], modes: EXEC, kinds: ALLDEV, h: (c) => showSnmpCommunity(c) },
  { p: ['show snmp location', 'show snmp contact'], modes: EXEC, kinds: ALLDEV, h: (c) => void c.out.push(c.v[2] === 'location' ? (c.d.snmp?.location ?? '') : (c.d.snmp?.contact ?? '')) },
  { p: ['show snmp host'], modes: EXEC, kinds: ALLDEV, h: (c) => showSnmpHost(c) },

  // --- SSH and AAA ---
  {
    p: ['crypto key generate rsa', 'crypto key generate rsa modulus <n>', 'crypto key generate rsa general-keys modulus <n>'], modes: CFG, kinds: ALLDEV,
    h: (c) => {
      if (c.d.hostname === 'Router' || c.d.hostname === 'Switch') return void c.out.push(`% Please define a hostname other than ${c.d.hostname}.`);
      const dom = c.d.extra.find((x) => x.startsWith('ip domain-name '))?.slice(15);
      if (!dom) return void c.out.push('% Please define a domain-name first.');
      const bits = Number(c.v[c.v.length - 1] && /^\d+$/.test(c.v[c.v.length - 1]!) ? c.v[c.v.length - 1] : 512);
      if (bits < 360 || bits > 4096) throw new Invalid(c.at(c.v.length - 1));
      const name = `${c.d.hostname}.${dom}`;
      const had = !!c.d.ssh?.modulus;
      if (had) c.out.push(`% You already have RSA keys defined named ${name}.`, '% They will be replaced.', '');
      c.out.push(`The name for the keys will be: ${name}`);
      if (c.v.length === 4) c.out.push('Choose the size of the key modulus in the range of 360 to 4096 for your', '  General Purpose Keys. Choosing a key modulus greater than 512 may take', '  a few minutes.', '', `How many bits in the modulus [512]: 512`);
      c.out.push(`% Generating ${bits} bit RSA keys, keys will be non-exportable...`, '[OK] (elapsed time was 1 seconds)', '');
      const ssh = (c.d.ssh ??= {});
      ssh.modulus = bits;
      ssh.on = true;
      const l = `*${timestamp(c.now)}: %SSH-5-ENABLED: SSH 1.99 has been enabled`;
      c.d.log.push(l);
      c.out.push(l);
      if (ssh.ver === 2 && bits < 768) c.out.push('% SSH version 2 needs an RSA key of at least 768 bits: SSH stays disabled until you generate a bigger key.');
    },
  },
  { p: ['crypto key zeroize rsa'], modes: CFG, kinds: ALLDEV, h: (c) => void (c.d.ssh && ((c.d.ssh.modulus = undefined), (c.d.ssh.on = false))) },
  {
    p: ['ip ssh version {1|2}'], noP: ['ip ssh version'], modes: CFG, kinds: ALLDEV,
    h: (c) => {
      const ssh = (c.d.ssh ??= {});
      ssh.ver = !c.no && c.v[3] === '2' ? 2 : undefined;
      if (ssh.ver === 2 && ssh.modulus && ssh.modulus < 768) c.out.push('Please create RSA keys (of at least 768 bits size) to enable SSH v2.');
    },
  },
  { p: ['ip ssh time-out <n>'], noP: ['ip ssh time-out'], modes: CFG, kinds: ALLDEV, h: (c) => void ((c.d.ssh ??= {}).timeout = c.no ? undefined : Number(c.v[3])) },
  { p: ['ip ssh authentication-retries <n>'], noP: ['ip ssh authentication-retries'], modes: CFG, kinds: ALLDEV, h: (c) => void ((c.d.ssh ??= {}).retries = c.no ? undefined : Number(c.v[3])) },
  { p: ['show ip ssh'], modes: EXEC, kinds: ALLDEV, h: (c) => showIpSsh(c) },
  { p: ['show crypto key mypubkey rsa'], modes: EXEC, kinds: ALLDEV, h: (c) => showRsa(c) },
  { p: ['aaa new-model'], noP: ['aaa new-model'], modes: CFG, kinds: ALLDEV, h: (c) => extraLine(c, 'aaa new-model', '') },
  {
    p: ['aaa authentication login default <line>', 'aaa authentication login <word> <line>'], noP: ['aaa authentication login default', 'aaa authentication login <word>'], modes: CFG, kinds: ALLDEV,
    h: (c) => {
      if (!c.no && !c.d.extra.includes('aaa new-model')) throw new Invalid(c.at(0));
      extraLine(c, `aaa authentication login ${c.v[3]}`, c.no ? undefined : c.v[4]);
    },
  },
  {
    p: ['ssh -l <word> <ip>', 'ssh -l <word> -p <n> <ip>'], modes: EXEC, kinds: ALLDEV,
    h: (c) => {
      const user = c.v[2]!;
      const ip = c.v[c.v.length - 1]!;
      c.out.push(...sshTo(c.st, c.d, user, ip, c.now, 'ios'));
    },
  },
);

/** What an SSH attempt looks like (the simulator stops at the login: it checks reachability, keys, transport and the user). */
/** An automation login over SSH (Ansible network_cli, netmiko): reachability, login local, user and password. */
export function sshLogin(st: SimState, from: Device, ip: string, user: string, pass: string, now = Date.now()): { ok: true; target: Device } | { ok: false; kind: 'unreachable' | 'auth'; msg: string } {
  const r = tcpConnect(st, from, ip, 22, now);
  if (r !== 'open')
    return { ok: false, kind: 'unreachable', msg: r === 'refused' ? `ssh connect failed: Connection refused (${ip} port 22: is SSH enabled, with transport input ssh on the vty lines?)` : r === 'unreachable' ? `ssh connect failed: No route to host ${ip}` : `ssh connect failed: Connection timed out connecting to ${ip}:22` };
  const target = Object.values(st.devices).find((x) => x.ifaces.some((f) => f.ip === ip))!;
  const lineOnly = vtyMethods(target).methods[0] === 'line';
  const login = vtyLogin(st, target, user, pass, now);
  if (lineOnly || !login.ok) return { ok: false, kind: 'auth', msg: `Authentication failed for ${user}@${ip}${lineOnly ? ' (the vty lines do not use login local)' : ''}` };
  return { ok: true, target };
}

function sshTo(st: SimState, d: Device, user: string, ip: string, now: number, style: 'ios' | 'host'): string[] {
  const r = tcpConnect(st, d, ip, 22, now);
  if (r !== 'open') {
    if (style === 'host') return [r === 'refused' ? `ssh: connect to host ${ip} port 22: Connection refused` : r === 'unreachable' ? `ssh: connect to host ${ip} port 22: No route to host` : `ssh: connect to host ${ip} port 22: Connection timed out`];
    return [r === 'refused' ? '% Connection refused by remote host' : r === 'unreachable' ? '% Destination unreachable; gateway or host down' : '% Connection timed out; remote host not responding'];
  }
  const target = Object.values(st.devices).find((x) => x.ifaces.some((f) => f.ip === ip))!;
  if (target.kind === 'host') return ['Password:', `[SSH to ${target.name} accepted the connection. The simulator does not log in to PCs and servers.]`, `[Connection to ${ip} closed by foreign host]`];
  const { list, methods } = vtyMethods(target);
  if (methods[0] === 'line' || (!methods.length && list === 'none')) return ['Password:', `[SSH to ${target.hostname} accepted the connection. The vty lines use the line password, not usernames: SSH logins should use login local (or AAA).]`, `[Connection to ${ip} closed by foreign host]`];
  const login = vtyLogin(st, target, user, undefined, now);
  if (!login.ok) return ['Password:', '% Authentication failed.', `[Login refused by ${login.by}.]`, `[Connection to ${ip} closed by foreign host]`];
  return ['Password:', `[SSH session to ${target.hostname} as ${user}: accepted (authenticated by ${login.by}). The simulator does not log in to remote devices: use their console.]`, `[Connection to ${ip} closed by foreign host]`];
}

// ---------- stage 5: OSPFv2 ----------

const ospfFrom = (c: Ctx, ip: string) => c.d.ospf?.nbrs?.find((n) => n.ip === ip)?.rid ?? ip;
const isArea = (a: string) => (/^\d+$/.test(a) && Number(a) <= 4294967295) || isIp(a);

function needOspf(c: Ctx) {
  const o = c.sess.mode === 'router6' ? c.d.ospf6 : c.d.ospf;
  if (!o) throw new Invalid(c.at(0));
  return o;
}

CMDS.push(
  {
    p: ['router ospf <n>'], noP: ['router ospf <n>'], modes: CFG, kinds: L3,
    h: (c) => {
      const pid = Number(c.v[2]);
      if (pid < 1 || pid > 65535) throw new Invalid(c.at(2));
      if (c.no) {
        if (c.d.ospf?.pid === pid) {
          clearOspf(c.st, c.d, c.now);
          c.d.ospf = undefined;
        }
        return;
      }
      if (c.d.ospf && c.d.ospf.pid !== pid) return void c.out.push(`% Only one OSPF process is supported in this simulator (ospf ${c.d.ospf.pid} is running)`);
      c.d.ospf ??= { pid, networks: [], passive: [] };
      if (!chooseRid(c.st, c.d)) c.out.push(`%OSPF-4-NORTRID: OSPF process ${pid} failed to allocate unique router-id and cannot start`);
      c.sess.mode = 'router';
    },
  },
  {
    p: ['router-id <ip>'], noP: ['router-id', 'router-id <ip>'], modes: ['router', 'router6'], kinds: L3,
    h: (c) => {
      const o = needOspf(c);
      const fam = c.sess.mode === 'router6' ? 6 : 4;
      const want = c.no ? undefined : c.v[1];
      if (want === o.rid) return;
      o.rid = want;
      if (!o.ridActive || o.ridActive === chooseRid(c.st, c.d, fam)) return;
      // with no neighbours yet the new ID is used at once; otherwise the process has to be cleared
      if ((o.nbrs ?? []).length) c.out.push(`% OSPF${fam === 6 ? 'v3' : ''}: Reload or use "clear ip${fam === 6 ? 'v6' : ''} ospf process" command, for this to take effect`);
      else o.ridActive = undefined;
    },
  },
  {
    p: ['network <ip> <mask> area <word>'], noP: ['network <ip> <mask> area <word>'], modes: ['router'], kinds: L3,
    h: (c) => {
      const o = needOspf(c);
      const [ip, wc, area] = [c.v[1]!, c.v[2]!, c.v[4]!];
      if (!isArea(area)) throw new Invalid(c.at(4));
      const net = intToIp((ipToInt(ip) & ~ipToInt(wc)) >>> 0);
      const a = areaStr(area);
      o.networks = o.networks.filter((n) => !(n.ip === net && n.wc === wc));
      if (!c.no) o.networks.push({ ip: net, wc, area: a });
    },
  },
  {
    p: ['passive-interface <if>', 'passive-interface default'], noP: ['passive-interface <if>', 'passive-interface default'], modes: ['router', 'router6'], kinds: L3,
    h: (c) => {
      const o = needOspf(c);
      if (c.v[1] === 'default') {
        o.passiveDefault = !c.no || undefined;
        o.activeIfs = [];
        o.passive = [];
        return;
      }
      const ifn = c.v[1]!;
      if (!findIface(c.d, ifn)) throw new Invalid(c.at(1));
      if (o.passiveDefault) o.activeIfs = c.no ? [...new Set([...(o.activeIfs ?? []), ifn])] : (o.activeIfs ?? []).filter((x) => x !== ifn);
      else o.passive = c.no ? o.passive.filter((x) => x !== ifn) : [...new Set([...o.passive, ifn])];
    },
  },
  {
    p: ['default-information originate', 'default-information originate always'], noP: ['default-information originate', 'default-information originate always'], modes: ['router', 'router6'], kinds: L3,
    h: (c) => void (needOspf(c).defaultOrig = c.no ? undefined : c.v[2] === 'always' ? 'always' : 'on'),
  },
  {
    p: ['auto-cost reference-bandwidth <n>'], noP: ['auto-cost reference-bandwidth', 'auto-cost reference-bandwidth <n>'], modes: ['router', 'router6'], kinds: L3,
    h: (c) => {
      const o = needOspf(c);
      const n = Number(c.v[2]);
      if (!c.no && (n < 1 || n > 4294967)) throw new Invalid(c.at(2));
      o.refBw = c.no || n === 100 ? undefined : n;
      if (!c.no) c.out.push('% OSPF: Reference bandwidth is changed.', '        Please ensure reference bandwidth is consistent across all routers.');
    },
  },
  ...(
    [
      ['log-adjacency-changes [detail]', 'log-adjacency-changes'],
      ['distance <n>', 'distance'],
      ['timers throttle spf <n> <n> <n>', 'timers throttle spf'],
    ] as const
  ).map(([pat, key]): Cmd => ({
    p: [pat], noP: [key, pat], modes: ['router'], kinds: L3,
    h: (c) => {
      const o = c.d.ospf!;
      o.extra = (o.extra ?? []).filter((x) => !(x === key || x.startsWith(key + ' ')));
      if (!c.no) o.extra.push(c.v.filter((x) => x !== undefined).join(' '));
    },
  })),
  {
    p: ['maximum-paths <n>'], noP: ['maximum-paths', 'maximum-paths <n>'], modes: ['router', 'router6'], kinds: L3,
    h: (c) => {
      const n = Number(c.v[1]);
      if (!c.no && (n < 1 || n > 32)) throw new Invalid(c.at(1));
      needOspf(c).maxPaths = c.no || n === 4 ? undefined : n;
    },
  },
  {
    p: ['ip ospf <n> area <word>'], noP: ['ip ospf <n> area', 'ip ospf <n> area <word>'], modes: IFM, kinds: L3,
    h: (c) =>
      eachIf(c, (f) => {
        if (c.no) return void (f.ospf && (f.ospf.pid = f.ospf.area = undefined));
        const area = c.v[4]!;
        if (!isArea(area)) throw new Invalid(c.at(4));
        if (c.d.ospf && c.d.ospf.pid !== Number(c.v[2])) return void c.out.push(`% Only one OSPF process is supported in this simulator (ospf ${c.d.ospf.pid} is running)`);
        Object.assign((f.ospf ??= {}), { pid: Number(c.v[2]), area: areaStr(area) });
        c.d.ospf ??= { pid: Number(c.v[2]), networks: [], passive: [] };
      }),
  },
  {
    p: ['ip ospf cost <n>', 'ip ospf priority <n>', 'ip ospf hello-interval <n>', 'ip ospf dead-interval <n>'],
    noP: ['ip ospf cost', 'ip ospf priority', 'ip ospf hello-interval', 'ip ospf dead-interval', 'ip ospf cost <n>', 'ip ospf priority <n>', 'ip ospf hello-interval <n>', 'ip ospf dead-interval <n>'],
    modes: IFM, kinds: L3,
    h: (c) =>
      eachIf(c, (f) => {
        const key = ({ cost: 'cost', priority: 'prio', 'hello-interval': 'hello', 'dead-interval': 'dead' } as Record<string, 'cost' | 'prio' | 'hello' | 'dead'>)[c.v[2]!];
        const n = Number(c.v[3]);
        const max = key === 'prio' ? 255 : 65535;
        if (!c.no && (n > max || (key !== 'prio' && n < 1))) throw new Invalid(c.at(3));
        const x = (f.ospf ??= {});
        x[key] = c.no ? undefined : n;
      }),
  },
  {
    p: ['ip ospf network {point-to-point|broadcast}'], noP: ['ip ospf network', 'ip ospf network {point-to-point|broadcast}'], modes: IFM, kinds: L3,
    h: (c) => eachIf(c, (f) => void ((f.ospf ??= {}).net = c.no || c.v[3] === 'broadcast' ? undefined : 'point-to-point')),
  },
  {
    p: ['bandwidth <n>'], noP: ['bandwidth', 'bandwidth <n>'], modes: IFM, kinds: ALLDEV,
    h: (c) => eachIf(c, (f) => void (f.bandwidth = c.no ? undefined : Math.max(1, Number(c.v[1])))),
  },
  {
    p: ['clear ip ospf process', 'clear ip ospf <n> process'], modes: PRIV, kinds: L3,
    h: (c) => {
      if (!c.d.ospf) return;
      c.sess.confirm = 'clear-ospf';
    },
  },
  { p: ['show ip ospf neighbor', 'show ip ospf neighbor <if>', 'show ip ospf neighbor detail'], modes: EXEC, kinds: L3, h: (c) => showOspfNbr(c) },
  { p: ['show ip ospf interface', 'show ip ospf interface brief', 'show ip ospf interface <if>'], modes: EXEC, kinds: L3, h: (c) => showOspfIf(c) },
  { p: ['show ip ospf'], modes: EXEC, kinds: L3, h: (c) => showOspf(c) },
  { p: ['show ip protocols'], modes: EXEC, kinds: L3, h: (c) => showProtocols(c) },
  { p: ['show ip ospf database'], modes: EXEC, kinds: L3, h: (c) => showOspfDb(c) },
);

// ---------- OSPFv3 ----------

const need6Routing = (c: Ctx) => {
  if (c.d.v6Routing) return true;
  c.out.push('% IPv6 routing not enabled');
  return false;
};

CMDS.push(
  {
    p: ['ipv6 router ospf <n>'], noP: ['ipv6 router ospf <n>'], modes: CFG, kinds: L3,
    h: (c) => {
      const pid = Number(c.v[3]);
      if (pid < 1 || pid > 65535) throw new Invalid(c.at(3));
      if (c.no) {
        if (c.d.ospf6?.pid === pid) {
          clearOspf(c.st, c.d, c.now, 6);
          c.d.ospf6 = undefined;
          for (const f of c.d.ifaces) if (f.ospf6) f.ospf6.pid = f.ospf6.area = undefined;
        }
        return;
      }
      if (!need6Routing(c)) return;
      if (c.d.ospf6 && c.d.ospf6.pid !== pid) return void c.out.push(`% Only one OSPFv3 process is supported in this simulator (ospf ${c.d.ospf6.pid} is running)`);
      c.d.ospf6 ??= { pid, networks: [], passive: [] };
      if (!chooseRid(c.st, c.d, 6)) c.out.push(`%OSPFv3-4-NORTRID: Process OSPFv3-${pid}-IPv6 could not pick a router-id, please configure manually`);
      c.sess.mode = 'router6';
    },
  },
  {
    p: ['ipv6 ospf <n> area <word>'], noP: ['ipv6 ospf <n> area', 'ipv6 ospf <n> area <word>'], modes: IFM, kinds: L3,
    h: (c) =>
      eachIf(c, (f) => {
        if (c.no) return void (f.ospf6 && (f.ospf6.pid = f.ospf6.area = undefined));
        const area = c.v[4]!;
        if (!isArea(area)) throw new Invalid(c.at(4));
        if (!need6Routing(c)) return;
        const pid = Number(c.v[2]);
        if (c.d.ospf6 && c.d.ospf6.pid !== pid) return void c.out.push(`% Only one OSPFv3 process is supported in this simulator (ospf ${c.d.ospf6.pid} is running)`);
        Object.assign((f.ospf6 ??= {}), { pid, area: areaStr(area) });
        if (!c.d.ospf6) {
          c.d.ospf6 = { pid, networks: [], passive: [] };
          if (!chooseRid(c.st, c.d, 6)) c.out.push(`%OSPFv3-4-NORTRID: Process OSPFv3-${pid}-IPv6 could not pick a router-id, please configure manually`);
        }
      }),
  },
  {
    p: ['ipv6 ospf cost <n>', 'ipv6 ospf priority <n>', 'ipv6 ospf hello-interval <n>', 'ipv6 ospf dead-interval <n>'],
    noP: ['ipv6 ospf cost', 'ipv6 ospf priority', 'ipv6 ospf hello-interval', 'ipv6 ospf dead-interval', 'ipv6 ospf cost <n>', 'ipv6 ospf priority <n>', 'ipv6 ospf hello-interval <n>', 'ipv6 ospf dead-interval <n>'],
    modes: IFM, kinds: L3,
    h: (c) =>
      eachIf(c, (f) => {
        const key = ({ cost: 'cost', priority: 'prio', 'hello-interval': 'hello', 'dead-interval': 'dead' } as Record<string, 'cost' | 'prio' | 'hello' | 'dead'>)[c.v[2]!];
        const n = Number(c.v[3]);
        const max = key === 'prio' ? 255 : 65535;
        if (!c.no && (n > max || (key !== 'prio' && n < 1))) throw new Invalid(c.at(3));
        (f.ospf6 ??= {})[key] = c.no ? undefined : n;
      }),
  },
  {
    p: ['ipv6 ospf network {point-to-point|broadcast}'], noP: ['ipv6 ospf network', 'ipv6 ospf network {point-to-point|broadcast}'], modes: IFM, kinds: L3,
    h: (c) => eachIf(c, (f) => void ((f.ospf6 ??= {}).net = c.no || c.v[3] === 'broadcast' ? undefined : 'point-to-point')),
  },
  {
    p: ['clear ipv6 ospf process', 'clear ipv6 ospf <n> process'], modes: PRIV, kinds: L3,
    h: (c) => {
      if (c.d.ospf6) c.sess.confirm = 'clear-ospf6';
    },
  },
  { p: ['show ipv6 ospf neighbor', 'show ipv6 ospf neighbor <if>'], modes: EXEC, kinds: L3, h: (c) => showOspf6Nbr(c) },
  { p: ['show ipv6 ospf interface', 'show ipv6 ospf interface brief', 'show ipv6 ospf interface <if>'], modes: EXEC, kinds: L3, h: (c) => showOspf6If(c) },
  { p: ['show ipv6 ospf'], modes: EXEC, kinds: L3, h: (c) => showOspf6(c) },
  { p: ['show ipv6 protocols'], modes: EXEC, kinds: L3, h: (c) => showProtocols6(c) },
);

/** OSPFv3 interface ID: the interface's index on its router. */
const intfId = (d: Device, ifn: string) => d.ifaces.findIndex((f) => f.name === ifn) + 1;
const peerIntfId = (c: Ctx, rid: string, ll: string) => {
  for (const x of Object.values(c.st.devices)) {
    if (x.ospf6?.ridActive !== rid) continue;
    const v = ospfIfaces(c.st, x, true, 6).find((y) => y.ip === ll);
    if (v) return intfId(x, v.f.name);
  }
  return 0;
};

function showOspf6Nbr(c: Ctx) {
  const o = c.d.ospf6;
  if (!o) return;
  const want = c.v[4];
  if (want && !findIface(c.d, want)) throw new Invalid(c.at(4));
  const views = ospfIfaces(c.st, c.d, true, 6);
  c.out.push('', `            OSPFv3 Router with ID (${o.ridActive ?? '0.0.0.0'}) (Process ID ${o.pid})`, '', 'Neighbor ID     Pri   State           Dead Time   Interface ID    Interface');
  for (const n of o.nbrs ?? []) {
    if (want && n.iface !== want) continue;
    const v = views.find((x) => x.f.name === n.iface);
    const st = `${n.state}/${n.role === '-' ? '  -' : n.role}`;
    c.out.push(`${pad(n.rid, 16)}${padL(n.role === '-' ? 0 : n.prio, 3)}   ${pad(st, 16)}${pad(deadTime({ dead: v?.dead ?? 40, age: Math.floor((c.now - n.at) / 1000) }), 12)}${pad(peerIntfId(c, n.rid, n.ip), 16)}${n.iface}`);
  }
}

function showOspf6If(c: Ctx) {
  const o = c.d.ospf6;
  if (!o) return;
  const views = ospfIfaces(c.st, c.d, false, 6);
  if (c.v[4] === 'brief') {
    c.out.push('Interface    PID   Area            Intf ID    Cost  State Nbrs F/C');
    for (const v of views) {
      const nb = (o.nbrs ?? []).filter((n) => n.iface === v.f.name);
      const up = protoUp(c.st, c.d, v.f);
      c.out.push(`${pad(shortIf(v.f.name), 13)}${pad(o.pid, 6)}${pad(v.area, 16)}${pad(intfId(c.d, v.f.name), 11)}${pad(v.cost, 6)}${pad((up ? ifState(c, v.f, v.type, 6) : 'DOWN').slice(0, 5), 6)}${nb.filter((n) => n.state === 'FULL').length}/${nb.length}`);
    }
    return;
  }
  const want = c.v[4];
  if (want && !findIface(c.d, want)) throw new Invalid(c.at(4));
  const rid = o.ridActive ?? '0.0.0.0';
  for (const v of views) {
    if (want && v.f.name !== want) continue;
    const f = v.f;
    const up = protoUp(c.st, c.d, f);
    c.out.push(`${f.name} is ${lineStatus(c.st, c.d, f)}, line protocol is ${up ? 'up' : 'down'}`);
    c.out.push(`  Link Local Address ${v.ip}, Interface ID ${intfId(c.d, f.name)}`, `  Area ${v.area}, Process ID ${o.pid}, Instance ID 0, Router ID ${rid}`, `  Network Type ${v.type}, Cost: ${v.cost}`);
    if (v.type === 'LOOPBACK') {
      c.out.push('  Loopback interface is treated as a stub Host');
      continue;
    }
    const x = f.ospf6;
    c.out.push(`  Transmit Delay is 1 sec, State ${up ? ifState(c, f, v.type, 6) : 'DOWN'}${v.type === 'BROADCAST' ? `, Priority ${v.prio}` : ''}`);
    if (v.type === 'BROADCAST' && x?.dr) {
      const llOf = (r?: string) => (r === rid ? v.ip : (o.nbrs ?? []).find((n) => n.rid === r && n.iface === f.name)?.ip);
      c.out.push(`  Designated Router (ID) ${x.dr}, local address ${llOf(x.dr) ?? '::'}`);
      c.out.push(x.bdr ? `  Backup Designated router (ID) ${x.bdr}, local address ${llOf(x.bdr) ?? '::'}` : '  No backup designated router on this network');
    }
    c.out.push(`  Timer intervals configured, Hello ${v.hello}, Dead ${v.dead}, Wait ${v.dead}, Retransmit 5`, v.passive ? '    No Hellos (Passive interface)' : '    Hello due in 00:00:04');
    const nb = (o.nbrs ?? []).filter((n) => n.iface === f.name);
    const adj = nb.filter((n) => n.state === 'FULL');
    c.out.push(`  Neighbor Count is ${nb.length}, Adjacent neighbor count is ${adj.length}`);
    for (const n of adj) c.out.push(`    Adjacent with neighbor ${n.rid}${n.role === 'DR' ? '  (Designated Router)' : n.role === 'BDR' ? '  (Backup Designated Router)' : ''}`);
    c.out.push('  Suppress hello for 0 neighbor(s)');
  }
}

function showOspf6(c: Ctx) {
  const o = c.d.ospf6;
  if (!o) return;
  const views = ospfIfaces(c.st, c.d, false, 6);
  const areas = [...new Set(views.map((v) => v.area))];
  c.out.push(` OSPFv3 ${o.pid} address-family ipv6`, ` Router ID ${o.ridActive ?? '0.0.0.0'}`);
  if (areas.length > 1) c.out.push(' It is an area border router');
  if (o.defaultOrig) c.out.push(' It is an autonomous system boundary router', ' Redistribution:', '   None');
  c.out.push(' Number of areas in this router is ' + areas.length + '. ' + areas.length + ' normal 0 stub 0 nssa', ` Reference bandwidth unit is ${o.refBw ?? 100} mbps`);
  for (const a of areas) c.out.push(`    Area ${a === '0' ? 'BACKBONE(0)' : a}`, `        Number of interfaces in this area is ${views.filter((v) => v.area === a).length}`, '        SPF algorithm executed 3 times');
}

function showProtocols6(c: Ctx) {
  c.out.push('IPv6 Routing Protocol is "connected"', 'IPv6 Routing Protocol is "application"', 'IPv6 Routing Protocol is "ND"');
  const o = c.d.ospf6;
  if (!o) return;
  const views = ospfIfaces(c.st, c.d, false, 6);
  const areas = [...new Set(views.map((v) => v.area))];
  c.out.push(`IPv6 Routing Protocol is "ospf ${o.pid}"`, `  Router ID ${o.ridActive ?? '0.0.0.0'}`);
  if (o.defaultOrig) c.out.push('  Autonomous system boundary router');
  c.out.push(`  Number of areas: ${areas.length} normal, 0 stub, 0 nssa`);
  for (const a of areas) c.out.push(`  Interfaces (Area ${a}):`, ...views.filter((v) => v.area === a).map((v) => `    ${v.f.name}`));
  c.out.push('  Redistribution:', '    None');
}

function ospf6Running(d: Device): string[] {
  const o = d.ospf6;
  if (!o) return [];
  const l = [`ipv6 router ospf ${o.pid}`];
  if (o.rid) l.push(` router-id ${o.rid}`);
  if (o.refBw) l.push(` auto-cost reference-bandwidth ${o.refBw}`);
  if (o.passiveDefault) {
    l.push(' passive-interface default');
    for (const f of o.activeIfs ?? []) l.push(` no passive-interface ${f}`);
  }
  for (const f of o.passive) l.push(` passive-interface ${f}`);
  if (o.defaultOrig) l.push(` default-information originate${o.defaultOrig === 'always' ? ' always' : ''}`);
  if (o.maxPaths) l.push(` maximum-paths ${o.maxPaths}`);
  for (const x of o.extra ?? []) l.push(` ${x}`);
  l.push('!');
  return l;
}

function ospf6IfLines(f: Iface): string[] {
  const o = f.ospf6;
  if (!o) return [];
  const l: string[] = [];
  if (o.net) l.push(` ipv6 ospf network ${o.net}`);
  if (o.hello) l.push(` ipv6 ospf hello-interval ${o.hello}`);
  if (o.dead) l.push(` ipv6 ospf dead-interval ${o.dead}`);
  if (o.prio !== undefined) l.push(` ipv6 ospf priority ${o.prio}`);
  if (o.pid && o.area !== undefined) l.push(` ipv6 ospf ${o.pid} area ${o.area}`);
  if (o.cost) l.push(` ipv6 ospf cost ${o.cost}`);
  return l;
}

const ifState = (c: Ctx, f: Iface, type: string, fam: Fam = 4) => {
  if (type === 'LOOPBACK') return 'LOOP';
  if (type === 'POINT_TO_POINT') return 'P2P';
  const rid = cfgOf(c.d, fam)!.ridActive;
  const o = ifOf(f, fam);
  if (isPassiveIf(c.d, f, fam)) return 'DR';
  if (!o?.dr) return 'WAIT';
  return o.dr === rid ? 'DR' : o.bdr === rid ? 'BDR' : 'DROTHER';
};
const deadTime = (n: OspfNbrView) => `00:00:${String(Math.max(0, n.dead - 3 - (n.age % 10))).padStart(2, '0')}`;
interface OspfNbrView { dead: number; age: number }

function showOspfNbr(c: Ctx) {
  const o = c.d.ospf;
  if (!o) return;
  const want = c.v[4] && c.v[4] !== 'detail' ? c.v[4] : undefined;
  if (want && !findIface(c.d, want)) throw new Invalid(c.at(4));
  const views = ospfIfaces(c.st, c.d);
  c.out.push('', 'Neighbor ID     Pri   State           Dead Time   Address         Interface');
  for (const n of o.nbrs ?? []) {
    if (want && n.iface !== want) continue;
    const v = views.find((x) => x.f.name === n.iface);
    const st = `${n.state}/${n.role === '-' ? '  -' : n.role}`;
    c.out.push(`${pad(n.rid, 16)}${padL(n.role === '-' ? 0 : n.prio, 3)}   ${pad(st, 16)}${pad(deadTime({ dead: v?.dead ?? 40, age: Math.floor((c.now - n.at) / 1000) }), 12)}${pad(n.ip, 16)}${n.iface}`);
  }
}

function showOspfIf(c: Ctx) {
  const o = c.d.ospf;
  if (!o) return;
  const views = ospfIfaces(c.st, c.d, false);
  if (c.v[4] === 'brief') {
    c.out.push('Interface    PID   Area            IP Address/Mask    Cost  State Nbrs F/C');
    for (const v of views) {
      const nb = (o.nbrs ?? []).filter((n) => n.iface === v.f.name);
      const up = protoUp(c.st, c.d, v.f);
      c.out.push(`${pad(shortIf(v.f.name), 13)}${pad(o.pid, 6)}${pad(v.area, 16)}${pad(`${v.ip}/${maskToLen(v.mask)}`, 19)}${pad(v.cost, 6)}${pad((up ? ifState(c, v.f, v.type) : 'DOWN').slice(0, 5), 6)}${nb.filter((n) => n.state === 'FULL').length}/${nb.length}`);
    }
    return;
  }
  const want = c.v[4];
  if (want && !findIface(c.d, want)) throw new Invalid(c.at(4));
  for (const v of views) {
    if (want && v.f.name !== want) continue;
    const f = v.f;
    const up = protoUp(c.st, c.d, f);
    const rid = o.ridActive ?? '0.0.0.0';
    c.out.push(`${f.name} is ${lineStatus(c.st, c.d, f)}, line protocol is ${up ? 'up' : 'down'} `);
    c.out.push(`  Internet Address ${v.ip}/${maskToLen(v.mask)}, Area ${v.area}, Attached via ${v.how === 'interface' ? 'Interface Enable' : 'Network Statement'}`);
    c.out.push(`  Process ID ${o.pid}, Router ID ${rid}, Network Type ${v.type}, Cost: ${v.cost}`);
    c.out.push('  Topology-MTID    Cost    Disabled    Shutdown      Topology Name', `        0           ${pad(v.cost, 10)}no          no            Base`);
    if (v.type === 'LOOPBACK') {
      c.out.push('  Loopback interface is treated as a stub Host');
      continue;
    }
    const st = up ? ifState(c, f, v.type) : 'DOWN';
    c.out.push(`  Transmit Delay is 1 sec, State ${st}${v.type === 'BROADCAST' ? `, Priority ${v.prio}` : ''}`);
    if (v.type === 'BROADCAST' && v.passive) c.out.push(`  Designated Router (ID) ${rid}, Interface address ${v.ip}`, '  No backup designated router on this network');
    else if (v.type === 'BROADCAST' && f.ospf?.dr) {
      const ipOf = (r?: string) => (r === rid ? v.ip : (o.nbrs ?? []).find((n) => n.rid === r && n.iface === f.name)?.ip);
      c.out.push(`  Designated Router (ID) ${f.ospf.dr}, Interface address ${ipOf(f.ospf.dr) ?? '0.0.0.0'}`);
      if (f.ospf.bdr) c.out.push(`  Backup Designated router (ID) ${f.ospf.bdr}, Interface address ${ipOf(f.ospf.bdr) ?? '0.0.0.0'}`);
      else c.out.push('  No backup designated router on this network');
    }
    c.out.push(`  Timer intervals configured, Hello ${v.hello}, Dead ${v.dead}, Wait ${v.dead}, Retransmit 5`, '    oob-resync timeout 40');
    c.out.push(v.passive ? '    No Hellos (Passive interface) ' : '    Hello due in 00:00:04');
    c.out.push('  Supports Link-local Signaling (LLS)', '  Index 1/1/1, flood queue length 0', '  Next 0x0(0)/0x0(0)/0x0(0)', '  Last flood scan length is 1, maximum is 1', '  Last flood scan time is 0 msec, maximum is 0 msec');
    const nb = (o.nbrs ?? []).filter((n) => n.iface === f.name);
    const adj = nb.filter((n) => n.state === 'FULL');
    c.out.push(`  Neighbor Count is ${nb.length}, Adjacent neighbor count is ${adj.length} `);
    for (const n of adj) c.out.push(`    Adjacent with neighbor ${n.rid}${n.role === 'DR' ? '  (Designated Router)' : n.role === 'BDR' ? '  (Backup Designated Router)' : ''}`);
    c.out.push('  Suppress hello for 0 neighbor(s)');
  }
}

function showOspf(c: Ctx) {
  const o = c.d.ospf;
  if (!o) return void c.out.push('%OSPF: Router process not running');
  const views = ospfIfaces(c.st, c.d, false);
  const areas = [...new Set(views.map((v) => v.area))];
  c.out.push(` Routing Process "ospf ${o.pid}" with ID ${o.ridActive ?? '0.0.0.0'}`, ' Start time: 00:00:01.000, Time elapsed: 00:05:00.000', ' Supports only single TOS(TOS0) routes', ' Supports opaque LSA', ' Supports Link-local Signaling (LLS)', ' Supports area transit capability');
  if (areas.length > 1) c.out.push(' It is an area border router');
  if (o.defaultOrig) c.out.push(' It is an autonomous system boundary router', ' Redistributing External Routes from,');
  c.out.push(' Router is not originating router-LSAs with maximum metric', ' Initial SPF schedule delay 5000 msecs', ' Minimum hold time between two consecutive SPFs 10000 msecs', ' Maximum wait time between two consecutive SPFs 10000 msecs');
  c.out.push(` Number of areas in this router is ${areas.length}. ${areas.length} normal 0 stub 0 nssa`, ' Number of areas transit capable is 0', ' External flood list length 0', ' IETF NSF helper support enabled', ' Cisco NSF helper support enabled');
  c.out.push(` Reference bandwidth unit is ${o.refBw ?? 100} mbps`);
  for (const a of areas) {
    const n = views.filter((v) => v.area === a).length;
    c.out.push(`    Area ${a === '0' ? 'BACKBONE(0)' : a}`, `        Number of interfaces in this area is ${n}${views.some((v) => v.area === a && v.type === 'LOOPBACK') ? ` (${views.filter((v) => v.area === a && v.type === 'LOOPBACK').length} loopback)` : ''}`, '        Area has no authentication', '        SPF algorithm last executed 00:00:15.000 ago', '        SPF algorithm executed 3 times');
  }
}

function showProtocols(c: Ctx) {
  const o = c.d.ospf;
  c.out.push('*** IP Routing is NSF aware ***', '');
  if (!o) return;
  const views = ospfIfaces(c.st, c.d, false);
  const areas = [...new Set(views.map((v) => v.area))];
  c.out.push(`Routing Protocol is "ospf ${o.pid}"`, '  Outgoing update filter list for all interfaces is not set', '  Incoming update filter list for all interfaces is not set');
  c.out.push(`  Router ID ${o.ridActive ?? '0.0.0.0'}`);
  if (o.defaultOrig) c.out.push('  It is an autonomous system boundary router', '  Redistributing External Routes from,');
  c.out.push(`  Number of areas in this router is ${areas.length}. ${areas.length} normal 0 stub 0 nssa`, `  Maximum path: ${o.maxPaths ?? 4}`, '  Routing for Networks:');
  for (const n of o.networks) c.out.push(`    ${n.ip} ${n.wc} area ${n.area}`);
  const ex = views.filter((v) => v.how === 'interface');
  for (const a of [...new Set(ex.map((v) => v.area))]) c.out.push(`  Routing on Interfaces Configured Explicitly (Area ${a}):`, ...ex.filter((v) => v.area === a).map((v) => `    ${v.f.name}`));
  const passive = c.d.ifaces.filter((f) => (o.passiveDefault ? !(o.activeIfs ?? []).includes(f.name) : o.passive.includes(f.name)) && (o.passiveDefault ? !!f.ip : true));
  if (passive.length) c.out.push('  Passive Interface(s):', ...passive.map((f) => `    ${f.name}`));
  c.out.push('  Routing Information Sources:', '    Gateway         Distance      Last Update');
  const srcs = [...new Set((o.routes ?? []).map((r) => r.adv))].sort((a, b) => ipToInt(a) - ipToInt(b));
  for (const g of srcs) c.out.push(`    ${pad(g, 16)}${padL(110, 8)}      00:00:15`);
  c.out.push('  Distance: (default is 110)', '');
}

function showOspfDb(c: Ctx) {
  const o = c.d.ospf;
  if (!o?.ridActive) return;
  const routers = Object.values(c.st.devices).filter((x) => ospfRouter(x) && x.ospf!.ridActive);
  // the LSDB is what this router can reach through FULL adjacencies
  const seen = new Set([c.d.name]);
  const queue = [c.d];
  while (queue.length) {
    const x = queue.shift()!;
    for (const n of x.ospf!.nbrs ?? []) {
      if (n.state !== 'FULL') continue;
      const y = routers.find((r) => r.ospf!.ridActive === n.rid);
      if (y && !seen.has(y.name)) {
        seen.add(y.name);
        queue.push(y);
      }
    }
  }
  const inDb = routers.filter((r) => seen.has(r.name)).sort((a, b) => ipToInt(a.ospf!.ridActive!) - ipToInt(b.ospf!.ridActive!));
  const views = ospfIfaces(c.st, c.d);
  const areas = [...new Set(views.map((v) => v.area))];
  c.out.push('', `            OSPF Router with ID (${o.ridActive}) (Process ID ${o.pid})`);
  for (const a of areas) {
    c.out.push('', `\t\tRouter Link States (Area ${a})`, '', 'Link ID         ADV Router      Age         Seq#       Checksum Link count');
    for (const r of inDb) {
      const vs = ospfIfaces(c.st, r).filter((v) => v.area === a);
      if (!vs.length) continue;
      const rid = r.ospf!.ridActive!;
      c.out.push(`${pad(rid, 16)}${pad(rid, 16)}${pad(15, 12)}0x80000003 0x00${(ipToInt(rid) & 0xffff).toString(16).toUpperCase().padStart(4, '0')} ${vs.length}`);
    }
    const nets = new Map<string, string>();
    for (const r of inDb) {
      for (const v of ospfIfaces(c.st, r).filter((x) => x.area === a && x.type === 'BROADCAST')) {
        if (v.f.ospf?.dr === r.ospf!.ridActive && (r.ospf!.nbrs ?? []).some((n) => n.iface === v.f.name && n.state === 'FULL')) nets.set(v.ip, r.ospf!.ridActive!);
      }
    }
    if (nets.size) {
      c.out.push('', `\t\tNet Link States (Area ${a})`, '', 'Link ID         ADV Router      Age         Seq#       Checksum');
      for (const [ip, rid] of [...nets].sort((x, y) => ipToInt(x[0]) - ipToInt(y[0]))) c.out.push(`${pad(ip, 16)}${pad(rid, 16)}${pad(15, 12)}0x80000001 0x00${(ipToInt(ip) & 0xffff).toString(16).toUpperCase().padStart(4, '0')}`);
    }
  }
  const ext = inDb.filter((r) => r.ospf!.defaultOrig && (r.ospf!.defaultOrig === 'always' || r.routes.some((x) => x.net === '0.0.0.0' && x.mask === '0.0.0.0')));
  if (ext.length) {
    c.out.push('', '\t\tType-5 AS External Link States', '', 'Link ID         ADV Router      Age         Seq#       Checksum Tag');
    for (const r of ext) c.out.push(`0.0.0.0         ${pad(r.ospf!.ridActive!, 16)}${pad(15, 12)}0x80000001 0x00${(ipToInt(r.ospf!.ridActive!) & 0xffff).toString(16).toUpperCase().padStart(4, '0')} 1`);
  }
}

function ospfRunning(d: Device): string[] {
  const o = d.ospf;
  if (!o || !(d.kind === 'router' || d.kind === 'l3switch')) return [];
  const l = [`router ospf ${o.pid}`];
  if (o.rid) l.push(` router-id ${o.rid}`);
  if (o.refBw) l.push(` auto-cost reference-bandwidth ${o.refBw}`);
  if (o.passiveDefault) {
    l.push(' passive-interface default');
    for (const f of o.activeIfs ?? []) l.push(` no passive-interface ${f}`);
  }
  for (const f of o.passive) l.push(` passive-interface ${f}`);
  for (const n of o.networks) l.push(` network ${n.ip} ${n.wc} area ${n.area}`);
  if (o.defaultOrig) l.push(` default-information originate${o.defaultOrig === 'always' ? ' always' : ''}`);
  if (o.maxPaths) l.push(` maximum-paths ${o.maxPaths}`);
  l.push('!');
  return l;
}

function ospfIfLines(f: Iface): string[] {
  const o = f.ospf;
  if (!o) return [];
  const l: string[] = [];
  if (o.net) l.push(` ip ospf network ${o.net}`);
  if (o.hello) l.push(` ip ospf hello-interval ${o.hello}`);
  if (o.dead) l.push(` ip ospf dead-interval ${o.dead}`);
  if (o.prio !== undefined) l.push(` ip ospf priority ${o.prio}`);
  if (o.pid && o.area !== undefined) l.push(` ip ospf ${o.pid} area ${o.area}`);
  if (o.cost) l.push(` ip ospf cost ${o.cost}`);
  return l;
}

// ---------- stage 4b: IPv6 ----------

const v6Of = (f: Iface) => (f.v6 ??= { addrs: [] });

function v6Address(c: Ctx, f: Iface) {
  const words = c.v.slice(2).filter(Boolean) as string[];
  if (isL2(f)) {
    if (c.d.kind === 'switch') throw new Invalid(c.at(0));
    return void c.out.push('% IPv6 addresses may not be configured on L2 links.');
  }
  if (c.no) {
    if (!f.v6) return;
    if (!words.length) {
      f.v6.addrs = [];
      f.v6.ll = undefined;
      f.v6.auto = f.v6.autoDefault = undefined;
      f.v6.learned = undefined;
      return;
    }
    if (words[0] === 'autoconfig') return void (f.v6.auto = f.v6.autoDefault = f.v6.learned = undefined);
    if (words[1] === 'link-local') return void (f.v6.ll = undefined);
    const [a, len] = parsePrefix(words[0])!;
    f.v6.addrs = f.v6.addrs.filter((x) => !(parse6(x.a) === a && x.len === len));
    return;
  }
  const v = v6Of(f);
  if (words[0] === 'autoconfig') {
    v.auto = true;
    v.autoDefault = words[1] === 'default' || undefined;
    return;
  }
  if (words[1] === 'link-local') {
    const a = parse6(words[0])!;
    if (!isLinkLocal(a)) return void c.out.push('% Invalid link-local address');
    v.ll = fmt6(a);
    return;
  }
  const [a, len] = parsePrefix(words[0])!;
  const eui = words[1] === 'eui-64';
  if (eui && len > 64) return void c.out.push('% Prefix length must be 64 or less for EUI-64 addresses');
  if (isLinkLocal(a)) return void c.out.push(`% ${words[0].toUpperCase()} is a link-local address; use "ipv6 address ${fmt6(a)} link-local"`);
  for (const x of c.d.ifaces) {
    if (x === f || !x.v6) continue;
    for (const y of x.v6.addrs) {
      const short = Math.min(len, y.len);
      if (inPrefix6(a, parse6(y.a)!, short)) return void c.out.push(`% ${fmt6(net6(a, len))}/${len} overlaps with ${x.name}`);
    }
  }
  const key = fmt6(eui ? net6(a, len) : a);
  if (!v.addrs.some((x) => x.a === key && x.len === len)) v.addrs.push({ a: key, len, eui: eui || undefined });
}

function v6Route(c: Ctx) {
  const words = c.raw.trim().split(/\s+/).slice(c.no ? 3 : 2);
  const [na, len] = parsePrefix(words[0])!;
  const net = fmt6(net6(na, len));
  let iface: string | undefined;
  let nh: string | undefined;
  let ad = 1;
  for (const w of words.slice(1)) {
    if (isIp6(w)) nh = norm6(w);
    else if (/^\d+$/.test(w)) ad = Number(w);
    else iface = parseIfName(w) ?? iface;
  }
  // "<if>" may be typed as two words (gigabitethernet 0/1)
  if (!iface) {
    const ws = words.slice(1);
    for (let i = 0; i + 1 < ws.length; i++) iface = iface ?? parseIfName(ws[i] + ws[i + 1]);
  }
  const rs = (c.d.routes6 ??= []);
  const same = (r: (typeof rs)[number]) => r.net === net && r.len === len && (!nh || r.nh === nh) && (!iface || r.iface === iface);
  if (c.no) {
    c.d.routes6 = rs.filter((r) => !same(r));
    return;
  }
  if (iface && !findIface(c.d, iface)) return void c.out.push('% Invalid interface');
  if (nh && isLinkLocal(parse6(nh)!) && !iface) return void c.out.push('% Interface has to be specified for a link-local nexthop');
  if (!nh && !iface) throw new Invalid(c.at(3));
  const old = rs.find((r) => r.net === net && r.len === len && r.nh === nh && r.iface === iface);
  if (old) old.ad = ad;
  else rs.push({ net, len, nh, iface, ad });
}

CMDS.push(
  { p: ['ipv6 unicast-routing'], noP: ['ipv6 unicast-routing'], modes: CFG, kinds: L3, h: (c) => void (c.d.v6Routing = !c.no || undefined) },
  {
    p: ['ipv6 route <pfx6> <ip6> [<ad>]', 'ipv6 route <pfx6> <if> [<ad>]', 'ipv6 route <pfx6> <if> <ip6> [<ad>]'],
    noP: ['ipv6 route <pfx6>', 'ipv6 route <pfx6> <ip6> [<ad>]', 'ipv6 route <pfx6> <if> [<ad>]', 'ipv6 route <pfx6> <if> <ip6> [<ad>]'],
    modes: CFG, kinds: L3, h: (c) => v6Route(c),
  },
  {
    p: ['ipv6 address <pfx6>', 'ipv6 address <pfx6> eui-64', 'ipv6 address <ip6> link-local', 'ipv6 address autoconfig', 'ipv6 address autoconfig default'],
    noP: ['ipv6 address', 'ipv6 address <pfx6>', 'ipv6 address <pfx6> eui-64', 'ipv6 address <ip6> link-local', 'ipv6 address autoconfig', 'ipv6 address autoconfig default'],
    modes: IFM, kinds: ALLDEV, h: (c) => eachIf(c, (f) => v6Address(c, f)),
  },
  {
    p: ['ipv6 enable'], noP: ['ipv6 enable'], modes: IFM, kinds: ALLDEV,
    h: (c) => eachIf(c, (f) => {
      if (isL2(f)) throw new Invalid(c.at(0));
      v6Of(f).enable = !c.no || undefined;
    }),
  },
  { p: ['show ipv6 interface brief'], modes: EXEC, kinds: ALLDEV, h: (c) => showV6Brief(c) },
  { p: ['show ipv6 interface', 'show ipv6 interface <if>'], modes: EXEC, kinds: ALLDEV, h: (c) => showV6If(c) },
  { p: ['show ipv6 route', 'show ipv6 route {static|connected|local|ospf}', 'show ipv6 route <ip6>'], modes: EXEC, kinds: ALLDEV, h: (c) => showV6Route(c) },
  { p: ['show ipv6 neighbors', 'show ipv6 neighbors <if>'], modes: EXEC, kinds: ALLDEV, h: (c) => showV6Nd(c) },
  { p: ['clear ipv6 neighbors'], modes: PRIV, kinds: ALLDEV, h: (c) => void (c.d.nd = []) },
);

function pingV6(c: Ctx, typed: string) {
  const dst = norm6(typed)!;
  const vals = c.v.slice(c.v[1] === 'ipv6' ? 3 : 2);
  let count = 5;
  for (let i = 0; i < vals.length; i += 2) {
    if (vals[i] === 'repeat') count = Math.min(100, Math.max(1, Number(vals[i + 1])));
    if (vals[i] === 'source') return void c.out.push('% Use the source interface only with IPv4 in this simulator.');
  }
  if (isLinkLocal(parse6(dst)!)) return void c.out.push('% Output interface is required for a link-local destination (not supported in this simulator; ping a global address instead)');
  c.out.push('Type escape sequence to abort.', `Sending ${count}, 100-byte ICMP Echos to ${dst}, timeout is 2 seconds:`);
  if (!lookup6(routingTable6(c.st, c.d), parse6(dst)!).length) {
    c.out.push('% No valid route for destination', 'Success rate is 0 percent (0/1)');
    return;
  }
  const marks = ping(c.st, c.d, dst, count, undefined, c.now);
  for (let i = 0; i < marks.length; i += 70) c.out.push(marks.slice(i, i + 70).join(''));
  const ok = marks.filter((m) => m === '!').length;
  c.out.push(`Success rate is ${Math.floor((ok * 100) / count)} percent (${ok}/${count})${ok ? ', round-trip min/avg/max = 1/1/2 ms' : ''}`);
}

function showV6Brief(c: Ctx) {
  const l3 = l3Ifaces6(c.st, c.d, false);
  for (const f of c.d.ifaces) {
    const x = l3.find((y) => y.iface === f);
    c.out.push(`${pad(f.name, 23)}[${lineStatus(c.st, c.d, f)}/${protoUp(c.st, c.d, f) ? 'up' : 'down'}]`);
    if (!x) c.out.push('    unassigned');
    else c.out.push(`    ${fmt6(x.ll)}`, ...x.addrs.map((a) => `    ${fmt6(a.a)}`));
  }
}

function showV6If(c: Ctx) {
  const l3 = l3Ifaces6(c.st, c.d, false);
  const want = c.v[3];
  if (want && !findIface(c.d, want)) throw new Invalid(c.at(3));
  const routing = isRouting6(c.d);
  for (const x of l3) {
    if (want && x.iface.name !== want) continue;
    const f = x.iface;
    const st = lineStatus(c.st, c.d, f);
    const learned = f.v6?.learned;
    c.out.push(`${f.name} is ${st}, line protocol is ${protoUp(c.st, c.d, f) ? 'up' : 'down'}`);
    c.out.push(`  IPv6 is ${protoUp(c.st, c.d, f) ? 'enabled' : 'tentative'}, link-local address is ${fmt6(x.ll)} `, '  No Virtual link-local address(es):');
    if (x.addrs.length) {
      c.out.push('  Global unicast address(es):');
      for (const a of x.addrs) {
        const eui = f.v6?.addrs.some((y) => y.eui && inPrefix6(a.a, parse6(y.a)!, y.len));
        const cal = learned && parse6(learned.a) === a.a;
        c.out.push(`    ${fmt6(a.a)}, subnet is ${fmt6(net6(a.a, a.len))}/${a.len} ${cal ? '[EUI/CAL/PRE]' : eui ? '[EUI]' : ''}`);
        if (cal) c.out.push('      valid lifetime 2591998 preferred lifetime 604798');
      }
    } else c.out.push('  No global unicast address is configured');
    const groups = ['FF02::1', ...(routing ? ['FF02::2'] : []), ...[...new Set([x.ll, ...x.addrs.map((a) => a.a)].map((a) => fmt6(solicited(a))))]];
    c.out.push('  Joined group address(es):', ...groups.map((g) => `    ${g}`));
    c.out.push('  MTU is 1500 bytes', '  ICMP error messages limited to one every 100 milliseconds', '  ICMP redirects are enabled', '  ICMP unreachables are sent');
    c.out.push('  ND DAD is enabled, number of DAD attempts: 1', '  ND reachable time is 30000 milliseconds (using 30000)');
    if (routing) {
      c.out.push('  ND advertised reachable time is 0 (unspecified)', '  ND advertised retransmit interval is 0 (unspecified)', ...(f.extra?.some((e) => e.startsWith('ipv6 nd ra suppress')) ? ['  ND RAs are suppressed (periodic)'] : ['  ND router advertisements are sent every 200 seconds', '  ND router advertisements live for 1800 seconds']), '  ND advertised default router preference is Medium', '  Hosts use stateless autoconfig for addresses.');
    } else if (f.v6?.auto) c.out.push('  Default router is ' + (learned ? `${learned.gw} on ${f.name}` : 'not set'));
  }
}

const V6CODES = `Codes: C - Connected, L - Local, S - Static, U - Per-user Static route
       B - BGP, R - RIP, H - NHRP, I1 - ISIS L1
       I2 - ISIS L2, IA - ISIS interarea, IS - ISIS summary, D - EIGRP
       EX - EIGRP external, ND - ND Default, NDp - ND Prefix, DCE - Destination
       NDr - Redirect, O - OSPF Intra, OI - OSPF Inter, OE1 - OSPF ext 1
       OE2 - OSPF ext 2, ON1 - OSPF NSSA ext 1, ON2 - OSPF NSSA ext 2
       a - Application`;

function v6RouteLines(e: Route6): string[] {
  const code = e.code === 'O' ? (e.ospf === 'IA' ? 'OI' : e.ospf === 'E2' ? 'OE2' : 'O') : e.code;
  const head = `${pad(code, 4)}${fmt6(e.net)}/${e.len} [${e.ad}/${e.metric ?? 0}]`;
  if (e.code === 'C' || e.code === 'NDp') return [head, `     via ${e.iface}, directly connected`];
  if (e.code === 'L') return [head, `     via ${e.iface}, receive`];
  if (e.nh !== undefined) return [head, `     via ${fmt6(e.nh)}${e.iface ? ', ' + e.iface : ''}`];
  return [head, `     via ${e.iface}, directly connected`];
}

function showV6Route(c: Ctx) {
  let table = routingTable6(c.st, c.d);
  const learnedNets = new Set(c.d.ifaces.filter((f) => f.v6?.learned).map((f) => fmt6(net6(parse6(f.v6!.learned!.a)!, 64))));
  table = table.map((e) => (e.code === 'C' && learnedNets.has(fmt6(e.net)) ? { ...e, code: 'NDp' as const, ad: 2 } : e));
  const filt = c.v[3];
  if (filt && isIp6(filt)) {
    const a = parse6(filt)!;
    const hit = table.filter((e) => e.code !== 'L' || e.net === a).filter((e) => inPrefix6(a, e.net, e.len)).sort((x, y) => y.len - x.len)[0];
    if (!hit) return void c.out.push('% Route not found');
    const how = hit.code === 'S' ? 'static' : hit.code === 'L' ? 'local' : hit.code === 'C' ? 'connected' : hit.code === 'O' ? `ospf ${c.d.ospf6?.pid ?? 1}` : 'ND';
    c.out.push(`Routing entry for ${fmt6(hit.net)}/${hit.len}`, `  Known via "${how}", distance ${hit.ad}, metric ${hit.metric ?? 0}${hit.code === 'O' ? `, type ${hit.ospf === 'IA' ? 'inter area' : hit.ospf === 'E2' ? 'extern 2' : 'intra area'}` : ''}`, '  Route count is 1/1, share count 0', '  Routing paths:', `    ${hit.nh !== undefined ? fmt6(hit.nh) : 'directly connected'}${hit.iface ? ', ' + hit.iface : ''}`);
    return;
  }
  if (filt === 'static') table = table.filter((e) => e.code === 'S');
  else if (filt === 'connected') table = table.filter((e) => e.code === 'C');
  else if (filt === 'local') table = table.filter((e) => e.code === 'L');
  else if (filt === 'ospf') table = table.filter((e) => e.code === 'O');
  const all = filt ? table : [...table, { code: 'L', net: 0xffn << 120n, len: 8, ad: 0, iface: 'Null0' } as Route6];
  all.sort((a, b) => (a.net < b.net ? -1 : a.net > b.net ? 1 : a.len - b.len));
  c.out.push(`IPv6 Routing Table - default - ${all.length} entries`, V6CODES);
  // equal-cost paths share one header, as IOS prints them
  for (let i = 0; i < all.length; i++) {
    const e = all[i];
    const prev = all[i - 1];
    const lines = v6RouteLines(e);
    if (prev && prev.code === e.code && prev.net === e.net && prev.len === e.len && e.code !== 'L' && e.code !== 'C') c.out.push(...lines.slice(1));
    else c.out.push(...lines);
  }
}

function showV6Nd(c: Ctx) {
  const want = c.v[3];
  c.out.push('IPv6 Address                              Age Link-layer Addr State Interface');
  for (const e of c.d.nd ?? []) {
    if (want && e.iface !== want) continue;
    c.out.push(`${pad(e.ip, 40)}${padL(Math.floor((c.now - e.at) / 60000), 5)} ${e.mac}  ${c.now - e.at < 30_000 ? 'REACH' : 'STALE'} ${shortIf(e.iface)}`);
  }
}

// ---------- stage 4 show output ----------

function natIfs(c: Ctx, side: 'inside' | 'outside') {
  return c.d.ifaces.filter((f) => f.natSide === side).map((f) => `  ${f.name}`);
}

function showNatTrans(c: Ctx) {
  const nat = c.d.nat;
  const rows = nat?.trans ?? [];
  if (!rows.length) return;
  c.out.push('Pro Inside global      Inside local       Outside local      Outside global');
  const ap = (ip: string | undefined, p: number | undefined) => (ip ? (p !== undefined ? `${ip}:${p}` : ip) : '---');
  for (const t of rows) {
    const pro = t.proto === 'any' ? '---' : t.proto;
    c.out.push(`${`${pro} ${ap(t.ig, t.igp)}`.padEnd(22)} ${pad(ap(t.il, t.ilp), 19)}${pad(ap(t.ol, t.olp), 19)}${ap(t.ol, t.olp)}`);
  }
  c.out.push(`Total number of translations: ${rows.length}`, '');
}

function showNatStats(c: Ctx) {
  const nat = c.d.nat ?? { statics: [], rules: [], pools: {}, trans: [], hits: 0, misses: 0 };
  const st = nat.trans.filter((t) => t.static).length;
  const ext = nat.trans.filter((t) => t.proto !== 'any').length;
  c.out.push(
    `Total active translations: ${nat.trans.length} (${st} static, ${nat.trans.length - st} dynamic; ${ext} extended)`,
    'Outside interfaces:', ...natIfs(c, 'outside'),
    'Inside interfaces: ', ...natIfs(c, 'inside'),
    `Hits: ${nat.hits}  Misses: ${nat.misses}`,
    'CEF Translated packets: 0, CEF Punted packets: 0',
    'Expired translations: 0',
    'Dynamic mappings:',
  );
  if (nat.rules.length) c.out.push('-- Inside Source');
  nat.rules.forEach((r, i) => {
    const refs = nat.trans.filter((t) => !t.static && (r.iface ? t.ig === findIface(c.d, r.iface)?.ip : r.pool && nat.pools[r.pool] && ipToInt(t.ig) >= ipToInt(nat.pools[r.pool].start) && ipToInt(t.ig) <= ipToInt(nat.pools[r.pool].end))).length;
    c.out.push(`[Id: ${i + 1}] access-list ${r.acl} ${r.iface ? `interface ${r.iface}` : `pool ${r.pool}`}${r.overload ? ' overload' : ''} refcount ${refs}`);
    const p = r.pool ? nat.pools[r.pool] : undefined;
    if (p) {
      const total = ipToInt(p.end) - ipToInt(p.start) + 1;
      const used = new Set(nat.trans.filter((t) => ipToInt(t.ig) >= ipToInt(p.start) && ipToInt(t.ig) <= ipToInt(p.end)).map((t) => t.ig)).size;
      c.out.push(` pool ${r.pool}: netmask ${p.mask}`, `\tstart ${p.start} end ${p.end}`, `\ttype generic, total addresses ${total}, allocated ${used} (${Math.round((used * 100) / total)}%), misses ${nat.misses}`);
    }
  });
  c.out.push('');
}

function showStandby(c: Ctx) {
  const brief = c.v.includes('brief');
  const only = c.v[2] && c.v[2] !== 'brief' ? c.v[2] : undefined;
  const list = c.d.ifaces.filter((f) => f.hsrp && Object.keys(f.hsrp).length && (!only || f.name === only));
  if (brief) {
    c.out.push('                     P indicates configured to preempt.', '                     |', 'Interface   Grp  Pri P State   Active          Standby         Virtual IP');
    for (const f of list) {
      for (const [k, g] of Object.entries(f.hsrp!)) {
        const pe = hsrpPeers(c.st, c.d, f, Number(k));
        const who = (m: typeof pe.active) => (!m ? 'unknown' : m.d === c.d && m.f === f ? 'local' : m.ip);
        const state = g.state ?? 'Init';
        c.out.push(`${pad(shortIf(f.name), 12)}${pad(k, 5)}${pad(hsrpPrio(c.st, c.d, g), 4)}${g.preempt ? 'P' : ' '} ${pad(state, 8)}${pad(state === 'Init' ? 'unknown' : who(pe.active), 16)}${pad(state === 'Init' ? 'unknown' : who(pe.standby), 16)}${pe.vip ?? 'unknown'}`);
      }
    }
    return;
  }
  for (const f of list) {
    for (const [k, g] of Object.entries(f.hsrp!)) {
      const pe = hsrpPeers(c.st, c.d, f, Number(k));
      const vm = vmacOf(f, Number(k));
      const state = g.state ?? 'Init';
      const mins = Math.floor((c.now - (g.at ?? c.now)) / 1000);
      c.out.push(
        `${f.name} - Group ${k}${f.hsrpVer === 2 ? ' (version 2)' : ''}`,
        `  State is ${state}`,
        `    ${g.changes ?? 0} state change${g.changes === 1 ? '' : 's'}, last state change ${String(Math.floor(mins / 3600)).padStart(2, '0')}:${String(Math.floor(mins / 60) % 60).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`,
        `  Virtual IP address is ${pe.vip ?? 'unknown'}`,
        `  Active virtual MAC address is ${pe.active ? vmacOf(pe.active.f, Number(k)) : 'unknown'}${state === 'Active' ? ' (MAC In Use)' : ''}`,
        `    Local virtual MAC address is ${vm} (v${f.hsrpVer ?? 1} default)`,
        '  Hello time 3 sec, hold time 10 sec',
        `  Preemption ${g.preempt ? 'enabled' : 'disabled'}`,
        `  Active router is ${!pe.active ? 'unknown' : pe.active.f === f && pe.active.d === c.d ? 'local' : `${pe.active.ip}, priority ${pe.active.prio} (expires in 9.4 sec)`}`,
        `  Standby router is ${!pe.standby ? 'unknown' : pe.standby.f === f && pe.standby.d === c.d ? 'local' : `${pe.standby.ip}, priority ${pe.standby.prio} (expires in 9.6 sec)`}`,
        `  Priority ${hsrpPrio(c.st, c.d, g)} (${g.prio !== undefined ? `configured ${g.prio}` : 'default 100'})`,
        ...(g.track ?? []).map((t) => `    Track interface ${t.iface} state ${protoUpByName(c, t.iface) ? 'Up' : 'Down'} decrement ${t.dec}`),
        `  Group name is "hsrp-${shortIf(f.name)}-${k}" (default)`,
      );
    }
  }
}
const protoUpByName = (c: Ctx, n: string) => {
  const f = findIface(c.d, n);
  return !!f && protoUp(c.st, c.d, f);
};

function showNtpStatus(c: Ctx) {
  const s = ntpState(c.st, c.d, c.now);
  if (!s.synced) c.out.push('Clock is unsynchronized, stratum 16, no reference clock');
  else c.out.push(`Clock is synchronized, stratum ${s.stratum}, reference is ${s.ref}`);
  c.out.push('nominal freq is 250.0000 Hz, actual freq is 250.0000 Hz, precision is 2**10', 'ntp uptime is 1500 (1/100 of seconds), resolution is 4000');
  c.out.push(`reference time is ${s.synced ? 'E37A1B2C.3D4E5F60 (' + timestamp(c.now).slice(7) + ' UTC)' : '00000000.00000000 (00:00:00.000 UTC Mon Jan 1 1900)'}`);
  c.out.push(`clock offset is 0.0000 msec, root delay is ${s.synced ? '1.00' : '0.00'} msec`, 'root dispersion is 2.00 msec, peer dispersion is 1.00 msec', 'loopfilter state is \'CTRL\' (Normal Controlled Loop), drift is 0.000000000 s/s', 'system poll interval is 64, last update was 12 sec ago.');
}

function showNtpAssoc(c: Ctx) {
  const s = ntpState(c.st, c.d, c.now);
  c.out.push('', '  address         ref clock       st   when   poll reach  delay  offset   disp');
  if (c.d.ntp?.master) c.out.push(`${s.ref === '127.127.1.1' ? '*' : ' '}~127.127.1.1     .LOCL.           ${padL(c.d.ntp.master - 1, 2)}      8     16   377  0.000   0.000  0.233`);
  for (const p of s.peers) {
    const sel = s.ref === p.ip ? '*' : p.ok ? '+' : ' ';
    c.out.push(p.ok ? `${sel}~${pad(p.ip, 16)}${pad(p.ref, 16)}${padL(p.st, 3)}     12     64   377  1.000  -0.500  1.000` : ` ~${pad(p.ip, 16)}${pad('.INIT.', 16)} 16      -     64     0  0.000   0.000 15937.`);
  }
  c.out.push(' * sys.peer, # selected, + candidate, - outlyer, x falseticker, ~ configured');
}

function showLogging(c: Ctx) {
  const lg = c.d.logging ?? { hosts: [] };
  const n = c.d.log.length;
  const lv = (x: number | undefined, d: number) => (x === -1 ? 'disabled' : `level ${LEVELS[x ?? d]}`);
  c.out.push(
    'Syslog logging: enabled (0 messages dropped, 0 messages rate-limited, 0 flushes, 0 overruns, xml disabled, filtering disabled)',
    '',
    'No Active Message Discriminator.',
    '',
    `    Console logging: ${lv(lg.console, 7)}, ${n} messages logged, xml disabled,`,
    '                     filtering disabled',
    `    Monitor logging: level debugging, 0 messages logged, xml disabled,`,
    '                     filtering disabled',
    `    Buffer logging:  ${lg.buffered === undefined ? 'disabled' : `level ${LEVELS[lg.buffered]}, ${n} messages logged`}, xml disabled,`,
    '                    filtering disabled',
    '    Exception Logging: size (4096 bytes)',
    '    Count and timestamp logging messages: disabled',
    '    Persistent logging: disabled',
    '',
    `    Trap logging: level ${LEVELS[lg.trap ?? 6]}, ${n} message lines logged`,
  );
  for (const h of lg.hosts) c.out.push(`        Logging to ${h}  (udp port 514, audit disabled,`, '              link up),', `              ${n} message lines logged, `, '              0 message lines rate-limited, ', '              0 message lines dropped-by-MD, ', '              xml disabled, sequence number disabled', '              filtering disabled');
  if (lg.buffered !== undefined) c.out.push('', 'Log Buffer (8192 bytes):', '', ...c.d.log);
}

function showSnmpCommunity(c: Ctx) {
  for (const [name, x] of Object.entries(c.d.snmp?.communities ?? {})) {
    c.out.push('', `Community name: ${name}`, `Community Index: ${name}`, `Community SecurityName: ${name}`, `storage-type: nonvolatile\t active${x.acl ? `\taccess-list: ${x.acl}` : ''}`, `access: ${x.mode === 'rw' ? 'read-write' : 'read-only'}`);
  }
  c.out.push('');
}

function showSnmpHost(c: Ctx) {
  for (const h of c.d.snmp?.hosts ?? []) c.out.push(`Notification host: ${h.ip}\tudp-port: 162\ttype: trap`, `user: ${h.community}\tsecurity model: ${h.ver === '2c' ? 'v2c' : 'v1'}`, '');
}

function showIpSsh(c: Ctx) {
  const s = c.d.ssh;
  const on = !!s?.on && !!s.modulus && !(s.ver === 2 && s.modulus < 768);
  c.out.push(on ? `SSH Enabled - version ${s!.ver === 2 ? '2.0' : '1.99'}` : 'SSH Disabled - version 1.99', on ? '' : '%Please create RSA keys to enable SSH (and of atleast 768 bits for SSH v2).');
  c.out.push('Authentication methods:publickey,keyboard-interactive,password', `Authentication timeout: ${s?.timeout ?? 120} secs; Authentication retries: ${s?.retries ?? 3}`, 'Minimum expected Diffie Hellman key size : 2048 bits', `IOS Keys in SECSH format(ssh-rsa, base64 encoded): ${on ? c.d.hostname : 'NONE'}`);
}

function showRsa(c: Ctx) {
  const s = c.d.ssh;
  if (!s?.modulus) return void c.out.push('% Key pair was never generated');
  const dom = c.d.extra.find((x) => x.startsWith('ip domain-name '))?.slice(15) ?? '';
  c.out.push(`% Key pair was generated at: ${timestamp(c.now).slice(7)} UTC`, `Key name: ${c.d.hostname}.${dom}`, `Key type: RSA KEYS`, ` Storage Device: not specified`, ` Usage: General Purpose Key`, ` Key is not exportable.`, ` Key Data:`, `  30820122 300D0609 2A864886 F70D0101 01050003 82010F00 3082010A 02820101 (${s.modulus} bits)`);
}

/** Global running-config lines for stage 4. */
function stage4Global(d: Device): string[] {
  const l: string[] = [];
  const nat = d.nat;
  if (nat) {
    for (const [n, p] of Object.entries(nat.pools)) l.push(`ip nat pool ${n} ${p.start} ${p.end} netmask ${p.mask}`);
    for (const r of nat.rules) l.push(`ip nat inside source list ${r.acl} ${r.iface ? `interface ${r.iface}` : `pool ${r.pool}`}${r.overload ? ' overload' : ''}`);
    for (const s of nat.statics) l.push(s.proto ? `ip nat inside source static ${s.proto} ${s.local} ${s.lport} ${s.global} ${s.gport}` : `ip nat inside source static ${s.local} ${s.global}`);
  }
  if (d.ssh?.ver) l.push(`ip ssh version ${d.ssh.ver}`);
  if (d.ssh?.timeout) l.push(`ip ssh time-out ${d.ssh.timeout}`);
  if (d.ssh?.retries) l.push(`ip ssh authentication-retries ${d.ssh.retries}`);
  if (l.length) l.push('!');
  return l;
}
function stage4Tail(d: Device): string[] {
  const l: string[] = [];
  const lg = d.logging;
  if (lg?.buffered !== undefined) l.push(lg.buffered === 7 ? 'logging buffered 8192' : `logging buffered ${LEVELS[lg.buffered]}`);
  if (lg?.console === -1) l.push('no logging console');
  else if (lg?.console !== undefined && lg.console !== 7) l.push(`logging console ${LEVELS[lg.console]}`);
  if (lg?.trap !== undefined && lg.trap !== 6) l.push(`logging trap ${LEVELS[lg.trap]}`);
  for (const h of lg?.hosts ?? []) l.push(`logging host ${h}`);
  const sn = d.snmp;
  for (const [n, x] of Object.entries(sn?.communities ?? {})) l.push(`snmp-server community ${n} ${x.mode.toUpperCase()}${x.acl ? ' ' + x.acl : ''}`);
  if (sn?.location) l.push(`snmp-server location ${sn.location}`);
  if (sn?.contact) l.push(`snmp-server contact ${sn.contact}`);
  for (const x of d.extra.filter((e) => e.startsWith('snmp-server enable traps'))) l.push(x);
  for (const h of sn?.hosts ?? []) l.push(`snmp-server host ${h.ip}${h.ver === '2c' ? ' version 2c' : ''} ${h.community}`);
  if (l.length) l.push('!');
  return l;
}
function stage4Ntp(d: Device): string[] {
  const l: string[] = [];
  if (d.ntp?.master) l.push(d.ntp.master === 8 ? 'ntp master' : `ntp master ${d.ntp.master}`);
  for (const s of d.ntp?.servers ?? []) l.push(`ntp server ${s}`);
  return l;
}
function stage4If(f: Iface): string[] {
  const l: string[] = [];
  if (f.natSide) l.push(` ip nat ${f.natSide}`);
  if (f.hsrpVer) l.push(' standby version 2');
  for (const [k, g] of Object.entries(f.hsrp ?? {})) {
    if (g.ip) l.push(` standby ${k} ip ${g.ip}`);
    if (g.prio !== undefined) l.push(` standby ${k} priority ${g.prio}`);
    if (g.preempt) l.push(` standby ${k} preempt`);
    for (const t of g.track ?? []) l.push(` standby ${k} track ${t.iface} ${t.dec}`);
  }
  return l;
}

// ---------- v2.0 additions: VRRP, SPAN, RA guard, storm control, AAA servers, file transfer (TFTP/SCP/SFTP, flash) ----------

const SUBMODES: Mode[] = ['tacacs', 'radius', 'sg-tacacs', 'sg-radius', 'raguard'];

CMDS.push(
  // --- VRRP ---
  {
    p: ['vrrp <n> ip <ip>'], noP: ['vrrp <n> ip', 'vrrp <n> ip <ip>', 'vrrp <n>'], modes: IFM, kinds: L3,
    h: (c) =>
      eachIf(c, (f) => {
        const k = String(Number(c.v[1]));
        if (c.no && c.v[2] === undefined) return void (f.vrrp && delete f.vrrp[k]);
        if (Number(k) < 1 || Number(k) > 255) throw new Invalid(c.at(1));
        const g = ((f.vrrp ??= {})[k] ??= {});
        if (c.no) return void (g.ip = undefined);
        if (!f.ip || !f.mask) return void c.out.push(`% Configure an IP address on ${f.name} before VRRP`);
        if (!sameNet(c.v[3]!, f.ip, f.mask)) return void c.out.push(`% ${c.v[3]} is not in the subnet of ${f.name}`);
        g.ip = c.v[3];
      }),
  },
  {
    p: ['vrrp <n> priority <n>'], noP: ['vrrp <n> priority', 'vrrp <n> priority <n>'], modes: IFM, kinds: L3,
    h: (c) =>
      eachIf(c, (f) => {
        const n = Number(c.v[3]);
        if (!c.no && (n < 1 || n > 254)) throw new Invalid(c.at(3));
        const g = ((f.vrrp ??= {})[String(Number(c.v[1]))] ??= {});
        g.prio = c.no ? undefined : n;
      }),
  },
  {
    p: ['vrrp <n> preempt'], noP: ['vrrp <n> preempt'], modes: IFM, kinds: L3,
    h: (c) => eachIf(c, (f) => void (((f.vrrp ??= {})[String(Number(c.v[1]))] ??= {}).preempt = c.no ? false : undefined)),
  },
  {
    p: ['vrrp <n> description <line>'], noP: ['vrrp <n> description'], modes: IFM, kinds: L3,
    h: (c) => eachIf(c, (f) => void (((f.vrrp ??= {})[String(Number(c.v[1]))] ??= {}).desc = c.no ? undefined : c.v[3])),
  },
  { p: ['show vrrp', 'show vrrp brief', 'show vrrp all', 'show vrrp interface <if>', 'show vrrp interface <if> brief'], modes: EXEC, kinds: L3, h: (c) => showVrrp(c) },

  // --- SPAN ---
  {
    p: ['monitor session <n> source interface <if> [{both|rx|tx}]', 'monitor session <n> source vlan <vlan> [{both|rx|tx}]'],
    noP: ['monitor session <n> source interface <if>', 'monitor session <n> source vlan <vlan>', 'monitor session <n>', 'monitor session <n> source'],
    modes: CFG, kinds: SW,
    h: (c) => {
      const k = String(Number(c.v[2]));
      const span = (c.d.span ??= {});
      if (c.no && c.v[3] === undefined) return void delete span[k];
      const s = (span[k] ??= { src: [], vlans: [] });
      if (c.no && c.v[4] === undefined) {
        s.src = [];
        s.vlans = [];
        return;
      }
      if (c.v[4] === 'interface') {
        const f = findIface(c.d, c.v[5]!);
        if (!f || (f.kind !== 'phys' && f.kind !== 'po')) throw new Invalid(c.at(5));
        s.src = s.src.filter((x) => x.iface !== f.name);
        if (c.no) return;
        if (s.dst === f.name) return void c.out.push(`% Interface(s) ${shortIf(f.name)} already configured as monitor destinations`);
        s.src.push({ iface: f.name, dir: (c.v[6] as 'both' | 'rx' | 'tx') ?? 'both' });
      } else {
        const v = Number(c.v[5]);
        s.vlans = s.vlans.filter((x) => x.vlan !== v);
        if (c.no) return;
        if (s.src.length) return void c.out.push('% Cannot add VLAN sources to a session that has interface sources');
        s.vlans.push({ vlan: v, dir: (c.v[6] as 'both' | 'rx' | 'tx') ?? 'both' });
      }
    },
  },
  {
    // a list or range of sources in one line: fa0/1 - 3, fa0/5 rx
    p: ['monitor session <n> source interface <line>'], noP: ['monitor session <n> source interface <line>'], modes: CFG, kinds: SW,
    h: (c) => {
      const k = String(Number(c.v[2]));
      const m = /^(.*?)(?:\s+(both|rx|tx))?$/.exec(c.v[5]!.trim())!;
      const names = expandRange(c.d, m[1]);
      if (!names?.length) throw new Invalid(c.at(5));
      const s = ((c.d.span ??= {})[k] ??= { src: [], vlans: [] });
      for (const n of names) {
        s.src = s.src.filter((x) => x.iface !== n);
        if (c.no) continue;
        if (s.dst === n) return void c.out.push(`% Interface(s) ${shortIf(n)} already configured as monitor destinations`);
        s.src.push({ iface: n, dir: (m[2] as 'both' | 'rx' | 'tx') ?? 'both' });
      }
    },
  },
  {
    p: ['monitor session <n> destination interface <if>'], noP: ['monitor session <n> destination interface <if>', 'monitor session <n> destination'], modes: CFG, kinds: SW,
    h: (c) => {
      const k = String(Number(c.v[2]));
      const span = (c.d.span ??= {});
      if (c.no) {
        if (span[k]) span[k].dst = undefined;
        return;
      }
      const f = findIface(c.d, c.v[5]!);
      if (!f || f.kind !== 'phys') throw new Invalid(c.at(5));
      if (Object.entries(span).some(([n, s]) => s.src.some((x) => x.iface === f.name) || (n !== k && s.dst === f.name)))
        return void c.out.push(`% Interface(s) ${shortIf(f.name)} already configured as monitor sources or destinations`);
      (span[k] ??= { src: [], vlans: [] }).dst = f.name;
    },
  },
  { p: ['show monitor', 'show monitor session <n>', 'show monitor session all'], modes: EXEC, kinds: SW, h: (c) => showMonitor(c) },

  // --- RA guard ---
  {
    p: ['ipv6 nd raguard policy <word>'], noP: ['ipv6 nd raguard policy <word>'], modes: CFG, kinds: SW,
    h: (c) => {
      const pol = (c.d.raPolicies ??= {});
      if (c.no) return void delete pol[c.v[4]!];
      pol[c.v[4]!] ??= { role: 'host' };
      c.sess.mode = 'raguard';
      c.sess.pol = c.v[4];
    },
  },
  {
    p: ['device-role {host|router}'], noP: ['device-role'], modes: ['raguard'],
    h: (c) => void (c.d.raPolicies![c.sess.pol!].role = c.no ? 'host' : (c.v[1] as 'host' | 'router')),
  },
  {
    p: ['ipv6 nd raguard attach-policy [<word>]'], noP: ['ipv6 nd raguard attach-policy [<word>]', 'ipv6 nd raguard'], modes: ['if', 'ifrange'], kinds: SW,
    h: (c) =>
      eachIf(c, (f) => {
        if (c.no) return void (f.raGuard = undefined);
        const name = c.v[4];
        if (name && !c.d.raPolicies?.[name]) (c.d.raPolicies ??= {})[name] = { role: 'host' };
        f.raGuard = name ?? '';
      }),
  },
  { p: ['show ipv6 nd raguard policy', 'show ipv6 nd raguard policy <word>'], modes: EXEC, kinds: SW, h: (c) => showRaGuard(c) },

  // --- storm control ---
  { p: ['show storm-control', 'show storm-control <if>', 'show storm-control <if> {broadcast|multicast|unicast}', 'show storm-control {broadcast|multicast|unicast}'], modes: EXEC, kinds: SW, h: (c) => showStorm(c) },

  // --- AAA servers ---
  {
    p: ['tacacs server <word>'], noP: ['tacacs server <word>'], modes: CFG, kinds: ALLDEV,
    h: (c) => {
      const a = aaaOf(c.d);
      if (c.no) return void delete a.tacacs[c.v[2]!];
      a.tacacs[c.v[2]!] ??= {};
      c.sess.mode = 'tacacs';
      c.sess.srv = c.v[2];
    },
  },
  {
    p: ['radius server <word>'], noP: ['radius server <word>'], modes: CFG, kinds: ALLDEV,
    h: (c) => {
      const a = aaaOf(c.d);
      if (c.no) return void delete a.radius[c.v[2]!];
      a.radius[c.v[2]!] ??= {};
      c.sess.mode = 'radius';
      c.sess.srv = c.v[2];
    },
  },
  {
    p: ['address ipv4 <ip>', 'address ipv4 <ip> auth-port <n> acct-port <n>', 'address ipv4 <ip> auth-port <n>'], noP: ['address ipv4', 'address ipv4 <ip>'], modes: ['tacacs', 'radius'],
    h: (c) => {
      const a = aaaOf(c.d);
      if (c.sess.mode === 'tacacs') {
        if (c.v.length > 3 && c.v[3]) throw new Invalid(c.at(3));
        a.tacacs[c.sess.srv!].ip = c.no ? undefined : c.v[2];
        return;
      }
      const s = a.radius[c.sess.srv!];
      s.ip = c.no ? undefined : c.v[2];
      s.auth = c.no || !c.v[4] ? undefined : Number(c.v[4]);
      s.acct = c.no || !c.v[6] ? undefined : Number(c.v[6]);
    },
  },
  {
    p: ['key <line>'], noP: ['key'], modes: ['tacacs', 'radius'],
    h: (c) => {
      const a = aaaOf(c.d);
      const k = c.no ? undefined : c.v[1]!.replace(/^[07]\s+/, '');
      if (c.sess.mode === 'tacacs') a.tacacs[c.sess.srv!].key = k;
      else a.radius[c.sess.srv!].key = k;
    },
  },
  { p: ['port <n>'], noP: ['port'], modes: ['tacacs'], h: (c) => void (aaaOf(c.d).tacacs[c.sess.srv!].port = c.no ? undefined : Number(c.v[1])) },
  { p: ['timeout <n>', 'single-connection'], noP: ['timeout', 'single-connection'], modes: ['tacacs', 'radius'], h: () => {} },
  {
    p: ['tacacs-server host <ip>', 'tacacs-server host <ip> key <line>'], noP: ['tacacs-server host <ip>'], modes: CFG, kinds: ALLDEV,
    h: (c) => {
      const a = aaaOf(c.d);
      const name = `host ${c.v[2]}`;
      if (c.no) return void delete a.tacacs[name];
      a.tacacs[name] = { ip: c.v[2], key: c.v[4]?.replace(/^[07]\s+/, '') ?? a.tacacs[name]?.key };
    },
  },
  {
    p: ['radius-server host <ip> key <line>', 'radius-server host <ip> auth-port <n> acct-port <n> key <line>', 'radius-server host <ip>', 'radius-server host <ip> auth-port <n> acct-port <n>'], noP: ['radius-server host <ip>'], modes: CFG, kinds: ALLDEV,
    h: (c) => {
      const a = aaaOf(c.d);
      const name = `host ${c.v[2]}`;
      if (c.no) return void delete a.radius[name];
      const hasPorts = c.v[3] === 'auth-port';
      const key = hasPorts ? c.v[8] : c.v[4];
      a.radius[name] = { ip: c.v[2], auth: hasPorts ? Number(c.v[4]) : undefined, acct: hasPorts ? Number(c.v[6]) : undefined, key: key?.replace(/^[07]\s+/, '') ?? a.radius[name]?.key };
    },
  },
  {
    p: ['tacacs-server key <line>', 'radius-server key <line>'], noP: ['tacacs-server key', 'radius-server key'], modes: CFG, kinds: ALLDEV,
    h: (c) => extraLine(c, `${c.v[0]} key`, c.no ? undefined : c.v[2]!.replace(/^[07]\s+/, '')),
  },
  {
    p: ['aaa group server {tacacs+|radius} <word>'], noP: ['aaa group server {tacacs+|radius} <word>'], modes: CFG, kinds: ALLDEV,
    h: (c) => {
      if (!c.no && !c.d.extra.includes('aaa new-model')) throw new Invalid(c.at(0));
      const a = aaaOf(c.d);
      const name = c.v[4]!;
      if (c.no) return void delete a.groups[name];
      const proto = c.v[3] as 'tacacs+' | 'radius';
      if (a.groups[name] && a.groups[name].proto !== proto) return void c.out.push(`% Server group ${name} is already a ${a.groups[name].proto} group`);
      a.groups[name] ??= { proto, servers: [] };
      c.sess.mode = proto === 'tacacs+' ? 'sg-tacacs' : 'sg-radius';
      c.sess.sg = name;
    },
  },
  {
    p: ['server name <word>'], noP: ['server name <word>'], modes: ['sg-tacacs', 'sg-radius'],
    h: (c) => {
      const g = aaaOf(c.d).groups[c.sess.sg!];
      g.servers = g.servers.filter((s) => s !== c.v[2]);
      if (!c.no) g.servers.push(c.v[2]!);
    },
  },
  {
    p: ['aaa authorization exec default <line>', 'aaa authorization exec <word> <line>', 'aaa accounting exec default <line>', 'aaa accounting exec <word> <line>'], noP: ['aaa authorization exec default', 'aaa authorization exec <word>', 'aaa accounting exec default', 'aaa accounting exec <word>'], modes: CFG, kinds: ALLDEV,
    h: (c) => {
      if (!c.no && !c.d.extra.includes('aaa new-model')) throw new Invalid(c.at(0));
      extraLine(c, `aaa ${c.v[1]} exec ${c.v[3]}`, c.no ? undefined : c.v[4]);
    },
  },
  { p: ['login authentication <word>'], noP: ['login authentication', 'login authentication <word>'], modes: ['line'], h: (c) => lineSet(c, 'login', c.no ? undefined : `login authentication ${c.v[2]}`) },
  {
    p: ['test aaa group <word> <word> <word> [legacy]', 'test aaa group <word> <word> <word> new-code'], modes: PRIV, kinds: ALLDEV,
    h: (c) => {
      const r = aaaGroup(c.st, c.d, c.v[3]!, c.v[4]!, c.v[5]!, c.now);
      if (r.verdict === 'accept') c.out.push('Sending password', 'User successfully authenticated', '', 'USER ATTRIBUTES', '', `username             0   "${c.v[4]}"`);
      else if (r.verdict === 'reject') c.out.push('Sending password', 'User rejected');
      else if (r.verdict === 'nogroup') c.out.push(`AAA: Server group ${c.v[3]} is not defined or has no servers`);
      else c.out.push('Sending password', 'No authoritative response from any server.', ...r.notes.map((n) => `  (${n})`));
    },
  },
  { p: ['show tacacs'], modes: EXEC, kinds: ALLDEV, h: (c) => showAaaServers(c, 'tacacs+') },
  { p: ['show aaa servers'], modes: EXEC, kinds: ALLDEV, h: (c) => showAaaServers(c, 'all') },
  { p: ['show aaa method-lists authentication', 'show aaa method-lists all'], modes: EXEC, kinds: ALLDEV, h: (c) => showMethodLists(c) },

  // --- files: flash, TFTP, SCP, SFTP ---
  { p: ['ip scp server enable'], noP: ['ip scp server enable'], modes: CFG, kinds: ALLDEV, h: (c) => extraLine(c, 'ip scp server enable', '') },
  {
    p: ['more <word>'], modes: PRIV, kinds: ALLDEV,
    h: (c) => {
      const name = flashName(c.v[1]!);
      const text = name === undefined ? undefined : c.d.flash?.[name];
      if (text === undefined) return void c.out.push(`%Error opening ${c.v[1]} (No such file or directory)`);
      c.out.push(...text.split('\n'));
    },
  },
  {
    p: ['delete <word>', 'delete /force <word>'], modes: PRIV, kinds: ALLDEV,
    h: (c) => {
      const name = flashName(c.v[c.v.length - 1]!);
      if (name === undefined || c.d.flash?.[name] === undefined) return void c.out.push(`%Error deleting ${c.v[c.v.length - 1]} (No such file or directory)`);
      delete c.d.flash![name];
      c.out.push(`Delete filename [${name}]? `, `Delete flash:/${name}? [confirm]`);
    },
  },
  {
    p: ['copy <word> <word>'], modes: PRIV, kinds: ALLDEV,
    h: (c) => {
      const src = fileArg(c.v[1]!);
      const dst = fileArg(c.v[2]!);
      if (!src) throw new Invalid(c.at(1));
      if (!dst) throw new Invalid(c.at(2));
      startCopy(c, src, dst);
    },
  },
);

// ---------- AAA ----------

function aaaOf(d: Device): AaaConfig {
  return (d.aaa ??= { tacacs: {}, radius: {}, groups: {} });
}

type AaaVerdict = 'accept' | 'reject' | 'error' | 'nogroup';
/** Ask the servers of one method ("group tacacs+", "group radius" or a named group), in order, until one answers. */
export function aaaGroup(st: SimState, d: Device, group: string, user: string, pass: string | undefined, now: number): { verdict: AaaVerdict; server?: string; proto?: string; notes: string[] } {
  const a = d.aaa ?? { tacacs: {}, radius: {}, groups: {} };
  let list: { proto: 'tacacs+' | 'radius'; name: string }[];
  if (group === 'tacacs+') list = Object.keys(a.tacacs).map((name) => ({ proto: 'tacacs+', name }));
  else if (group === 'radius') list = Object.keys(a.radius).map((name) => ({ proto: 'radius', name }));
  else {
    const g = a.groups[group];
    if (!g) return { verdict: 'nogroup', notes: [`server group ${group} is not defined`] };
    list = g.servers.map((name) => ({ proto: g.proto, name }));
  }
  if (!list.length) return { verdict: 'nogroup', notes: [`no ${group === 'radius' ? 'RADIUS' : group === 'tacacs+' ? 'TACACS+' : group} servers are configured`] };
  const notes: string[] = [];
  for (const s of list) {
    const cfg = s.proto === 'tacacs+' ? a.tacacs[s.name] : a.radius[s.name];
    if (!cfg) {
      notes.push(`${s.name}: no such server`);
      continue;
    }
    if (!cfg.ip) {
      notes.push(`${s.name}: no address configured`);
      continue;
    }
    const key = cfg.key ?? d.extra.find((x) => x.startsWith(s.proto === 'tacacs+' ? 'tacacs-server key ' : 'radius-server key '))?.split(' ').slice(2).join(' ');
    const port = s.proto === 'tacacs+' ? (a.tacacs[s.name]?.port ?? 49) : (a.radius[s.name]?.auth ?? 1812);
    const reach = s.proto === 'tacacs+' ? tcpConnect(st, d, cfg.ip, port, now) : udpExchange(st, d, cfg.ip, port, now);
    const srv = Object.values(st.devices).find((x) => x.kind === 'host' && x.host?.ip === cfg.ip);
    const db = srv?.host?.aaa;
    const label = `${s.proto === 'tacacs+' ? 'TACACS+' : 'RADIUS'} server ${cfg.ip}`;
    if (reach !== 'open' || !db || db.proto !== s.proto) {
      notes.push(`${label}: ${reach === 'refused' ? 'connection refused (is it a ' + (s.proto === 'tacacs+' ? 'TACACS+' : 'RADIUS') + ' server, on that port?)' : 'no response (timed out)'}`);
      continue;
    }
    const log = (db.log ??= []);
    const src = l3Ifaces(st, d).find((x) => sameNet(x.ip, cfg.ip!, x.mask))?.ip ?? l3Ifaces(st, d)[0]?.ip ?? d.hostname;
    if (!key || key !== db.key) {
      log.push(s.proto === 'tacacs+' ? `ERROR  from ${src}: bad shared secret, the request could not be decrypted` : `DROP   from ${src}: invalid Message-Authenticator (shared secret mismatch)`);
      notes.push(`${label}: ${s.proto === 'tacacs+' ? 'error (the server could not decrypt the request: key mismatch?)' : 'no response (a RADIUS server silently drops requests with the wrong shared secret)'}`);
      continue;
    }
    const known = db.users[user];
    const ok = known !== undefined && (pass === undefined || known === pass);
    log.push(`${ok ? 'ACCEPT' : 'REJECT'} ${user} from ${src}${!ok ? (known === undefined ? ' (unknown user)' : ' (bad password)') : ''}`);
    if (log.length > 100) log.splice(0, log.length - 100);
    return { verdict: ok ? 'accept' : 'reject', server: cfg.ip, proto: s.proto, notes };
  }
  return { verdict: 'error', notes };
}

/** How a vty login is checked: the method list in use, in order. */
export function vtyMethods(d: Device): { list: string; methods: string[] } {
  const vty = d.lines.vty;
  if (!d.extra.includes('aaa new-model')) {
    if (vty.includes('login local')) return { list: 'login local', methods: ['local'] };
    if (vty.some((l) => l.startsWith('password'))) return { list: 'line password', methods: ['line'] };
    return { list: 'none', methods: [] };
  }
  const named = vty.find((l) => l.startsWith('login authentication '))?.split(' ')[2];
  const name = named ?? 'default';
  const line = d.extra.find((x) => x.startsWith(`aaa authentication login ${name} `));
  if (!line) return { list: name, methods: name === 'default' ? ['local'] : [] };
  return { list: name, methods: line.split(/\s+/).slice(4).reduce<string[]>((acc, w, i, all) => (w === 'group' ? acc : all[i - 1] === 'group' ? [...acc, `group ${w}`] : [...acc, w]), []) };
}

/** A login to a device's vty lines: walk the method list like IOS (an error moves on, a reject stops). */
export function vtyLogin(st: SimState, d: Device, user: string, pass: string | undefined, now: number): { ok: boolean; by: string; notes: string[] } {
  const { list, methods } = vtyMethods(d);
  const notes: string[] = [];
  if (!methods.length) return { ok: false, by: list === 'none' ? 'no login method (no password, no login local)' : `method list ${list} is not defined`, notes };
  for (const m of methods) {
    if (m === 'local' || m === 'local-case') {
      const u = d.extra.find((x) => x.startsWith(`username ${user} `));
      if (!u) {
        if (!d.extra.some((x) => x.startsWith('username '))) {
          notes.push('local: no usernames are configured');
          continue; // an empty local database is an error, so IOS moves on
        }
        return { ok: false, by: 'the local user database (no such user)', notes };
      }
      const pw = u.trim().split(/\s+/).at(-1);
      return pass === undefined || pw === pass ? { ok: true, by: 'the local user database', notes } : { ok: false, by: 'the local user database (wrong password)', notes };
    }
    if (m === 'line') {
      if (!d.lines.vty.some((l) => l.startsWith('password'))) {
        notes.push('line: no line password is set');
        continue;
      }
      return { ok: true, by: 'the line password', notes };
    }
    if (m === 'enable') {
      if (!d.enableSecret && !d.extra.some((x) => x.startsWith('enable password'))) {
        notes.push('enable: no enable password is set');
        continue;
      }
      return { ok: true, by: 'the enable secret', notes };
    }
    if (m === 'none') return { ok: true, by: 'method none (no check at all)', notes };
    if (m.startsWith('group ')) {
      const r = aaaGroup(st, d, m.slice(6), user, pass, now);
      notes.push(...r.notes);
      if (r.verdict === 'accept') return { ok: true, by: `${r.proto === 'tacacs+' ? 'TACACS+' : 'RADIUS'} server ${r.server}`, notes };
      if (r.verdict === 'reject') return { ok: false, by: `${r.proto === 'tacacs+' ? 'TACACS+' : 'RADIUS'} server ${r.server} (it rejected the user, so IOS does not try the next method)`, notes };
    }
  }
  return { ok: false, by: 'no method could answer', notes };
}

function showAaaServers(c: Ctx, which: 'tacacs+' | 'all') {
  const a = c.d.aaa;
  const ts = Object.entries(a?.tacacs ?? {});
  const rs = Object.entries(a?.radius ?? {});
  if (which === 'tacacs+') {
    c.out.push('', 'Tacacs+ Server -  public  :');
    for (const [n, s] of ts) c.out.push(`               Server name: ${n.startsWith('host ') ? '' : n}`, `            Server address: ${s.ip ?? 'none'}`, `               Server port: ${s.port ?? 49}`, `              Socket opens:          0`, `             Socket closes:          0`, `             Total packets in:       0`, `                    Server Status: Alive`, '');
    return;
  }
  let i = 0;
  for (const [n, s] of rs) c.out.push(`RADIUS: id ${++i}, priority ${i}, host ${s.ip ?? 'none'}, auth-port ${s.auth ?? 1812}, acct-port ${s.acct ?? 1813}, hostname ${n.startsWith('host ') ? '' : n}`, '     State: current UP, duration 0s, previous duration 0s');
  for (const [n, s] of ts) c.out.push(`TACACS+: id ${++i}, priority ${i}, host ${s.ip ?? 'none'}, port ${s.port ?? 49}, hostname ${n.startsWith('host ') ? '' : n}`, '     State: current UP, duration 0s, previous duration 0s');
  if (!i) c.out.push('% No AAA servers are configured');
}

function showMethodLists(c: Ctx) {
  if (!c.d.extra.includes('aaa new-model')) return void c.out.push('% AAA is not enabled (aaa new-model)');
  c.out.push('authen queue=AAA_ML_AUTHEN_LOGIN');
  for (const x of c.d.extra.filter((e) => e.startsWith('aaa authentication login '))) {
    const w = x.split(/\s+/);
    c.out.push(`  name=${w[3]} valid=TRUE id=0 :state=ALIVE : ${w.slice(4).join(' ').replace(/group /g, '').toUpperCase()}`);
  }
}

// ---------- VRRP ----------

function showVrrp(c: Ctx) {
  const brief = c.v.includes('brief');
  const only = c.v[2] === 'interface' ? findIface(c.d, c.v[3]!) : undefined;
  if (c.v[2] === 'interface' && !only) throw new Invalid(c.at(3));
  const rows: string[] = [];
  for (const f of c.d.ifaces) {
    if (only && f !== only) continue;
    for (const [k, g] of Object.entries(f.vrrp ?? {})) {
      const prio = vrrpPrio(f, g);
      const state = g.state ?? 'Init';
      const { master } = f.ip && f.mask ? vrrpPeers(c.st, f, Number(k)) : { master: undefined };
      const mAddr = state === 'Init' ? 'unknown' : master ? master.ip : 'unknown';
      const down = vrrpDownMs(prio);
      if (brief) {
        if (!rows.length) rows.push('Interface          Grp Pri Time  Own Pre State   Master addr     Group addr');
        rows.push(`${pad(shortIf(f.name), 19)}${pad(k, 4)}${pad(prio, 4)}${pad(down, 6)}${pad(prio === 255 ? 'Y' : '', 4)}${pad(g.preempt === false ? '' : 'Y', 4)}${pad(state, 8)}${pad(mAddr, 16)}${g.ip ?? 'unknown'}`);
        continue;
      }
      rows.push(
        `${f.name} - Group ${k}${g.desc ? `  ${g.desc}` : ''}`,
        `  State is ${state}`,
        `  Virtual IP address is ${g.ip ?? 'unknown'}`,
        `  Virtual MAC address is ${vrrpMac(Number(k))}`,
        '  Advertisement interval is 1.000 sec',
        `  Preemption ${g.preempt === false ? 'disabled' : 'enabled'}`,
        `  Priority is ${prio}${prio === 255 ? ' (owner of the virtual address)' : ''}`,
        state === 'Master'
          ? `  Master Router is ${f.ip} (local), priority is ${prio}`
          : `  Master Router is ${master ? `${master.ip}, priority is ${master.prio}` : 'unknown, priority is unknown'}`,
        '  Master Advertisement interval is 1.000 sec',
        `  Master Down interval is ${(down / 1000).toFixed(3)} sec${state === 'Backup' ? ` (expires in ${((down - 500) / 1000).toFixed(3)} sec)` : ''}`,
        '',
      );
    }
  }
  c.out.push(...rows);
}

// ---------- SPAN ----------

function showMonitor(c: Ctx) {
  const all = Object.entries(c.d.span ?? {}).sort((a, b) => +a[0] - +b[0]);
  const want = c.v[2] === 'session' && c.v[3] !== 'all' ? String(Number(c.v[3])) : undefined;
  const list = want ? all.filter(([k]) => k === want) : all;
  if (want && !list.length) return void c.out.push(`% Session ${want} is not configured`);
  for (const [k, s] of list) {
    const dirs = (d: string) => s.src.filter((x) => x.dir === d).map((x) => shortIf(x.iface)).join(',');
    const vdirs = (d: string) => s.vlans.filter((x) => x.dir === d).map((x) => x.vlan).join(',');
    c.out.push(`Session ${k}`, '---------', 'Type                   : Local Session');
    if (s.src.length) {
      c.out.push('Source Ports           :');
      for (const d of ['rx', 'tx', 'both']) if (dirs(d)) c.out.push(`    ${pad(d === 'rx' ? 'RX Only' : d === 'tx' ? 'TX Only' : 'Both', 19)}: ${dirs(d)}`);
    }
    if (s.vlans.length) {
      c.out.push('Source VLANs           :');
      for (const d of ['rx', 'tx', 'both']) if (vdirs(d)) c.out.push(`    ${pad(d === 'rx' ? 'RX Only' : d === 'tx' ? 'TX Only' : 'Both', 19)}: ${vdirs(d)}`);
    }
    c.out.push(`Destination Ports      : ${s.dst ? shortIf(s.dst) : ''}`);
    if (s.dst) c.out.push('    Encapsulation      : Native', '          Ingress      : Disabled');
    c.out.push('');
  }
}

// ---------- RA guard ----------

function showRaGuard(c: Ctx) {
  const pols = Object.entries(c.d.raPolicies ?? {}).filter(([n]) => !c.v[5] || n === c.v[5]);
  if (c.v[5] && !pols.length) return void c.out.push(`% Policy ${c.v[5]} not found`);
  const attached = c.d.ifaces.filter((f) => f.raGuard !== undefined);
  for (const [n, p] of pols) {
    c.out.push(`Policy ${n} configuration:`, `  device-role ${p.role}`, `Policy ${n} is applied on the following targets:`, 'Target               Type  Policy               Feature        Target range');
    for (const f of attached.filter((f) => f.raGuard === n)) c.out.push(`${pad(shortIf(f.name), 21)}PORT  ${pad(n, 21)}RA guard       vlan all`);
  }
  const deflt = attached.filter((f) => f.raGuard === '');
  if (!c.v[5] && deflt.length) {
    c.out.push('Policy default configuration:', '  device-role host', 'Policy default is applied on the following targets:', 'Target               Type  Policy               Feature        Target range');
    for (const f of deflt) c.out.push(`${pad(shortIf(f.name), 21)}PORT  ${pad('default', 21)}RA guard       vlan all`);
  }
}

// ---------- storm control ----------

/** The storm-control broadcast level (rising threshold, %) and action on a port. */
export function stormOf(f: Iface): { level?: number; falling?: number; action?: 'shutdown' | 'trap' } {
  const lv = f.extra?.find((x) => x.startsWith('storm-control broadcast level '));
  const ac = f.extra?.find((x) => x.startsWith('storm-control action '));
  const nums = lv?.split(/\s+/).slice(3).map(Number).filter((n) => !Number.isNaN(n));
  return { level: nums?.[0], falling: nums?.[1], action: ac?.split(' ')[2] as 'shutdown' | 'trap' | undefined };
}
/** How much broadcast a storming PC sends, as a share of the link. */
export const STORM_PCT = 60;

function showStorm(c: Ctx) {
  const name = c.v[2] && !['broadcast', 'multicast', 'unicast'].includes(c.v[2]) ? c.v[2] : undefined;
  const ports = c.d.ifaces.filter((f) => f.kind === 'phys' && (name ? f.name === findIface(c.d, name)?.name : f.extra?.some((x) => x.startsWith('storm-control '))));
  if (name && !ports.length) throw new Invalid(c.at(2));
  c.out.push('Interface  Filter State   Upper        Lower        Current', '---------  -------------  -----------  -----------  ----------');
  for (const f of ports) {
    const s = stormOf(f);
    const pe = peerOf(c.st, c.d, f);
    const storming = !!(pe && pe[0].kind === 'host' && pe[0].host?.storm) && physUp(c.st, c.d, f) && !f.errDisabled;
    const cur = storming ? STORM_PCT : 0;
    const state = s.level === undefined ? 'inactive' : f.errDisabled ? 'Link Down' : storming && cur > s.level ? 'Blocking' : 'Forwarding';
    const pct = (n: number | undefined) => (n === undefined ? '100.00%' : `${n.toFixed(2)}%`);
    c.out.push(`${pad(shortIf(f.name), 11)}${pad(state, 15)}${pad(pct(s.level), 13)}${pad(pct(s.falling ?? s.level), 13)}${cur.toFixed(2)}%`);
  }
}

// ---------- files ----------

type FileArg =
  | { kind: 'run' }
  | { kind: 'start' }
  | { kind: 'flash'; name?: string }
  | { kind: 'remote'; proto: 'tftp' | 'scp' | 'sftp' | 'ftp'; host?: string; user?: string; pass?: string; name?: string };

/** running-config / startup-config / flash:NAME / tftp: / tftp://ip/name / scp://user:pass@ip/name ... */
function fileArg(s: string): FileArg | undefined {
  const low = s.toLowerCase();
  if (low.length >= 3 && 'running-config'.startsWith(low)) return { kind: 'run' };
  if (low === 'system:running-config') return { kind: 'run' };
  if (low.length >= 3 && 'startup-config'.startsWith(low)) return { kind: 'start' };
  if (low === 'nvram:startup-config') return { kind: 'start' };
  const fl = /^flash0?:\/?(.*)$/i.exec(s);
  if (fl) return { kind: 'flash', name: fl[1] || undefined };
  const m = /^(tftp|scp|sftp|ftp):(?:\/\/(?:([^:@/]+)(?::([^@/]*))?@)?([^/]+)\/?(.*))?$/i.exec(s);
  if (m) return { kind: 'remote', proto: m[1].toLowerCase() as 'tftp', user: m[2], pass: m[3], host: m[4], name: m[5] || undefined };
  return undefined;
}
const flashName = (s: string) => {
  const f = fileArg(s);
  return f?.kind === 'flash' ? f.name : /^[\w.-]+$/.test(s) ? s : undefined;
};
interface CopyJob { src: FileArg; dst: FileArg; step: number }
/** Start (or continue) a copy: ask for what the command line left out, like IOS, then do it. */
function startCopy(c: Ctx, src: FileArg, dst: FileArg) {
  if ((src.kind === 'remote' && src.proto === 'ftp') || (dst.kind === 'remote' && dst.proto === 'ftp'))
    return void c.out.push('% Labpane: FTP is not simulated. Use tftp:, scp: or sftp: (v2.0 exam topic 4.2 is SFTP and SCP).');
  if (src.kind === 'remote' && dst.kind === 'remote') return void c.out.push('%Error: copying from one server to another is not supported');
  if (src.kind === dst.kind && src.kind !== 'flash') return void c.out.push('%Error: source and destination are the same');
  if (src.kind === 'run' && dst.kind === 'start') {
    saveStartup(c);
    return void c.out.push('Destination filename [startup-config]? ', 'Building configuration...', '[OK]');
  }
  c.sess.copy = { src, dst, step: 0 };
  copyNext(c.st, c.d, c.sess, undefined, c.now, c.out);
}

/** The next question of a copy dialogue, or undefined when nothing is missing. */
function copyQuestion(d: Device, job: CopyJob): { q: string; set: (a: string) => void } | undefined {
  const r = job.src.kind === 'remote' ? job.src : job.dst.kind === 'remote' ? job.dst : undefined;
  const dir = job.src.kind === 'remote' ? 'Source' : 'Destination';
  const defName = job.src.kind === 'run' ? `${d.hostname.toLowerCase()}-confg` : job.src.kind === 'start' ? `${d.hostname.toLowerCase()}-confg` : job.src.kind === 'flash' ? job.src.name ?? '' : '';
  if (r && !r.host) return { q: `Address or name of remote host []? `, set: (a) => void (r.host = a.trim() || undefined) };
  if (r && r.proto !== 'tftp' && !r.user) return { q: `${dir} username [${d.hostname}]? `, set: (a) => void (r.user = a.trim() || d.hostname) };
  if (r && !r.name) return job.src.kind === 'remote' ? { q: 'Source filename []? ', set: (a) => void (r.name = a.trim() || undefined) } : { q: `Destination filename [${defName}]? `, set: (a) => void (r.name = a.trim() || defName) };
  if (job.src.kind === 'flash' && !job.src.name) return { q: 'Source filename []? ', set: (a) => void ((job.src as { name?: string }).name = a.trim() || undefined) };
  if (job.dst.kind === 'flash' && !job.dst.name) {
    const def = job.src.kind === 'remote' ? job.src.name ?? '' : defName;
    return { q: `Destination filename [${def}]? `, set: (a) => void ((job.dst as { name?: string }).name = a.trim() || def) };
  }
  if (job.src.kind === 'remote' && job.dst.kind === 'run' && job.step === 0)
    return { q: 'Destination filename [running-config]? ', set: () => void (job.step = 1) };
  if (r && r.proto !== 'tftp' && r.pass === undefined) return { q: 'Password: ', set: (a) => void (r.pass = a.trim()) };
  return undefined;
}

/** Feed an answer to the copy dialogue (or start it with answer undefined); runs the copy once everything is known. */
function copyNext(st: SimState, d: Device, sess: Session, answer: string | undefined, now: number, out: string[]) {
  const job = sess.copy!;
  if (answer !== undefined) {
    const q = copyQuestion(d, job);
    if (q) q.set(answer);
  }
  const r = job.src.kind === 'remote' ? job.src : job.dst.kind === 'remote' ? job.dst : undefined;
  if (r && answer !== undefined && r.host === undefined) {
    sess.copy = undefined;
    return void out.push('%Error parsing filename (Bad host name or IP address)');
  }
  const next = copyQuestion(d, job);
  if (next) {
    if (job.dst.kind === 'remote' && r && r.proto !== 'tftp' && next.q === 'Password: ') out.push(`Writing ${r.name}`);
    sess.ask = next.q;
    return;
  }
  sess.ask = undefined;
  sess.copy = undefined;
  doCopy(st, d, job, now, out);
}

const urlOf = (r: Extract<FileArg, { kind: 'remote' }>) => `${r.proto}://${r.user && r.proto !== 'tftp' ? r.user + '@' : ''}${r.host}/${r.name}`;
const copied = (n: number) => `${n} bytes copied in ${(0.2 + n / 20000).toFixed(3)} secs (${Math.round(n / (0.2 + n / 20000))} bytes/sec)`;

function doCopy(st: SimState, d: Device, job: CopyJob, now: number, out: string[]) {
  // read the source
  let text: string | undefined;
  const { src, dst } = job;
  if (src.kind === 'run') text = runningConfig(st, d, false) + '\n';
  else if (src.kind === 'start') {
    if (!d.startup) return void out.push('%Error opening nvram:/startup-config (No such file or directory)');
    text = d.startup + '\n';
  } else if (src.kind === 'flash') {
    text = d.flash?.[src.name!];
    if (text === undefined) return void out.push(`%Error opening flash:/${src.name} (No such file or directory)`);
  } else {
    const got = transfer(st, d, src, 'get', undefined, now);
    if (typeof got !== 'string' || got.startsWith('%')) return void out.push(typeof got === 'string' ? got : '%Error');
    text = got.slice(1);
    out.push(`Accessing ${urlOf(src)}...`);
    if (src.proto === 'tftp') out.push(`Loading ${src.name} from ${src.host} (via ${viaIf(st, d, src.host!)}): !`, `[OK - ${text.length} bytes]`);
    else out.push(src.proto === 'scp' ? ` Sink: C0644 ${text.length} ${src.name}` : '!', '');
  }
  // write the destination
  if (dst.kind === 'remote') {
    const put = transfer(st, d, dst, 'put', text, now);
    if (put !== true) return void out.push(put as string);
    if (dst.proto === 'tftp') out.push('!!');
    else if (dst.proto === 'scp') out.push(` Sink: C0644 ${text.length} ${dst.name}`, '!');
    else out.push('!');
    out.push(copied(text.length));
    return;
  }
  if (dst.kind === 'flash') {
    (d.flash ??= {})[dst.name!] = text;
    if (src.kind !== 'remote') out.push(`Destination filename [${dst.name}]? `);
    out.push(copied(text.length));
    return;
  }
  if (dst.kind === 'start') {
    out.push('% Labpane: copy the file to running-config, check it, then save it with copy running-config startup-config.');
    return;
  }
  // into running-config: merge, line by line, like typing it in configuration mode
  const errs = applyConfig(st, d, text, now);
  out.push(copied(text.length));
  if (errs.length) out.push(...errs.slice(0, 5).map((e) => `% Line not accepted: ${e}`));
  const from = src.kind === 'remote' ? urlOf(src) : src.kind === 'flash' ? `flash:/${src.name}` : 'nvram:startup-config';
  emitLog(st, d.name, `*${timestamp(now)}: %SYS-5-CONFIG_I: Configured from ${from} by console`);
}

const viaIf = (st: SimState, d: Device, ip: string) => {
  const r = lookup(routingTable(st, d), ip)[0];
  return r?.iface ? shortIf(r.iface) : 'GigabitEthernet0/0';
};

/** One TFTP/SCP/SFTP transfer through the data plane: a string starting with '%' is an IOS error, 'f'+text is a file read, true is a write. */
function transfer(st: SimState, d: Device, r: Extract<FileArg, { kind: 'remote' }>, op: 'get' | 'put', text: string | undefined, now: number): string | true {
  const url = urlOf(r);
  const srv = Object.values(st.devices).find((x) => x.kind === 'host' && x.host?.ip === r.host);
  if (r.proto === 'tftp') {
    const reach = udpExchange(st, d, r.host!, 69, now);
    if (reach !== 'open') return `%Error opening ${url} (${reach === 'refused' ? 'Connection refused' : 'Timed out'})`;
    const files = (srv!.host!.files ??= {});
    if (op === 'get') return files[r.name!] === undefined ? `%Error opening ${url} (No such file or directory)` : 'f' + files[r.name!];
    files[r.name!] = text!;
    return true;
  }
  const reach = tcpConnect(st, d, r.host!, 22, now);
  if (reach !== 'open') return `%Error opening ${url} (${reach === 'refused' ? 'Connection refused by remote host' : reach === 'unreachable' ? 'No route to host' : 'Timed out'})`;
  if (!srv) {
    // another IOS device as the SCP server
    const target = Object.values(st.devices).find((x) => x.ifaces.some((f) => f.ip === r.host));
    if (!target || r.proto !== 'scp') return `%Error opening ${url} (Connection refused by remote host)`;
    const why = scpServerRefuses(st, target, r.user!, r.pass, now);
    if (why) return `%Error opening ${url} (${why.startsWith('auth') ? 'Permission denied' : 'Connection closed by remote host'})`;
    const fl = (target.flash ??= {});
    if (op === 'get') return fl[r.name!.replace(/^flash:\/?/, '')] === undefined ? `%Error opening ${url} (No such file or directory)` : 'f' + fl[r.name!.replace(/^flash:\/?/, '')];
    fl[r.name!.replace(/^flash:\/?/, '')] = text!;
    return true;
  }
  const users = srv.host!.users ?? {};
  if (users[r.user!] === undefined || users[r.user!] !== r.pass) return `%Error opening ${url} (Permission denied)`;
  const files = (srv.host!.files ??= {});
  if (op === 'get') return files[r.name!] === undefined ? `%Error opening ${url} (No such file or directory)` : 'f' + files[r.name!];
  files[r.name!] = text!;
  return true;
}

/** Why an IOS device refuses to act as an SCP server for this user (undefined: it accepts). */
export function scpServerRefuses(st: SimState, d: Device, user: string, pass: string | undefined, now: number): string | undefined {
  if (!d.extra.includes('ip scp server enable')) return 'closed: the SCP server is off (ip scp server enable)';
  if (!d.extra.includes('aaa new-model')) return 'closed: the SCP server needs AAA (aaa new-model, a login list and exec authorization)';
  const login = vtyLogin(st, d, user, pass, now);
  if (!login.ok) return `auth: login refused by ${login.by}`;
  const authz = d.extra.find((x) => x.startsWith('aaa authorization exec default '));
  if (!authz) return 'closed: no exec authorization (aaa authorization exec default local), so the session has no privilege level';
  const u = d.extra.find((x) => x.startsWith(`username ${user} `));
  if (/\blocal\b/.test(authz) && !/privilege 15\b/.test(u ?? '')) return `closed: ${user} does not have privilege 15, which SCP needs`;
  return undefined;
}

/** Merge configuration text into the running configuration (copy ... running-config). Returns lines IOS rejected. */
function applyConfig(st: SimState, d: Device, text: string, now: number): string[] {
  const sess: Session = { dev: d.name, mode: 'config', ifs: [], vlans: [] };
  const bad: string[] = [];
  const skip = /^(!|end$|version |Building configuration|Current configuration|boot-start-marker|boot-end-marker|no service pad|service timestamps|system mtu|vlan internal|ip forward-protocol|ip http|no aaa new-model|line vty 5 15)/;
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\s+$/, '');
    if (!line.trim() || skip.test(line.trim())) continue;
    if (!/^\s/.test(line)) {
      sess.mode = 'config';
      sess.ifs = [];
      sess.vlans = [];
    }
    const tmp: string[] = [];
    const ok = runCommand(st, d, sess, line.trim(), '', tmp, now);
    if (!ok || tmp.some((x) => x.startsWith('% Invalid') || x.startsWith('% Incomplete'))) bad.push(line.trim());
  }
  return bad;
}

/** Running-config lines for the additions above. */
function v2Groups(d: Device): string[] {
  const l: string[] = [];
  for (const [n, g] of Object.entries(d.aaa?.groups ?? {})) l.push(`aaa group server ${g.proto} ${n}`, ...g.servers.map((s) => ` server name ${s}`), '!');
  return l;
}
function v2Global(d: Device): string[] {
  const l: string[] = [];
  for (const x of d.extra.filter((e) => /^aaa (authorization|accounting) /.test(e))) l.push(x);
  return l;
}
function v2Tail(d: Device): string[] {
  const l: string[] = [];
  const a = d.aaa;
  for (const [n, s] of Object.entries(a?.tacacs ?? {}))
    if (n.startsWith('host ')) l.push(`tacacs-server host ${s.ip}${s.key ? ` key ${s.key}` : ''}`);
    else l.push(`tacacs server ${n}`, ...(s.ip ? [` address ipv4 ${s.ip}`] : []), ...(s.key ? [` key ${s.key}`] : []), ...(s.port ? [` port ${s.port}`] : []), '!');
  for (const [n, s] of Object.entries(a?.radius ?? {}))
    if (n.startsWith('host ')) l.push(`radius-server host ${s.ip}${s.auth ? ` auth-port ${s.auth} acct-port ${s.acct ?? 1813}` : ''}${s.key ? ` key ${s.key}` : ''}`);
    else l.push(`radius server ${n}`, ...(s.ip ? [` address ipv4 ${s.ip} auth-port ${s.auth ?? 1812} acct-port ${s.acct ?? 1813}`] : []), ...(s.key ? [` key ${s.key}`] : []), '!');
  for (const x of d.extra.filter((e) => /^(tacacs-server|radius-server) key /.test(e))) l.push(x);
  if (d.extra.includes('ip scp server enable')) l.push('ip scp server enable');
  for (const [n, p] of Object.entries(d.raPolicies ?? {})) l.push(`ipv6 nd raguard policy ${n}`, ...(p.role !== 'host' ? [` device-role ${p.role}`] : []), '!');
  for (const [k, s] of Object.entries(d.span ?? {}).sort((x, y) => +x[0] - +y[0])) {
    for (const x of s.src) l.push(`monitor session ${k} source interface ${shortIf(x.iface)}${x.dir !== 'both' ? ' ' + x.dir : ''}`);
    for (const x of s.vlans) l.push(`monitor session ${k} source vlan ${x.vlan}${x.dir !== 'both' ? ' ' + x.dir : ''}`);
    if (s.dst) l.push(`monitor session ${k} destination interface ${shortIf(s.dst)}`);
  }
  return l;
}
function v2If(f: Iface): string[] {
  const l: string[] = [];
  for (const [k, g] of Object.entries(f.vrrp ?? {})) {
    if (g.desc) l.push(` vrrp ${k} description ${g.desc}`);
    if (g.ip) l.push(` vrrp ${k} ip ${g.ip}`);
    if (g.prio !== undefined) l.push(` vrrp ${k} priority ${g.prio}`);
    if (g.preempt === false) l.push(` no vrrp ${k} preempt`);
  }
  if (f.raGuard !== undefined) l.push(` ipv6 nd raguard attach-policy${f.raGuard ? ' ' + f.raGuard : ''}`);
  return l;
}

interface Pat {
  cmd: Cmd;
  specs: Spec[];
  no: boolean;
  order: number;
}
const PATS: Pat[] = [];
CMDS.forEach((cmd, i) => {
  for (const p of cmd.p) PATS.push({ cmd, specs: parsePattern(p), no: false, order: i });
  for (const p of cmd.noP ?? []) PATS.push({ cmd, specs: [{ t: 'kw', w: ['no'] }, ...parsePattern(p)], no: true, order: i });
});

// ---------- matching ----------

interface Outcome {
  pat: Pat;
  kind: 'full' | 'inc' | 'fail';
  ti: number; // first token not consumed (fail position)
  vals: (string | undefined)[];
  toks: number[]; // token index per spec
  kws: Map<number, { w: string; exact: boolean; path: string }>;
  next?: Spec; // for help: the spec waiting at the end of input
}

function runPat(pat: Pat, toks: Tok[], raw: string): Outcome[] {
  const res: Outcome[] = [];
  const go = (si: number, ti: number, vals: (string | undefined)[], tix: number[], kws: Outcome['kws']) => {
    const specs = pat.specs;
    if (si === specs.length) {
      res.push({ pat, kind: ti === toks.length ? 'full' : 'fail', ti, vals, toks: tix, kws });
      return;
    }
    const sp = specs[si];
    if (ti === toks.length) {
      if (specs.slice(si).every((x) => x.opt)) res.push({ pat, kind: 'full', ti, vals: [...vals, ...specs.slice(si).map(() => undefined)], toks: tix, kws });
      res.push({ pat, kind: 'inc', ti, vals, toks: tix, kws, next: sp });
      return;
    }
    if (sp.opt) go(si + 1, ti, [...vals, undefined], [...tix, ti], kws);
    const tok = toks[ti].s;
    if (sp.t === 'kw') {
      const low = tok.toLowerCase();
      const exact = sp.w.find((w) => w === low);
      const cands = exact ? [exact] : sp.w.filter((w) => w.startsWith(low));
      if (!cands.length) res.push({ pat, kind: 'fail', ti, vals, toks: tix, kws });
      const path = vals.filter((x) => x !== undefined).join(' ');
      for (const w of cands) go(si + 1, ti + 1, [...vals, w], [...tix, ti], new Map(kws).set(ti, { w, exact: !!exact, path }));
    } else {
      const r = P[sp.p].take(toks, ti, raw);
      if (!r) res.push({ pat, kind: 'fail', ti, vals, toks: tix, kws });
      else go(si + 1, ti + r.n, [...vals, r.v], [...tix, ti], kws);
    }
  };
  go(0, 0, [], [], new Map());
  return res;
}

function candidates(d: Device, mode: Mode): Pat[] {
  const ok = (p: Pat, m: Mode) => p.cmd.modes.includes(m) && (!p.cmd.kinds || p.cmd.kinds.includes(d.kind));
  const own = PATS.filter((p) => ok(p, mode));
  // Global configuration commands also work from any configuration submode (IOS then leaves the submode).
  if (mode !== 'user' && mode !== 'priv' && mode !== 'config') {
    const names = new Set(own.map((p) => p.specs.map((s) => (s.t === 'kw' ? s.w.join('|') : s.p)).join(' ')));
    for (const p of PATS) if (ok(p, 'config') && !names.has(p.specs.map((s) => (s.t === 'kw' ? s.w.join('|') : s.p)).join(' '))) own.push(p);
  }
  return own;
}

type Parsed =
  | { kind: 'full'; o: Outcome }
  | { kind: 'ambiguous' }
  | { kind: 'inc' }
  | { kind: 'fail'; ti: number }
  | { kind: 'empty' };

function parse(d: Device, mode: Mode, toks: Tok[], raw: string): { r: Parsed; all: Outcome[] } {
  if (!toks.length) return { r: { kind: 'empty' }, all: [] };
  let all = candidates(d, mode).flatMap((p) => runPat(p, toks, raw));
  // An exact keyword beats prefixes of longer keywords at the same position ("ip route" vs "ip routing").
  for (let k = 0; k < toks.length; k++) {
    const groups = new Map<string, Outcome[]>();
    for (const o of all) {
      const kw = o.kws.get(k);
      if (kw) groups.set(kw.path, [...(groups.get(kw.path) ?? []), o]);
    }
    for (const g of groups.values()) {
      if (g.some((o) => o.kws.get(k)!.exact)) {
        const drop = new Set(g.filter((o) => !o.kws.get(k)!.exact));
        all = all.filter((o) => !drop.has(o));
      } else {
        const words = new Set(g.map((o) => o.kws.get(k)!.w));
        if (words.size > 1) return { r: { kind: 'ambiguous' }, all };
      }
    }
  }
  const full = all.filter((o) => o.kind === 'full').sort((a, b) => a.pat.order - b.pat.order);
  if (full.length) return { r: { kind: 'full', o: full[0] }, all };
  if (all.some((o) => o.kind === 'inc')) return { r: { kind: 'inc' }, all };
  return { r: { kind: 'fail', ti: Math.max(0, ...all.map((o) => o.ti)) }, all };
}

// ---------- running a line ----------

const PIPE = ['include', 'exclude', 'begin', 'section'];

/** copy run start: keeps the text for show startup-config and the configuration itself, for reload. */
function saveStartup(c: Ctx) {
  c.d.startup = runningConfig(c.st, c.d, false);
  c.d.saved = JSON.stringify({ ...c.d, startup: undefined, saved: undefined });
}

/** reload: the device starts again from what was saved; anything unsaved and everything learned is gone. */
function reloadDevice(st: SimState, d: Device, sess: Session, now: number): string {
  void now;
  const fresh: Device = d.saved
    ? JSON.parse(d.saved)
    : newDevice(d.name, d.kind, { model: d.model, ports: d.ifaces.filter((f) => f.kind === 'phys').map((f) => f.name) });
  Object.assign(fresh, { startup: d.startup, saved: d.saved, arp: [], mac: [], log: [], nd: [], seen: [] });
  if (fresh.dhcp) fresh.dhcp.bindings = [];
  if (fresh.snoop) fresh.snoop.bindings = [];
  if (fresh.dai) Object.assign(fresh.dai, { drops: {}, fwd: {} });
  for (const o of [fresh.ospf, fresh.ospf6]) if (o) Object.assign(o, { nbrs: [], warned: [] });
  for (const f of fresh.ifaces) {
    f.errDisabled = f.errAt = undefined;
    if (f.psec) Object.assign(f.psec, { macs: f.psec.macs.filter((m) => m.type !== 'dynamic'), count: 0, last: undefined });
    for (const o of [f.ospf, f.ospf6]) if (o) o.dr = o.bdr = o.since = undefined;
  }
  st.devices[d.name] = fresh;
  Object.assign(sess, { mode: 'user', ifs: [], vlans: [], line: undefined, acl: undefined, pool: undefined, confirm: undefined });
  return [
    '',
    'Reload requested by console. Reload Reason: Reload Command.',
    '',
    'System Bootstrap, Version 16.9(1r)',
    'Loading the image from flash...',
    d.startup ? 'Configuration loaded from startup-config.' : 'No startup-config: the device starts with its factory defaults.',
    '',
    'Press RETURN to get started!',
    '',
  ].join('\n');
}

export function execLine(st: SimState, sess: Session, line: string, now = Date.now()): Result {
  const d = st.devices[sess.dev];
  if (Object.values(st.devices).some((x) => x.host?.auto6 || x.ifaces.some((f) => f.v6?.auto))) refreshSlaac(st, now);
  if (d.kind === 'host') {
    const before = snapshot(st);
    errRecover(st, now);
    const out = hostLine(st, d, line, now);
    return { out, logs: logChanges(st, before, now) };
  }
  const before = snapshot(st);
  errRecover(st, now);
  if (sess.copy) {
    const out: string[] = [];
    copyNext(st, d, sess, line, now, out);
    const logs = logChanges(st, before, now);
    const mine = logs[d.name] ?? [];
    delete logs[d.name];
    return { out: [...out, ...mine].map((x) => x + '\n').join(''), logs };
  }
  if (sess.confirm) {
    const what = sess.confirm;
    sess.confirm = undefined;
    const yes = /^\s*y(es)?\s*$/i.test(line) || (/^\s*$/.test(line) && (what === 'erase' || what === 'reload' || what === 'counters'));
    if (yes && (what === 'clear-ospf' || what === 'clear-ospf6')) clearOspf(st, d, now, what === 'clear-ospf6' ? 6 : 4);
    if (yes && what === 'erase') {
      d.startup = d.saved = undefined;
      return { out: '[OK]\nErase of nvram: complete\n', logs: {} };
    }
    if (yes && what === 'reload') return { out: reloadDevice(st, d, sess, now), logs: {} };
    if (what !== 'clear-ospf' && what !== 'clear-ospf6') return { out: yes ? '' : '%Aborted\n', logs: {} };
    const logs = logChanges(st, before, now);
    const mine = logs[d.name] ?? [];
    delete logs[d.name];
    return { out: mine.length ? '\n' + mine.join('\n') + '\n' : '', logs };
  }
  if (line.trim()) {
    (sess.hist ??= []).push(line.trim());
    if (sess.hist.length > 20) sess.hist.shift();
  }
  const pr = promptOf(d, sess.mode);
  const out: string[] = [];
  let cmdText = line;
  let filter: ((lines: string[]) => string[]) | undefined;
  const bar = line.indexOf('|');
  if (bar >= 0 && !/^\s*(banner|description|do\s+.*description)\b/i.test(line)) {
    cmdText = line.slice(0, bar);
    const m = /^\s*(\S+)\s+(.+?)\s*$/.exec(line.slice(bar + 1));
    const kw = m && PIPE.filter((w) => w.startsWith(m[1].toLowerCase()));
    if (!m || !kw || kw.length !== 1) {
      return { out: `${' '.repeat(pr.length + bar + 2)}^\n% Invalid input detected at '^' marker.\n\n`, logs: {} };
    }
    let re: RegExp;
    try {
      re = new RegExp(m[2]);
    } catch {
      re = new RegExp(m[2].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    }
    filter = (ls) => {
      if (kw[0] === 'include') return ls.filter((l) => re.test(l));
      if (kw[0] === 'exclude') return ls.filter((l) => !re.test(l));
      if (kw[0] === 'begin') {
        const i = ls.findIndex((l) => re.test(l));
        return i < 0 ? [] : ls.slice(i);
      }
      // section: a matching top-level line plus its indented children
      const keep: string[] = [];
      let on = false;
      for (const l of ls) {
        if (!/^\s/.test(l)) on = re.test(l);
        else if (re.test(l) && !on) keep.push(l);
        if (on) keep.push(l);
      }
      return keep;
    };
  }
  const ok = runCommand(st, d, sess, cmdText, pr, out, now);
  let lines = out;
  if (filter && ok) lines = filter(lines);
  const logs = logChanges(st, before, now);
  const mine = logs[d.name] ?? [];
  delete logs[d.name];
  const text = lines.length ? lines.join('\n') + '\n' : '';
  return { out: text + (mine.length ? mine.join('\n') + '\n' : ''), logs };
}

function runCommand(st: SimState, d: Device, sess: Session, line: string, pr: string, out: string[], now: number): boolean {
  const toks = tokenize(line);
  const { r } = parse(d, sess.mode, toks, line);
  if (r.kind === 'empty') return true;
  if (r.kind === 'ambiguous') return void out.push(`% Ambiguous command:  "${line.trim()}"`), false;
  if (r.kind === 'inc') return void out.push('% Incomplete command.', ''), false;
  if (r.kind === 'fail') {
    if ((sess.mode === 'user' || sess.mode === 'priv') && toks.length === 1 && r.ti === 0) {
      // A lone unknown word is taken as a host name to telnet to.
      out.push(d.domainLookup ? `Translating "${toks[0].s}"...domain server (255.255.255.255)` : `Translating "${toks[0].s}"`);
      out.push('% Unknown command or computer name, or unable to find computer address');
      return false;
    }
    const at = r.ti < toks.length ? toks[r.ti].at : line.length;
    out.push(`${' '.repeat(pr.length + at)}^`, "% Invalid input detected at '^' marker.", '');
    return false;
  }
  const o = r.o;
  const vals = o.pat.no ? o.vals.slice(1) : o.vals;
  const tix = o.pat.no ? o.toks.slice(1) : o.toks;
  const global = !o.pat.cmd.modes.includes(sess.mode);
  const saved = { ...sess };
  if (global) {
    sess.mode = 'config';
  }
  const ctx: Ctx = { st, d, sess, no: o.pat.no, v: vals, at: (i) => tix[i] ?? 0, raw: line, now, out };
  try {
    o.pat.cmd.h(ctx);
    if (o.pat.cmd.modes.some((m) => m === 'if' || m === 'ifrange')) {
      for (const n of sess.ifs) {
        const f = findIface(d, n);
        if (f?.kind === 'po') syncMembers(d, f);
      }
    }
    if (o.pat.cmd.p[0].startsWith('interface')) sortIfaces(d);
  } catch (e) {
    if (!(e instanceof Invalid)) throw e;
    Object.assign(sess, saved);
    const at = e.tok < toks.length ? toks[e.tok].at : line.length;
    out.push(`${' '.repeat(pr.length + at)}^`, "% Invalid input detected at '^' marker.", '');
    return false;
  }
  return true;
}

// ---------- '?' help and Tab ----------

export function help(st: SimState, sess: Session, line: string): string {
  const d = st.devices[sess.dev];
  if (d.host?.wlc) return wlcLine(st, d, 'help', Date.now());
  if (d.host?.api) return apiConsole(d, 'help');
  if (d.kind === 'host') return hostHelp();
  const bar = line.lastIndexOf('|');
  if (bar >= 0) {
    const after = line.slice(bar + 1);
    if (/^\s*\S*$/.test(after)) {
      const pre = after.trim().toLowerCase();
      const words = PIPE.filter((w) => w.startsWith(pre));
      return words.map((w) => `  ${pad(w, 10)}${HELP[w] ?? ''}`).join('\n') + '\n';
    }
    return '  LINE  Regular Expression\n';
  }
  const trailingSpace = line === '' || /\s$/.test(line);
  const toks = tokenize(line);
  const partial = trailingSpace ? '' : toks.pop()!.s.toLowerCase();
  const all = candidates(d, sess.mode).flatMap((p) => runPat(p, toks, line));
  const waiting = all.filter((o) => o.ti === toks.length);
  const kws = new Map<string, string>();
  const params = new Map<string, string>();
  let cr = false;
  for (const o of waiting) {
    if (o.kind === 'full') cr = true;
    let sp = o.next;
    let idx = o.vals.length;
    if (o.kind !== 'inc') continue;
    // optional specs: show the optional one and the ones after it
    while (sp) {
      if (sp.t === 'kw') for (const w of sp.w) w.startsWith(partial) && kws.set(w, HELP[w] ?? '');
      else if (!partial) params.set(P[sp.p].help.split('  ')[0], P[sp.p].help.split('  ')[1] ?? '');
      if (!sp.opt) break;
      idx++;
      sp = o.pat.specs[idx];
      if (!sp) cr = true;
    }
  }
  if (!trailingSpace) {
    if (!kws.size) return '% Unrecognized command\n';
    return [...kws.keys()].sort().join('  ') + '\n\n';
  }
  const lines: string[] = [];
  const width = Math.max(10, ...[...kws.keys(), ...params.keys()].map((k) => k.length + 2));
  for (const [k, h] of [...kws].sort()) lines.push(`  ${pad(k, width)}${h}`);
  for (const [k, h] of params) lines.push(`  ${pad(k, width)}${h}`);
  if (cr && toks.length) lines.push('  <cr>');
  if (!lines.length) return '% Unrecognized command\n';
  return lines.join('\n') + '\n\n';
}

/** Tab completion of the last word; returns the new line (unchanged when not unique). */
export function complete(st: SimState, sess: Session, line: string): string {
  const d = st.devices[sess.dev];
  if (d.kind === 'host' || /\s$/.test(line) || !line.trim()) return line;
  const toks = tokenize(line);
  const last = toks.pop()!;
  const all = candidates(d, sess.mode).flatMap((p) => runPat(p, toks, line));
  const words = new Set<string>();
  for (const o of all) {
    if (o.kind !== 'inc' || o.ti !== toks.length) continue;
    let idx = o.vals.length;
    let sp: Spec | undefined = o.next;
    while (sp) {
      if (sp.t === 'kw') for (const w of sp.w) if (w.startsWith(last.s.toLowerCase())) words.add(w);
      if (!sp.opt) break;
      sp = o.pat.specs[++idx];
    }
  }
  if (words.size !== 1) return line;
  const w = [...words][0];
  return line.slice(0, last.at) + (w === 'dot1q' ? 'dot1Q' : w) + ' ';
}

// ---------- handlers ----------

function leaveConfig(c: Ctx) {
  c.sess.mode = 'priv';
  c.sess.ifs = [];
  c.sess.vlans = [];
  const l = `*${timestamp(c.now)}: %SYS-5-CONFIG_I: Configured from console by console`;
  c.d.log.push(l);
  c.out.push(l);
  forwardSyslog(c.st, c.d, [l], c.now);
}

function doExec(c: Ctx) {
  const mode = c.sess.mode;
  const fake: Session = { ...c.sess, mode: 'priv' };
  const toks = tokenize(c.v[1]!);
  const { r } = parse(c.d, 'priv', toks, c.v[1]!);
  if (r.kind === 'full' && ['configure', 'enable', 'disable', 'exit', 'logout'].includes(r.o.vals[0] ?? '')) throw new Invalid(c.at(1));
  runCommand(c.st, c.d, fake, c.v[1]!, promptOf(c.d, mode) + 'do ', c.out, c.now);
}

function createIface(c: Ctx, name: string): Iface {
  const d = c.d;
  const m = /^(.*?)(\d+)$/.exec(name)!;
  if (name.startsWith('Vlan')) {
    if (!isSwitch(d)) throw new Invalid(c.at(1));
    const v = Number(name.slice(4));
    if (v < 1 || v > 4094) throw new Invalid(c.at(1));
    const f = newIface(name, 'svi', baseMac(d), false);
    f.adminUp = true;
    d.ifaces.push(f);
    return f;
  }
  if (name.startsWith('Port-channel')) {
    if (!isSwitch(d)) throw new Invalid(c.at(1));
    const n = Number(name.slice('Port-channel'.length));
    if (n < 1 || n > 48) throw new Invalid(c.at(1));
    const f = newIface(name, 'po', baseMac(d), true);
    d.ifaces.push(f);
    return f;
  }
  if (name.startsWith('Tunnel')) {
    if (d.kind !== 'router' && d.kind !== 'l3switch') throw new Invalid(c.at(1));
    const f = newIface(name, 'tunnel', '0000.0000.0000', false);
    f.adminUp = true;
    d.ifaces.push(f);
    return f;
  }
  if (name.startsWith('Loopback')) {
    const f = newIface(name, 'loop', '0000.0000.0000', false);
    f.adminUp = true;
    d.ifaces.push(f);
    return f;
  }
  if (name.includes('.')) {
    const parent = findIface(d, name.split('.')[0]);
    if (!parent || parent.kind !== 'phys' || (parent.switchport && d.kind !== 'router') || d.kind === 'switch') throw new Invalid(c.at(1));
    const f = newIface(name, 'subif', parent.mac, false);
    f.adminUp = true;
    d.ifaces.push(f);
    return f;
  }
  void m;
  throw new Invalid(c.at(1));
}

/** "fa0/1 - 5, gi0/1 - 2" -> full names (all must exist). */
function expandRange(d: Device, spec: string): string[] | undefined {
  const names: string[] = [];
  for (const part of spec.split(',')) {
    const m = /^\s*([a-z-]+)\s*(\d+\/(?:\d+\/)?)(\d+)\s*(?:-\s*(\d+))?\s*$/i.exec(part);
    const mv = /^\s*(vlan)\s*(\d+)\s*(?:-\s*(\d+))?\s*$/i.exec(part);
    if (m) {
      const a = Number(m[3]);
      const b = m[4] ? Number(m[4]) : a;
      if (b < a) return undefined;
      for (let i = a; i <= b; i++) {
        const n = parseIfName(`${m[1]}${m[2]}${i}`);
        const f = n && findIface(d, n);
        if (!f || f.kind !== 'phys') return undefined;
        names.push(f.name);
      }
    } else if (mv && isSwitch(d)) {
      const a = Number(mv[2]);
      const b = mv[3] ? Number(mv[3]) : a;
      for (let i = a; i <= b; i++) {
        let f = findIface(d, `Vlan${i}`);
        if (!f) {
          f = newIface(`Vlan${i}`, 'svi', baseMac(d), false);
          f.adminUp = true;
          d.ifaces.push(f);
        }
        names.push(f.name);
      }
    } else return undefined;
  }
  return names.length ? names : undefined;
}

function ipAddress(c: Ctx, f: Iface) {
  if (c.no) {
    f.ip = f.mask = undefined;
    return;
  }
  const [ip, mask] = [c.v[2]!, c.v[3]!];
  if (isL2(f)) {
    if (c.d.kind === 'switch') throw new Invalid(c.at(0));
    return void c.out.push('% IP addresses may not be configured on L2 links.');
  }
  if (f.kind === 'subif' && !f.dot1q) {
    return void c.out.push(
      '% Configuring IP routing on a LAN subinterface is only allowed if that',
      'subinterface is already configured as part of an IEEE 802.10, IEEE 802.1Q,',
      'or ISL vLAN.',
    );
  }
  if (!isMask(mask)) return void c.out.push(`Bad mask 0x${ipToInt(mask).toString(16).toUpperCase()} for address ${ip}`);
  const len = maskToLen(mask);
  if (len < 31 && (network(ip, mask) === ip || broadcastOf(ip, mask) === ip)) return void c.out.push(`Bad mask /${len} for address ${ip}`);
  for (const x of c.d.ifaces) {
    if (x === f || !x.ip || !x.mask) continue;
    if (isL2(x)) continue;
    const shorter = maskToLen(x.mask) < len ? x.mask : mask;
    if (sameNet(ip, x.ip, shorter)) {
      if (c.d.kind === 'switch' && f.kind === 'svi' && x.kind === 'svi') continue; // 2960: only one SVI is really up; keep it simple
      return void c.out.push(`% ${network(ip, mask)} overlaps with ${x.name}`);
    }
  }
  f.ip = ip;
  f.mask = mask;
}

function ipRoute(c: Ctx) {
  const [net, mask] = [c.v[2]!, c.v[3]!];
  const rest = c.v.slice(4).filter((x) => x !== undefined) as string[];
  let nh: string | undefined;
  let iface: string | undefined;
  let ad = 1;
  for (const x of rest) {
    if (isIp(x)) nh = x;
    else if (/^\d+$/.test(x)) ad = Number(x);
    else iface = x;
  }
  if (!isMask(mask) || network(net, mask) !== net) return void c.out.push('%Inconsistent address and mask');
  const len = maskToLen(mask);
  if (c.no) {
    c.d.routes = c.d.routes.filter((r) => !(r.net === net && maskToLen(r.mask) === len && (!nh || r.nh === nh) && (!iface || r.iface === iface)));
    return;
  }
  if (iface && !findIface(c.d, iface)) throw new Invalid(c.at(4));
  if (nh && l3Ifaces(c.st, c.d, false).some((x) => x.ip === nh)) return void c.out.push("%Invalid next hop address (it's this router)");
  c.d.routes = c.d.routes.filter((r) => !(r.net === net && maskToLen(r.mask) === len && r.nh === nh && r.iface === iface));
  c.d.routes.push({ net, mask, nh, iface, ad });
}

/** IOS name lookup: static `ip host` entries first, then the name servers if domain lookup is on. */
function routerResolve(c: Ctx, name: string): string | undefined {
  const st = c.d.extra.find((l) => l.toLowerCase().startsWith(`ip host ${name.toLowerCase()} `));
  if (st) return st.split(' ')[3];
  const ns = c.d.extra.filter((x) => x.startsWith('ip name-server ')).flatMap((x) => x.slice(15).split(/\s+/));
  if (!c.d.domainLookup) {
    c.out.push(`Translating "${name}"`, '% Unrecognized host or address, or protocol not running.');
    return undefined;
  }
  for (const server of ns.length ? ns : ['255.255.255.255']) {
    c.out.push(`Translating "${name}"...domain server (${server})`);
    if (!isIp(server) || server === '255.255.255.255') continue;
    const r = dnsQuery(c.st, c.d, server, name, c.now);
    if (typeof r === 'object') {
      c.out[c.out.length - 1] += ' [OK]';
      return r.a;
    }
  }
  c.out.push('% Unrecognized host or address, or protocol not running.');
  return undefined;
}

/** PC name lookup through its DNS server. Returns the address, or the reason it failed. */
function pcResolve(st: SimState, d: Device, name: string, now: number): { ip: string } | { err: 'nodns' | 'nx' | 'timeout' | 'unreachable' | 'refused'; server?: string } {
  const server = d.host?.dns;
  if (!server || !isIp(server)) return { err: 'nodns' };
  const r = dnsQuery(st, d, server, name, now);
  return typeof r === 'object' ? { ip: r.a } : { err: r, server };
}

function extraLine(c: Ctx, key: string, value: string | undefined) {
  c.d.extra = c.d.extra.filter((l) => !(l === key || l.startsWith(key + ' ')));
  if (!c.no && value !== undefined) c.d.extra.push(value ? `${key} ${value}` : key);
}

function lineSet(c: Ctx, key: string, value: string | undefined) {
  const which = c.sess.line ?? 'con';
  const list = c.d.lines[which].filter((l) => !(l === key || l.startsWith(key + ' ')));
  if (value !== undefined) list.push(value);
  c.d.lines[which] = list;
}

// ---------- show commands ----------

function showRun(c: Ctx) {
  const ifn = c.v[3];
  if (ifn) {
    const f = findIface(c.d, ifn);
    if (!f) throw new Invalid(c.at(3));
    const body = ifaceConfig(c.d, f);
    const text = ['interface ' + f.name, ...body, 'end'];
    c.out.push('Building configuration...', '', `Current configuration : ${text.join('\n').length + 1} bytes`, '!', ...text, '');
    return;
  }
  c.out.push(...runningConfig(c.st, c.d, true).split('\n'));
}

function ifaceConfig(d: Device, f: Iface): string[] {
  const l: string[] = [];
  if (f.description) l.push(` description ${f.description}`);
  if (f.kind === 'subif' && f.dot1q) l.push(` encapsulation dot1Q ${f.dot1q.vlan}${f.dot1q.native ? ' native' : ''}`);
  if (f.kind === 'tunnel') {
    if (f.tunSrc) l.push(` tunnel source ${f.tunSrc}`);
    if (f.tunDst) l.push(` tunnel destination ${f.tunDst}`);
  }
  if (isL2(f) && isSwitch(d)) {
    if (d.kind === 'l3switch' && f.trunkEncap) l.push(` switchport trunk encapsulation ${f.trunkEncap}`);
    if (f.nativeVlan !== 1) l.push(` switchport trunk native vlan ${f.nativeVlan}`);
    if (f.allowed !== '1-4094') l.push(` switchport trunk allowed vlan ${f.allowed}`);
    if (f.accessVlan !== 1) l.push(` switchport access vlan ${f.accessVlan}`);
    if (f.voiceVlan) l.push(` switchport voice vlan ${f.voiceVlan}`);
    if (f.mode !== 'dynamic auto') l.push(` switchport mode ${f.mode}`);
    if (f.nonegotiate) l.push(' switchport nonegotiate');
  }
  if ((f.kind === 'phys' || f.kind === 'po') && !f.switchport && d.kind === 'l3switch') l.push(' no switchport');
  const l3able = !isL2(f);
  if (f.bandwidth) l.push(` bandwidth ${f.bandwidth}`);
  if (l3able) l.push(f.ip ? ` ip address ${f.ip} ${f.mask}` : ' no ip address');
  l.push(...ospfIfLines(f));
  l.push(...ospf6IfLines(f));
  if (f.v6) {
    if (f.v6.ll) l.push(` ipv6 address ${f.v6.ll} link-local`);
    if (f.v6.auto) l.push(` ipv6 address autoconfig${f.v6.autoDefault ? ' default' : ''}`);
    for (const a of f.v6.addrs) l.push(` ipv6 address ${a.a}/${a.len}${a.eui ? ' eui-64' : ''}`);
    if (f.v6.enable) l.push(' ipv6 enable');
  }
  if (f.channel) l.push(` channel-group ${f.channel.group} mode ${f.channel.mode}`);
  const s = f.stp;
  if (s?.portfast) l.push(s.portfast === 'edge' ? ' spanning-tree portfast' : ` spanning-tree portfast ${s.portfast}`);
  if (s?.bpduguard !== undefined) l.push(` spanning-tree bpduguard ${s.bpduguard ? 'enable' : 'disable'}`);
  if (s?.rootGuard) l.push(' spanning-tree guard root');
  if (s?.cost) l.push(` spanning-tree cost ${s.cost}`);
  if (s?.prio !== undefined) l.push(` spanning-tree port-priority ${s.prio}`);
  for (const [v, n] of Object.entries(s?.vlanCost ?? {})) l.push(` spanning-tree vlan ${v} cost ${n}`);
  for (const [v, n] of Object.entries(s?.vlanPrio ?? {})) l.push(` spanning-tree vlan ${v} port-priority ${n}`);
  l.push(...stage3If(d, f), ...stage4If(f), ...v2If(f));
  if (f.cdp === false) l.push(' no cdp enable');
  if (f.lldpTx === false) l.push(' no lldp transmit');
  if (f.lldpRx === false) l.push(' no lldp receive');
  for (const x of f.extra ?? []) l.push(` ${x}`);
  if (!f.adminUp) l.push(' shutdown');
  if (f.kind === 'phys' && d.kind === 'router') {
    l.push(f.duplex ? ` duplex ${f.duplex}` : ' duplex auto', f.speed ? ` speed ${f.speed}` : ' speed auto');
  } else {
    if (f.duplex) l.push(` duplex ${f.duplex}`);
    if (f.speed) l.push(` speed ${f.speed}`);
  }
  return l;
}

export function runningConfig(st: SimState, d: Device, header: boolean): string {
  void st;
  const l: string[] = [];
  const ts = (k: string) => d.extra.find((x) => x.startsWith(`service timestamps ${k} `)) ?? `service timestamps ${k} datetime msec`;
  l.push('!', 'version 15.2', 'no service pad', ts('debug'), ts('log'));
  l.push(d.extra.includes('service password-encryption') ? 'service password-encryption' : 'no service password-encryption', '!', `hostname ${d.hostname}`, '!', 'boot-start-marker', 'boot-end-marker', '!');
  if (d.enableSecret) l.push(`enable secret 5 $1$${fakeHash(d.enableSecret)}`);
  for (const x of d.extra.filter((x) => x.startsWith('enable password'))) l.push(shownSecret(d, x));
  if (d.enableSecret || d.extra.some((x) => x.startsWith('enable password'))) l.push('!');
  for (const x of d.extra.filter((x) => x.startsWith('username '))) l.push(shownSecret(d, x));
  if (d.extra.includes('aaa new-model')) l.push('aaa new-model', '!', ...v2Groups(d), ...d.extra.filter((x) => x.startsWith('aaa authentication')), ...v2Global(d), '!');
  else l.push('no aaa new-model');
  if (isSwitch(d)) l.push('system mtu routing 1500');
  l.push('!');
  if (!d.domainLookup) l.push('no ip domain-lookup');
  for (const x of d.extra.filter((x) => x.startsWith('ip domain-name'))) l.push(x);
  for (const k of ['ip name-server', 'login block-for', 'security passwords', 'boot system', 'config-register']) for (const x of d.extra.filter((x) => x.startsWith(k))) l.push(x);
  if (d.kind === 'l3switch' && d.ipRouting) l.push('ip routing');
  l.push('!');
  if (d.v6Routing) l.push('ipv6 unicast-routing', '!');
  if (isSwitch(d)) {
    l.push(`spanning-tree mode ${d.stp?.mode ?? 'pvst'}`);
    if (d.stp?.portfastDefault) l.push('spanning-tree portfast default');
    if (d.stp?.bpduguardDefault) l.push('spanning-tree portfast bpduguard default');
    l.push('spanning-tree extend system-id');
    if (d.stp?.off?.length) l.push(`no spanning-tree vlan ${formatVlanList(d.stp.off)}`);
    const byPrio = new Map<number, number[]>();
    for (const [v, p] of Object.entries(d.stp?.prio ?? {})) byPrio.set(p, [...(byPrio.get(p) ?? []), Number(v)]);
    for (const [p, vs] of [...byPrio].sort((a, b) => Math.min(...a[1]) - Math.min(...b[1]))) l.push(`spanning-tree vlan ${formatVlanList(vs)} priority ${p}`);
    if (d.lb) l.push(`port-channel load-balance ${d.lb}`);
    l.push('!', 'vlan internal allocation policy ascending', '!');
  }
  l.push(...stage3Global(d));
  for (const f of d.ifaces) {
    l.push(`interface ${f.name}`, ...ifaceConfig(d, f), '!');
  }
  l.push(...ospfRunning(d));
  l.push(...ospf6Running(d));
  if (d.defaultGateway) l.push(`ip default-gateway ${d.defaultGateway}`);
  if (d.cdp === false) l.push('no cdp run');
  if (d.lldp) l.push('lldp run');
  l.push('ip forward-protocol nd', ...['ip http server', 'ip http secure-server'].map((k) => (d.extra.includes(`no ${k}`) ? `no ${k}` : k)), '!');
  for (const r of d.routes) l.push(`ip route ${r.net} ${r.mask}${r.iface ? ' ' + r.iface : ''}${r.nh ? ' ' + r.nh : ''}${r.ad !== 1 ? ' ' + r.ad : ''}`);
  if (d.routes.length) l.push('!');
  for (const r of d.routes6 ?? []) l.push(`ipv6 route ${r.net}/${r.len}${r.iface ? ' ' + r.iface : ''}${r.nh ? ' ' + r.nh : ''}${r.ad !== 1 ? ' ' + r.ad : ''}`);
  if (d.routes6?.length) l.push('!');
  l.push(...stage4Global(d), ...stage3Acls(d), ...stage4Tail(d), ...v2Tail(d));
  for (const banner of d.extra.filter((x) => x.startsWith('banner '))) l.push(banner);
  if (d.extra.some((x) => x.startsWith('banner '))) l.push('!');
  const ln = (x: string) => ' ' + shownSecret(d, x);
  l.push('line con 0', ...d.lines.con.map(ln), 'line vty 0 4', ...(d.lines.vty.length ? d.lines.vty : ['login']).map(ln));
  if (isSwitch(d)) l.push('line vty 5 15', ...(d.lines.vty.length ? d.lines.vty : ['login']).map(ln));
  l.push('!', ...stage4Ntp(d), 'end');
  const body = l.join('\n');
  return header ? `Building configuration...\n\nCurrent configuration : ${body.length + 1} bytes\n${body}\n` : body;
}

/** Cisco type 7 (reversible) encoding, as service password-encryption shows it. */
const XLAT7 = 'dsfd;kfoA,.iyewrkldJKDHSUBsgvca69834ncxv9873254k;fg87';
export function type7(p: string) {
  const seed = p.length % 16;
  let out = String(seed).padStart(2, '0');
  for (let i = 0; i < p.length; i++) out += (p.charCodeAt(i) ^ XLAT7.charCodeAt((seed + i) % XLAT7.length)).toString(16).toUpperCase().padStart(2, '0');
  return out;
}

/** How a stored password line is shown: secrets as type 5 hashes, plain passwords as type 7 once service password-encryption is on. */
function shownSecret(d: Device, line: string) {
  const enc = d.extra.includes('service password-encryption');
  const m = /^(.*?\b(secret|password)) (\S+)$/.exec(line);
  if (!m || /^\d$/.test(m[3])) return line;
  if (m[2] === 'secret') return `${m[1]} 5 $1$${fakeHash(m[3])}`;
  return enc ? `${m[1]} 7 ${type7(m[3])}` : line;
}

function fakeHash(s: string) {
  let h = 5381;
  for (const ch of s) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0;
  const abc = './0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  let out = '';
  for (let i = 0; i < 26; i++) {
    h = Math.imul(h ^ (h >>> 13), 0x5bd1e995) >>> 0;
    out += abc[h % 64];
    if (i === 3) out += '$';
  }
  return out;
}

function showVersion(c: Ctx) {
  const d = c.d;
  const sw = isSwitch(d);
  c.out.push(
    sw
      ? `Cisco IOS Software, C${d.kind === 'switch' ? '2960' : '3560'} Software (${d.kind === 'switch' ? 'C2960-LANBASEK9-M' : 'C3560-IPSERVICESK9-M'}), Version 15.2(7)E, RELEASE SOFTWARE (fc1)`
      : 'Cisco IOS XE Software, Version 16.09.05',
    'Technical Support: http://www.cisco.com/techsupport',
    '(Labpane simulator: an IOS-style teaching model, not Cisco software)',
    '',
    `${d.hostname} uptime is 2 hours, 14 minutes`,
    'System returned to ROM by power-on',
    '',
    `cisco ${d.model} processor with 524288K bytes of memory.`,
    `${d.ifaces.filter((f) => f.kind === 'phys' && f.name.startsWith('Fast')).length || 0} FastEthernet interfaces`,
    `${d.ifaces.filter((f) => f.kind === 'phys' && f.name.startsWith('Gigabit')).length} Gigabit Ethernet interfaces`,
    '',
    `Base ethernet MAC Address       : ${baseMac(d).replace(/\./g, '').replace(/(..)(?=.)/g, '$1:').toUpperCase()}`,
    `Model number                    : ${d.model}`,
    '',
    `Configuration register is 0x${sw ? 'F' : '2102'}`,
  );
}

function vlanPorts(c: Ctx, v: number): string[] {
  return c.d.ifaces
    .filter((f) => l2Ports(c.st, c.d).includes(f) || (f.kind === 'phys' && f.switchport && !f.channel))
    .filter((f) => f.accessVlan === v && !(linkUp(c.st, c.d, f) && opMode(c.st, c.d, f) === 'trunk'))
    .map((f) => shortIf(f.name));
}

function showVlan(c: Ctx) {
  const only = c.v[3] ? Number(c.v[3]) : undefined;
  if (only !== undefined && !c.d.vlans[String(only)]) {
    return void c.out.push(`VLAN id ${only} not found in current VLAN database`);
  }
  c.out.push('', 'VLAN Name                             Status    Ports', '---- -------------------------------- --------- -------------------------------');
  const ids = Object.keys(c.d.vlans).map(Number).sort((a, b) => a - b).filter((v) => only === undefined || v === only);
  for (const v of ids) {
    const ports = v < 1002 ? vlanPorts(c, v) : [];
    const rows: string[] = [];
    for (let i = 0; i < Math.max(1, ports.length); i += 4) rows.push(ports.slice(i, i + 4).join(', '));
    c.out.push(`${pad(v, 5)}${pad(c.d.vlans[String(v)].slice(0, 32), 33)}${pad(v >= 1002 ? 'act/unsup' : 'active', 10)}${rows[0]}`.trimEnd());
    for (const r of rows.slice(1)) c.out.push(`${' '.repeat(48)}${r}`);
  }
  // Access ports whose VLAN does not exist (shown so the learner can spot them)
  if (only === undefined) {
    const orphan = c.d.ifaces.filter((f) => f.kind === 'phys' && f.switchport && !vlanExists(c.d, f.accessVlan) && opMode(c.st, c.d, f) === 'access');
    void orphan;
  }
  c.out.push('');
}

function trunking(c: Ctx, f: Iface) {
  return l2Ports(c.st, c.d).includes(f) && linkUp(c.st, c.d, f) && opMode(c.st, c.d, f) === 'trunk';
}

function showTrunk(c: Ctx) {
  const ports = c.d.ifaces.filter((f) => trunking(c, f) && (!c.v[2] || c.v[2] === 'trunk' || f.name === c.v[2]));
  if (!ports.length) return;
  const encap = (f: Iface) => (c.d.kind === 'l3switch' && f.trunkEncap !== 'dot1q' ? 'n-802.1q' : '802.1q');
  const mode = (f: Iface) => (f.mode === 'trunk' ? 'on' : f.mode.replace('dynamic ', ''));
  c.out.push('', 'Port        Mode             Encapsulation  Status        Native vlan');
  for (const f of ports) c.out.push(`${pad(shortIf(f.name), 12)}${pad(mode(f), 17)}${pad(encap(f), 15)}${pad('trunking', 14)}${f.nativeVlan}`);
  const active = (f: Iface) => formatVlanList([...allowedSet(f.allowed)].filter((v) => vlanExists(c.d, v)));
  c.out.push('', 'Port        Vlans allowed on trunk');
  for (const f of ports) c.out.push(`${pad(shortIf(f.name), 12)}${f.allowed}`);
  c.out.push('', 'Port        Vlans allowed and active in management domain');
  for (const f of ports) c.out.push(`${pad(shortIf(f.name), 12)}${active(f)}`);
  c.out.push('', 'Port        Vlans in spanning tree forwarding state and not pruned');
  const stp = new Map<number, Map<string, StpBridge>>();
  const inst = (v: number) => stp.get(v) ?? stp.set(v, stpVlan(c.st, v)).get(v)!;
  const fwd = (f: Iface) => formatVlanList([...allowedSet(f.allowed)].filter((v) => vlanExists(c.d, v) && stpForwarding(inst(v), c.d, f)));
  for (const f of ports) c.out.push(`${pad(shortIf(f.name), 12)}${fwd(f)}`);
  c.out.push('');
}

function portStatus(c: Ctx, f: Iface) {
  return !f.adminUp ? 'disabled' : f.errDisabled ? 'err-disabled' : spanDst(c.d, f) && physUp(c.st, c.d, f) ? 'monitoring' : (f.kind === 'po' ? linkUp(c.st, c.d, f) : physUp(c.st, c.d, f)) ? 'connected' : 'notconnect';
}

function showStatus(c: Ctx) {
  c.out.push('', 'Port      Name               Status       Vlan       Duplex  Speed Type');
  const errOnly = c.v[3] === 'err-disabled';
  for (const f of c.d.ifaces.filter((x) => (x.kind === 'phys' || x.kind === 'po') && (!errOnly || x.errDisabled))) {
    const up = f.kind === 'po' ? linkUp(c.st, c.d, f) : physUp(c.st, c.d, f);
    const lg = (f.kind === 'phys' && logicalOf(c.st, c.d, f)) || f;
    const vlan = !f.switchport ? 'routed' : up && linkUp(c.st, c.d, lg) && opMode(c.st, c.d, lg) === 'trunk' ? 'trunk' : String(f.accessVlan);
    const gig = f.name.startsWith('Gigabit');
    const pe = f.kind === 'phys' ? peerOf(c.st, c.d, f) : undefined;
    const ng = up && pe ? negotiate(f, pe[1]) : undefined;
    const duplex = ng ? (ng.autoDuplex ? 'a-' : '') + ng.duplex : up ? (f.duplex ?? 'a-full') : (f.duplex ?? 'auto');
    const speed = ng ? (ng.autoSpeed ? 'a-' : '') + ng.speed : up ? (f.speed ?? (gig ? 'a-1000' : 'a-100')) : (f.speed ?? 'auto');
    c.out.push(`${pad(shortIf(f.name), 10)}${pad((f.description ?? '').slice(0, 18), 19)}${pad(portStatus(c, f), 13)}${pad(vlan, 11)}${padL(duplex, 6)} ${padL(speed, 6)} ${f.kind === 'po' ? '' : gig ? '10/100/1000BaseTX' : '10/100BaseTX'}`.trimEnd());
  }
  c.out.push('');
}

function showSwitchport(c: Ctx) {
  const name = c.v[2] !== 'switchport' ? c.v[2] : undefined;
  const list = name ? [findIface(c.d, name)] : c.d.ifaces.filter((f) => f.kind === 'phys' || f.kind === 'po');
  if (name && !list[0]) throw new Invalid(c.at(2));
  for (const f of list as Iface[]) {
    if (!isL2(f)) {
      c.out.push(`Name: ${shortIf(f.name)}`, 'Switchport: Disabled', '');
      continue;
    }
    const up = linkUp(c.st, c.d, f);
    const op = opMode(c.st, c.d, f);
    const admin = f.mode === 'access' ? 'static access' : f.mode;
    const oper = !up && f.mode !== 'access' && f.mode !== 'trunk' ? 'down' : op === 'trunk' ? 'trunk' : 'static access';
    const vname = (v: number) => (vlanExists(c.d, v) ? `${v} (${c.d.vlans[String(v)]})` : `${v} (Inactive)`);
    const encap = c.d.kind === 'l3switch' ? (f.trunkEncap === 'dot1q' ? 'dot1q' : 'negotiate') : 'dot1q';
    c.out.push(
      `Name: ${shortIf(f.name)}`,
      'Switchport: Enabled',
      `Administrative Mode: ${admin}`,
      `Operational Mode: ${oper}`,
      `Administrative Trunking Encapsulation: ${encap}`,
      `Operational Trunking Encapsulation: ${op === 'trunk' && up ? 'dot1q' : 'native'}`,
      `Negotiation of Trunking: ${f.mode === 'access' || f.nonegotiate ? 'Off' : 'On'}`,
      `Access Mode VLAN: ${vname(f.accessVlan)}`,
      `Trunking Native Mode VLAN: ${vname(f.nativeVlan)}`,
      'Administrative Native VLAN tagging: enabled',
      `Voice VLAN: ${f.voiceVlan ? `${f.voiceVlan} (${c.d.vlans[String(f.voiceVlan)] ?? 'Inactive'})` : 'none'}`,
      'Administrative private-vlan host-association: none',
      'Administrative private-vlan mapping: none',
      'Operational private-vlan: none',
      `Trunking VLANs Enabled: ${f.allowed === '1-4094' ? 'ALL' : f.allowed.toUpperCase()}`,
      'Pruning VLANs Enabled: 2-1001',
      'Capture Mode Disabled',
      'Capture VLANs Allowed: ALL',
      '',
      'Protected: false',
      'Unknown unicast blocked: disabled',
      'Unknown multicast blocked: disabled',
      'Appliance trust: none',
      '',
    );
  }
}

function showDescr(c: Ctx) {
  c.out.push('Interface                      Status         Protocol Description');
  for (const f of c.d.ifaces) {
    const st = lineStatus(c.st, c.d, f);
    c.out.push(`${pad(shortIf(f.name), 31)}${pad(st === 'administratively down' ? 'admin down' : st, 15)}${pad(protoUp(c.st, c.d, f) ? 'up' : 'down', 9)}${f.description ?? ''}`.trimEnd());
  }
}

function showInterfaces(c: Ctx) {
  const name = c.v[2];
  const list = name ? [findIface(c.d, name)] : c.d.ifaces;
  if (name && !list[0]) throw new Invalid(c.at(2));
  for (const f of list as Iface[]) {
    const ls = lineStatus(c.st, c.d, f);
    const pu = protoUp(c.st, c.d, f);
    const ps = portStatus(c, f);
    const tag = isL2(f) ? ` (${ps === 'disabled' || ps === 'err-disabled' ? ps : pu ? 'connected' : 'notconnect'})` : '';
    c.out.push(`${f.name} is ${ls}, line protocol is ${pu ? 'up' : 'down'}${tag} `);
    const mac = f.kind === 'svi' ? baseMac(c.d) : f.mac;
    const hw = f.kind === 'svi' ? 'EtherSVI' : f.kind === 'loop' ? 'Loopback' : f.name.startsWith('Fast') ? 'Fast Ethernet' : 'Gigabit Ethernet';
    c.out.push(f.kind === 'loop' ? '  Hardware is Loopback' : f.kind === 'tunnel' ? '  Hardware is Tunnel' : `  Hardware is ${hw}, address is ${mac} (bia ${mac})`);
    if (f.kind === 'tunnel') {
      if (f.ip && f.mask) c.out.push(`  Internet address is ${f.ip}/${maskToLen(f.mask)}`);
      c.out.push('  MTU 17916 bytes, BW 100 Kbit/sec, DLY 50000 usec, ', '     reliability 255/255, txload 1/255, rxload 1/255', '  Encapsulation TUNNEL, loopback not set', '  Keepalive not set');
      const sip = tunnelSrcIp(c.st, c.d, f);
      const sname = f.tunSrc && !isIp(f.tunSrc) ? ` (${f.tunSrc})` : '';
      c.out.push(`  Tunnel linestate evaluation ${protoUp(c.st, c.d, f) ? 'up' : 'down'}`, `  Tunnel source ${sip ?? f.tunSrc ?? 'UNKNOWN'}${sname}, destination ${f.tunDst ?? 'UNKNOWN'}`, '  Tunnel protocol/transport GRE/IP', '    Key disabled, sequencing disabled', '    Checksumming of packets disabled', '  Tunnel TTL 255, Fast tunneling enabled', '  Tunnel transport MTU 1476 bytes');
      continue;
    }
    if (f.description) c.out.push(`  Description: ${f.description}`);
    if (f.ip && f.mask && !isL2(f)) c.out.push(`  Internet address is ${f.ip}/${maskToLen(f.mask)}`);
    const gig = f.name.startsWith('Gigabit');
    const bw = f.kind === 'loop' ? 8000000 : gig ? 1000000 : 100000;
    c.out.push(`  MTU ${f.kind === 'loop' ? 1514 : 1500} bytes, BW ${bw} Kbit/sec, DLY ${f.kind === 'loop' ? 5000 : gig ? 10 : 100} usec, `, '     reliability 255/255, txload 1/255, rxload 1/255');
    if (f.kind === 'subif') c.out.push(`  Encapsulation 802.1Q Virtual LAN, Vlan ID  ${f.dot1q?.vlan ?? 1}.`);
    else c.out.push(`  Encapsulation ${f.kind === 'loop' ? 'LOOPBACK' : 'ARPA'}, loopback not set`);
    if (f.kind === 'phys') {
      const up = linkUp(c.st, c.d, f);
      const pe = peerOf(c.st, c.d, f);
      const ng = up && pe ? negotiate(f, pe[1]) : undefined;
      const cap = (x?: string) => (x ? x[0].toUpperCase() + x.slice(1) : 'Auto');
      c.out.push('  Keepalive set (10 sec)', ng ? `  ${cap(ng.duplex)}-duplex, ${ng.speed}Mb/s, media type is 10/100${gig ? '/1000' : ''}BaseTX` : `  ${cap(f.duplex)}-duplex, ${f.speed ? f.speed + 'Mb/s' : 'Auto-speed'}, media type is 10/100${gig ? '/1000' : ''}BaseTX`);
      // a duplex mismatch shows up in the counters: late collisions on the half-duplex end, CRC errors and runts on the full-duplex end
      const mm = duplexMismatch(c.st, c.d, f);
      const n = (k: number) => (mm ? 37 * k + (f.mac.charCodeAt(f.mac.length - 1) % 7) : 0);
      const crc = mm === 'full' ? n(3) : 0;
      const runts = mm === 'full' ? n(2) : 0;
      const late = mm === 'half' ? n(2) : 0;
      const coll = mm === 'half' ? n(5) : 0;
      c.out.push('  ARP type: ARPA, ARP Timeout 04:00:00', '  Last input 00:00:01, output 00:00:00, output hang never');
      c.out.push(`     ${runts} runts, 0 giants, 0 throttles`, `     ${crc + runts} input errors, ${crc} CRC, 0 frame, 0 overrun, 0 ignored`, '     0 watchdog, 0 multicast, 0 pause input');
      c.out.push(`     ${late} output errors, ${coll} collisions, 0 interface resets`, `     0 babbles, ${late} late collision, 0 deferred`);
    }
  }
}

function showIpIntBrief(c: Ctx) {
  c.out.push('Interface              IP-Address      OK? Method Status                Protocol');
  for (const f of c.d.ifaces) {
    const l3 = !isL2(f);
    const ip = l3 && f.ip ? f.ip : 'unassigned';
    c.out.push(`${pad(f.name, 23)}${pad(ip, 16)}YES ${pad(l3 && f.ip ? 'manual' : 'unset', 7)}${pad(lineStatus(c.st, c.d, f), 22)}${protoUp(c.st, c.d, f) ? 'up' : 'down'}`);
  }
}

const CODES = `Codes: L - local, C - connected, S - static, R - RIP, M - mobile, B - BGP
       D - EIGRP, EX - EIGRP external, O - OSPF, IA - OSPF inter area
       N1 - OSPF NSSA external type 1, N2 - OSPF NSSA external type 2
       E1 - OSPF external type 1, E2 - OSPF external type 2
       i - IS-IS, su - IS-IS summary, L1 - IS-IS level-1, L2 - IS-IS level-2
       ia - IS-IS inter area, * - candidate default, U - per-user static route
       o - ODR, P - periodic downloaded static route, H - NHRP, l - LISP
       a - application route
       + - replicated route, % - next hop override, p - overrides from PfR`;

const classfulLen = (net: string) => {
  const a = Number(net.split('.')[0]);
  return a < 128 ? 8 : a < 192 ? 16 : 24;
};

function routeTail(e: RouteEntry) {
  if (e.code === 'C' || e.code === 'L') return `is directly connected, ${e.iface}`;
  if (e.code === 'O') return `[110/${e.metric}] via ${e.nh}, 00:00:15, ${e.iface}`;
  if (!e.nh) return `is directly connected, ${e.iface}`;
  return `[${e.ad}/${e.metric}] via ${e.nh}${e.iface ? ', ' + e.iface : ''}`;
}

function showIpRoute(c: Ctx) {
  const d = c.d;
  let table = routingTable(c.st, d);
  if (!routes(d)) {
    // A layer 2 switch (or an L3 switch without ip routing) shows only its default gateway.
    c.out.push(d.defaultGateway ? `Default gateway is ${d.defaultGateway}` : 'Default gateway is not set', '', 'Host               Gateway           Last Use    Total Uses  Interface', 'ICMP redirect cache is empty');
    return;
  }
  const filt = c.v[3];
  if (filt === 'static') table = table.filter((e) => e.code === 'S');
  else if (filt === 'connected') table = table.filter((e) => e.code === 'C');
  else if (filt === 'ospf') table = table.filter((e) => e.code === 'O');
  else if (filt && isIp(filt)) {
    const hit = table.filter((e) => e.code !== 'L' || e.net === filt).filter((e) => sameNet(filt, e.net, lenToMask(e.len))).sort((a, b) => b.len - a.len)[0];
    if (!hit) return void c.out.push('% Network not in table');
    if (hit.code === 'O') {
      const all = table.filter((e) => e.code === 'O' && e.net === hit.net && e.len === hit.len);
      const type = hit.ospf === 'E2' ? 'extern 2, forward metric ' + hit.metric : hit.ospf === 'IA' ? 'inter area' : 'intra area';
      c.out.push(`Routing entry for ${hit.net}/${hit.len}${hit.len === 0 ? ', supernet' : ''}`, `  Known via "ospf ${c.d.ospf?.pid ?? 1}", distance 110, metric ${hit.metric}, type ${type}`, '  Routing Descriptor Blocks:');
      all.forEach((e, i) => c.out.push(`  ${i === 0 ? '*' : ' '} ${e.nh}, from ${e.adv ?? ospfFrom(c, e.nh!)}, 00:00:15 ago, via ${e.iface}`, `      Route metric is ${e.metric}, traffic share count is 1`));
      return;
    }
    c.out.push(`Routing entry for ${hit.net}/${hit.len}`, `  Known via "${hit.code === 'S' ? 'static' : 'connected'}", distance ${hit.ad}, metric 0${hit.code === 'C' || hit.code === 'L' ? ' (connected, via interface)' : ''}`, '  Routing Descriptor Blocks:', `  * ${hit.nh ?? 'directly connected'}${hit.nh ? '' : ', via ' + hit.iface}`, '      Route metric is 0, traffic share count is 1');
    return;
  }
  c.out.push(CODES, '');
  const def = table.find((e) => e.len === 0 && (e.code === 'S' || e.code === 'O'));
  c.out.push(def ? `Gateway of last resort is ${def.nh ?? '0.0.0.0'} to network 0.0.0.0` : 'Gateway of last resort is not set', '');
  // Group by classful network, like IOS.
  const groups = new Map<string, RouteEntry[]>();
  for (const e of table) {
    const cl = e.len === 0 ? '0.0.0.0/0' : `${network(e.net, lenToMask(Math.min(classfulLen(e.net), e.len)))}/${classfulLen(e.net)}`;
    groups.set(cl, [...(groups.get(cl) ?? []), e]);
  }
  const keyOf = (k: string) => ipToInt(k.split('/')[0]);
  const sorted = [...groups.entries()].sort((a, b) => keyOf(a[0]) - keyOf(b[0]));
  const codeStr = (e: RouteEntry) => (e.code === 'O' ? (e.ospf === 'IA' ? 'O IA' : e.ospf === 'E2' ? 'O*E2' : 'O') : e.code + (e.candidateDefault ? '*' : ''));
  for (const [cl, es] of sorted) {
    es.sort((a, b) => ipToInt(a.net) - ipToInt(b.net) || a.len - b.len || (a.code === 'C' ? -1 : 1));
    const [clNet, clLen] = cl.split('/');
    const sub = es.filter((e) => !(e.net === clNet && e.len === Number(clLen)));
    if (cl === '0.0.0.0/0' || (sub.length === 0)) {
      es.forEach((e, i) => {
        const head = `${pad(codeStr(e), 6)}${e.net}/${e.len} `;
        const again = i > 0 && es[i - 1].net === e.net && es[i - 1].len === e.len && es[i - 1].code === e.code;
        c.out.push(`${again ? ' '.repeat(head.length) : head}${routeTail(e)}`);
      });
      continue;
    }
    const masks = new Set(es.map((e) => e.len));
    const nets = new Set(es.map((e) => `${e.net}/${e.len}`)).size;
    const variable = masks.size > 1;
    c.out.push(`      ${clNet}/${variable ? clLen : [...masks][0]} is ${variable ? 'variably ' : ''}subnetted, ${nets} subnet${nets > 1 ? 's' : ''}${variable ? `, ${masks.size} masks` : ''}`);
    es.forEach((e, i) => {
      const head = `${pad(codeStr(e), 9)}${e.net}${variable ? '/' + e.len : ''} `;
      const again = i > 0 && es[i - 1].net === e.net && es[i - 1].len === e.len && es[i - 1].code === e.code;
      c.out.push(`${again ? ' '.repeat(head.length) : head}${routeTail(e)}`);
    });
  }
}

function showArp(c: Ctx) {
  c.out.push('Protocol  Address          Age (min)  Hardware Addr   Type   Interface');
  const rows: [string, string, string, string][] = [];
  for (const x of l3Ifaces(c.st, c.d)) rows.push([x.ip, '-', x.mac, x.iface.name]);
  for (const e of c.d.arp) rows.push([e.ip, String(Math.floor((c.now - e.at) / 60000)), e.mac, e.iface]);
  rows.sort((a, b) => ipToInt(a[0]) - ipToInt(b[0]));
  for (const [ip, age, mac, ifn] of rows) c.out.push(`Internet  ${pad(ip, 17)}${padL(age, 9)}   ${pad(mac, 16)}ARPA   ${ifn}`);
}

function showMac(c: Ctx) {
  const vals = c.v.slice(3);
  if (vals[0] === 'count') {
    const n = c.d.mac.filter((e) => c.now - e.at < 300_000).length;
    const s = c.d.ifaces.reduce((k, f) => k + (f.psec?.on ? f.psec.macs.length : 0), 0);
    c.out.push('', 'Mac Entries for Vlan All:', '---------------------------', `Dynamic Address Count  : ${n}`, `Static  Address Count  : ${s}`, `Total Mac Addresses    : ${n + s}`, '');
    return;
  }
  const dyn = vals.includes('dynamic');
  const vi = vals.indexOf('vlan');
  const ii = vals.indexOf('interface');
  const vlan = vi >= 0 ? Number(vals[vi + 1]) : undefined;
  const ifn = ii >= 0 ? vals[ii + 1] : undefined;
  if (ifn && !findIface(c.d, ifn)) throw new Invalid(c.at(3 + ii + 1));
  c.out.push('          Mac Address Table', '-------------------------------------------', '', 'Vlan    Mac Address       Type        Ports', '----    -----------       --------    -----');
  let n = 0;
  if (!dyn && vlan === undefined && !ifn) {
    for (const m of ['0100.0ccc.cccc', '0100.0ccc.cccd', '0180.c200.0000', '0180.c200.0001', '0180.c200.0002']) {
      c.out.push(` All    ${m}    STATIC      CPU`);
      n++;
    }
  }
  // Port-security addresses are shown as STATIC entries on their port.
  const secure = c.d.ifaces.filter((f) => f.psec?.on).flatMap((f) => f.psec!.macs.map((m) => ({ vlan: m.vlan, mac: m.mac, port: f.name, type: 'STATIC' })));
  const es = [
    ...(dyn ? [] : secure),
    ...c.d.mac.filter((e) => c.now - e.at < 300_000).map((e) => ({ vlan: e.vlan, mac: e.mac, port: e.port, type: 'DYNAMIC' })),
  ]
    .filter((e) => (vlan === undefined || e.vlan === vlan) && (!ifn || e.port === ifn))
    .sort((a, b) => a.vlan - b.vlan || a.mac.localeCompare(b.mac));
  for (const e of es) {
    c.out.push(`${padL(e.vlan, 4)}    ${pad(e.mac, 18)}${pad(e.type, 12)}${shortIf(e.port)}`);
    n++;
  }
  c.out.push(`Total Mac Addresses for this criterion: ${n}`);
}

// ---------- traceroute (shared by IOS and hosts) ----------

function traceLines(c: { st: SimState; d: Device; now: number }, dst: string, emit: (hop: number, from: string | undefined, times: (number | undefined)[]) => void) {
  let blank = 0;
  for (let ttl = 1; ttl <= 30; ttl++) {
    let from: string | undefined;
    const times: (number | undefined)[] = [];
    let done = false;
    for (let k = 0; k < 3; k++) {
      const ev = probe(c.st, c.d, dst, { ttl, now: c.now });
      if (ev && (ev.type === 'ttl-exceeded' || ev.type === 'echo-reply' || ev.type === 'unreach')) {
        from = ev.from;
        times.push(ttl > 1 ? 1 : 0);
        if (ev.type !== 'ttl-exceeded') done = true;
      } else times.push(undefined);
    }
    emit(ttl, from, times);
    blank = from ? 0 : blank + 1;
    if (done || blank >= 3) break;
  }
}

// ---------- end hosts (a small Windows-like prompt) ----------

function hostHelp() {
  return [
    'Commands:',
    '  ipconfig                         show the address settings',
    '  ipconfig /all                    also show the MAC address',
    '  ipconfig <ip> <mask> [gateway]   set a static address',
    '  ipconfig /renew                  get an address from DHCP',
    '  ipconfig /release                give the DHCP address back',
    '  ipconfig /ipv6 <addr/len> [gw]   set a static IPv6 address (gw: the router, often its fe80:: address)',
    '  ipconfig /ipv6 auto              get an IPv6 address by SLAAC (router advertisement)',
    '  ping <ip> [-n count]             send echo requests (IPv4 or IPv6)',
    '  tracert <ip>                     trace the route',
    '  arp -a                           show the ARP cache',
    '  arp -d                           clear the ARP cache',
    '  telnet <ip> [port]               test a TCP connection (default port 23)',
    '  nslookup <name> [server]         ask the DNS server for a name',
    '  ipconfig /dns <ip>               set the DNS server (DHCP also sets it)',
    '  curl <ip>                        fetch a web page (TCP port 80)',
    '  curl -X <METHOD> -H "Name: value" -d \'{json}\' -u user:pass https://<ip>/<path>',
    '                                   call a REST API (the controller in the automation labs)',
    '  set NAME=value                   save a value; $NAME (or %NAME%) in curl uses it. set alone lists them',
    '                                   (the API token and device ids are saved for you as $TOKEN, $SW1_ID ...)',
    '  macaddress <xxxx.xxxx.xxxx>      change this PC\'s MAC address (lab tool)',
    '  ssh <user>@<ip>                  test an SSH login (TCP port 22)',
    '  snmpget <ip> <community> [object]   read sysName, sysLocation, sysContact or sysUpTime',
    '  snmpset <ip> <community> sysLocation <text>   write with a read-write community',
    '  syslog                           show messages received (syslog server PCs only)',
    '  capture [clear]                  list the frames this PC\'s network card saw (like Wireshark)',
    '  dir  /  type <file>              list this PC\'s files / show one',
    '  scp <user>@<ip>:<file> <local>   copy a file from a router (running-config, startup-config, flash:<name>)',
    '  scp <local> <user>@<ip>:flash:<name>   copy a file to a router\'s flash',
    '  aaalog                           show the requests an AAA server answered (AAA server PCs only)',
    '  storm  /  storm stop             lab tool: make this PC\'s network card send a broadcast storm',
    '',
  ].join('\n');
}

function dhcpServerOf(st: SimState, mac: string) {
  for (const x of Object.values(st.devices)) {
    const b = x.dhcp?.bindings.find((y) => y.mac === mac);
    const p = b && x.dhcp!.pools[b.pool];
    if (p?.network && p.mask) return (x.ifaces.find((i) => i.ip && sameNet(i.ip, p.network!, p.mask!)) ?? x.ifaces.find((i) => i.ip))?.ip;
  }
  return undefined;
}

function hostLine(st: SimState, d: Device, line: string, now: number): string {
  const t = line.trim().split(/\s+/).filter(Boolean);
  if (!t.length) return '';
  const cmd = t[0].toLowerCase();
  const h = (d.host ??= {});
  const f = d.ifaces[0];
  const out: string[] = [];
  if (h.wlc) return wlcLine(st, d, line, now);
  if (h.dev) return devLine(st, d, line, now);
  if (h.api && ['apilog', 'help', '?'].includes(cmd)) return apiConsole(d, line);
  if (h.ap) {
    const r = apConsole(st, d, line, now);
    if (r !== undefined) return r;
  }
  if (cmd === 'help' || cmd === '?') return hostHelp();
  const v2 = hostV2(st, d, cmd, t, now);
  if (v2 !== undefined) return v2;
  if (!h.api && /^(set|export|env|printenv|echo)\b|^[A-Za-z_]\w*=/i.test(line.trim())) {
    const r = varLine(d, line);
    if (r !== undefined) return r;
  }
  if (cmd === 'curl') {
    // Resolve a host name in the URL through the PC's DNS server first, like a real curl.
    const hm = line.match(/https?:\/\/([A-Za-z][\w.-]*[A-Za-z])(?=[:/\s]|$)/) ?? (t.length === 2 ? t[1].match(/^()([A-Za-z][\w-]*\.[\w.-]*[A-Za-z])$/) : null);
    if (hm) {
      const name = hm[1] || hm[2];
      const rr = pcResolve(st, d, name, now);
      if (!('ip' in rr)) return `curl: (6) Could not resolve host: ${name}\n`;
      return hostLine(st, d, line.replace(hm[0], hm[0].replace(name, rr.ip)), now);
    }
    const r = curl(st, d, line, now, (dev, lines) => {
      const s = newSession(dev, 'config');
      for (const l of [...lines, 'end']) execLine(st, s, l, now);
      return '';
    });
    if (r !== undefined) return r;
  }
  if (cmd === 'ipconfig' && /^\/renew$/i.test(t[1] ?? '')) {
    if (h.ip && !h.dhcp) return 'The operation failed as no adapter is in the state permissible for this operation.\n(This PC has a static address. Type ipconfig /renew again after ipconfig /release to switch it to DHCP.)\n';
    const ack = dhcpRenew(st, d, now);
    d.arp = [];
    if (!ack?.yiaddr) {
      // Windows falls back to an APIPA address when no DHCP server answers
      const m = f.mac.replace(/\./g, '');
      h.ip = `169.254.${parseInt(m.slice(8, 10), 16) || 1}.${parseInt(m.slice(10, 12), 16) || 1}`;
      h.mask = '255.255.0.0';
      h.gw = undefined;
      h.dhcp = true;
      return 'An error occurred while renewing interface eth0 : unable to contact your DHCP server. Request has timed out.\n';
    }
    Object.assign(h, { ip: ack.yiaddr, mask: ack.mask, gw: ack.gw, dns: ack.dns, dhcp: true });
    return hostLine(st, d, 'ipconfig', now);
  }
  if (cmd === 'ipconfig' && /^\/release$/i.test(t[1] ?? '')) {
    if (!h.dhcp && h.ip) {
      // Switch a statically addressed PC to DHCP (like ticking "Obtain an IP address automatically")
      h.ip = h.mask = h.gw = h.dns = undefined;
      h.dhcp = true;
      d.arp = [];
      return hostLine(st, d, 'ipconfig', now);
    }
    // DHCPRELEASE: the server frees the binding
    for (const x of Object.values(st.devices)) if (x.dhcp) x.dhcp.bindings = x.dhcp.bindings.filter((b) => b.mac !== f.mac);
    h.ip = h.mask = h.gw = h.dns = undefined;
    d.arp = [];
    return hostLine(st, d, 'ipconfig', now);
  }
  if (cmd === 'macaddress') {
    const m = (t[1] ?? '').toLowerCase();
    if (!/^[0-9a-f]{4}\.[0-9a-f]{4}\.[0-9a-f]{4}$/.test(m)) return 'Usage: macaddress xxxx.xxxx.xxxx\n';
    f.mac = m;
    d.arp = [];
    return `MAC address of eth0 is now ${m}\n`;
  }
  if (cmd === 'ssh') {
    let user: string | undefined;
    let ip: string | undefined;
    if (t[1] === '-l') [user, ip] = [t[2], t[3]];
    else if (t[1]?.includes('@')) [user, ip] = t[1].split('@');
    if (!user || !ip || !isIp(ip)) return 'usage: ssh <user>@<ip>  or  ssh -l <user> <ip>\n';
    return sshTo(st, d, user, ip, now, 'host').join('\n') + '\n';
  }
  if (cmd === 'snmpget' || cmd === 'snmpset') {
    const [ip, comm, objRaw] = [t[1], t[2], t[3]];
    if (!ip || !isIp(ip) || !comm) return `usage: ${cmd} <ip> <community> ${cmd === 'snmpset' ? 'sysLocation <text>' : '[sysName|sysLocation|sysContact|sysUpTime]'}\n`;
    const target = Object.values(st.devices).find((x) => x.kind !== 'host' && x.ifaces.some((i) => i.ip === ip));
    const reach = probe(st, d, ip, { now })?.type === 'echo-reply' || probe(st, d, ip, { now })?.type === 'echo-reply';
    const cm = target?.snmp?.communities[comm];
    const aclOk = !cm?.acl || aclCheck(target!.acls?.[cm.acl], { src: h.ip ?? '0.0.0.0', dst: ip, proto: 'udp', dport: 161 });
    if (!target || !reach || !cm || !aclOk) return `Timeout: No Response from ${ip}.\n`;
    const obj = (objRaw ?? 'sysName').replace(/^SNMPv2-MIB::/, '').replace(/\.0$/, '');
    if (cmd === 'snmpset') {
      if (obj !== 'sysLocation' || !t[4]) return 'usage: snmpset <ip> <community> sysLocation <text>\n';
      if (cm.mode !== 'rw') return `Error in packet.\nReason: noAccess\nFailed object: SNMPv2-MIB::sysLocation.0\n`;
      target.snmp!.location = t.slice(4).join(' ');
      return `SNMPv2-MIB::sysLocation.0 = STRING: ${target.snmp!.location}\n`;
    }
    const val: Record<string, string> = { sysName: `STRING: ${target.hostname}`, sysLocation: `STRING: ${target.snmp?.location ?? ''}`, sysContact: `STRING: ${target.snmp?.contact ?? ''}`, sysUpTime: 'Timeticks: (150000) 0:25:00.00' };
    if (!val[obj]) return `SNMPv2-MIB::${obj}.0 = No Such Object available on this agent at this OID\n`;
    return `SNMPv2-MIB::${obj}.0 = ${val[obj]}\n`;
  }
  if (cmd === 'syslog') {
    if (!h.services?.includes(514)) return 'This PC is not running a syslog server.\n';
    const buf = h.syslog ?? [];
    return buf.length ? buf.join('\n') + '\n' : 'No syslog messages received yet.\n';
  }
  if (cmd === 'telnet' || cmd === 'curl') {
    const ip = (t[1] ?? '').replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    if (!isIp(ip)) return cmd === 'curl' ? `curl: (6) Could not resolve host: ${t[1] ?? ''}\n` : 'Usage: telnet <ip> [port]\n';
    const port = cmd === 'curl' ? 80 : Number(t[2] ?? 23);
    const r = tcpConnect(st, d, ip, port, now);
    const target = Object.values(st.devices).find((x) => x.ifaces.some((i) => i.ip === ip) || x.host?.ip === ip);
    if (cmd === 'curl') {
      if (r === 'open') return `<html><body><h1>It works!</h1><p>Web server on ${target?.name ?? ip}</p></body></html>\n`;
      if (r === 'refused') return `curl: (7) Failed to connect to ${ip} port 80: Connection refused\n`;
      if (r === 'unreachable') return `curl: (7) Failed to connect to ${ip} port 80: No route to host\n`;
      return `curl: (28) Failed to connect to ${ip} port 80: Connection timed out\n`;
    }
    if (r === 'open') {
      const vty = target?.lines.vty ?? [];
      const login = vty.find((l) => l.startsWith('login')) ?? 'login';
      if (port === 23 && target && target.kind !== 'host' && login === 'login' && !vty.some((l) => l.startsWith('password'))) return `Connecting To ${ip}...\n\nPassword required, but none set\n\nConnection to host lost.\n`;
      return `Connecting To ${ip}...\n[Connected: TCP ${port} on ${target?.hostname ?? ip} accepted the connection. The simulator does not log in to remote devices: use their console.]\n\nConnection to host lost.\n`;
    }
    return `Connecting To ${ip}...Could not open connection to the host, on port ${port}: Connect failed\n`;
  }
  if (cmd === 'ipconfig' && ['/dns', '/flushdns'].includes((t[1] ?? '').toLowerCase())) {
    if (t[1].toLowerCase() === '/flushdns') return '\nWindows IP Configuration\n\nSuccessfully flushed the DNS Resolver Cache.\n';
    if (!t[2] || !isIp(t[2])) return 'Usage: ipconfig /dns <server-ip>\n';
    h.dns = t[2];
    return '';
  }  if (cmd === 'ipconfig') {
    if (t[1] && isIp(t[1])) {
      if (!t[2] || !isMask(t[2]) || (t[3] && !isIp(t[3]))) return 'Usage: ipconfig <ip> <mask> [gateway]\n';
      h.ip = t[1];
      h.mask = t[2];
      h.gw = t[3];
      h.dhcp = undefined;
      d.arp = [];
      return '';
    }
    if (t[1]?.toLowerCase() === '/ipv6') {
      const arg = t[2]?.toLowerCase();
      if (arg === 'auto') Object.assign(h, { auto6: true, ip6: undefined, len6: undefined, gw6: undefined });
      else if (arg === 'off') Object.assign(h, { auto6: undefined, ip6: undefined, len6: undefined, gw6: undefined, slaac6: undefined });
      else {
        const pf = arg && parsePrefix(arg);
        if (!pf || (t[3] && !isIp6(t[3]))) return 'Usage: ipconfig /ipv6 <address>/<length> [gateway] | ipconfig /ipv6 auto | ipconfig /ipv6 off\n';
        Object.assign(h, { auto6: undefined, slaac6: undefined, ip6: fmt6(pf[0], true), len6: pf[1], gw6: t[3] ? fmt6(parse6(t[3])!, true) : undefined });
      }
      d.nd = [];
      if (h.auto6) refreshSlaac(st, now);
      return hostLine(st, d, 'ipconfig', now);
    }
    out.push('', 'Ethernet adapter eth0:', '');
    const all = t[1]?.toLowerCase() === '/all';
    if (all) {
      out.push(`   Physical Address. . . . . . . . . : ${f.mac.replace(/\./g, '').replace(/(..)(?=.)/g, '$1-').toUpperCase()}`);
      out.push(`   DHCP Enabled. . . . . . . . . . . : ${h.dhcp ? 'Yes' : 'No'}`);
    }
    const apipa = h.ip?.startsWith('169.254.');
    if (h.ip6) out.push(`   IPv6 Address. . . . . . . . . . . : ${fmt6(parse6(h.ip6)!, true)}${h.len6 && h.len6 !== 64 ? '/' + h.len6 : ''}`);
    out.push(`   Link-local IPv6 Address . . . . . : ${fmt6(linkLocalOf(f.mac), true)}`);
    const v6only = !h.ip && !h.dhcp && (!!h.ip6 || !!h.auto6);
    if (!v6only) {
      out.push(
        `   ${apipa ? 'Autoconfiguration IPv4 Address. . ' : 'IPv4 Address. . . . . . . . . . . '}: ${h.ip ?? '0.0.0.0'}`,
        `   Subnet Mask . . . . . . . . . . . : ${h.mask ?? '0.0.0.0'}`,
      );
    }
    const gws = [...(h.gw6 ? [fmt6(parse6(h.gw6)!, true)] : []), ...(v6only ? [] : [h.gw ?? '0.0.0.0'])];
    out.push(`   Default Gateway . . . . . . . . . : ${gws[0] ?? ''}`, ...gws.slice(1).map((g) => `                                       ${g}`));
    if (all && h.dhcp && !apipa) out.push(`   DHCP Server . . . . . . . . . . . : ${dhcpServerOf(st, f.mac) ?? '0.0.0.0'}`);
    if (all) out.push(`   DNS Servers . . . . . . . . . . . : ${h.dns ?? '0.0.0.0'}`);
    out.push('');
    return out.join('\n') + '\n';
  }
  if (cmd === 'nslookup') {
    const name = t[1];
    if (!name) return 'Usage: nslookup <name> [server]\n';
    const server = t[2] ?? h.dns;
    if (!server || !isIp(server)) return '*** Default servers are not available\nServer:  UnKnown\nAddress:  127.0.0.1\n\n*** UnKnown can\'t find ' + name + ': No response from server\n';
    const r = dnsQuery(st, d, server, name, now);
    const head = `Server:  ${Object.values(st.devices).find((x) => x.host?.ip === server)?.hostname ?? 'UnKnown'}\nAddress:  ${server}\n\n`;
    if (typeof r === 'object') return `${head}Name:    ${name}\nAddress:  ${r.a}\n`;
    if (r === 'nx') return `${head}*** ${server} can't find ${name}: Non-existent domain\n`;
    if (r === 'refused') return `${head}*** ${server} can't find ${name}: No response from server (port 53 closed)\n`;
    return `DNS request timed out.\n    timeout was 2 seconds.\nServer:  UnKnown\nAddress:  ${server}\n\n*** Request to UnKnown timed-out\n`;
  }

  if (['ping', 'tracert', 'traceroute', 'curl', 'telnet'].includes(cmd) && t[1]) {
    const raw = t[1].replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    if (!isIp(raw) && !isIp6(raw) && !raw.startsWith('-') && !raw.startsWith('$') && !raw.startsWith('%') && /[a-z]/i.test(raw)) {
      const r = pcResolve(st, d, raw, now);
      if ('err' in r) {
        if (cmd === 'ping') return `Ping request could not find host ${raw}. Please check the name and try again.\n`;
        if (cmd === 'curl') return `curl: (6) Could not resolve host: ${raw}\n`;
        if (cmd === 'telnet') return `Connecting To ${raw}...Could not open connection to the host, on port ${t[2] ?? 23}: Connect failed\n`;
        return `Unable to resolve target system name ${raw}.\n`;
      }
      const res = hostLine(st, d, [t[0], t[1].replace(raw, r.ip), ...t.slice(2)].join(' '), now);
      if (cmd === 'ping') return res.replace(`Pinging ${r.ip} with`, `Pinging ${raw} [${r.ip}] with`);
      if (cmd !== 'curl' && cmd !== 'telnet') return res.replace(`Tracing route to ${r.ip} over`, `Tracing route to ${raw} [${r.ip}]\nover`);
      return res;
    }
  }
  if (cmd === 'ping') {
    let dst = t[1];
    const v6 = !!dst && isIp6(dst);
    if (v6) dst = fmt6(parse6(dst)!, true);
    if (!dst || (!isIp(dst) && !v6)) return 'Ping request could not find host. Please check the name and try again.\n';
    const ni = t.findIndex((x) => x === '-n');
    const count = ni > 0 ? Math.min(20, Math.max(1, Number(t[ni + 1]) || 4)) : 4;
    out.push('', `Pinging ${dst} with 32 bytes of data:`, '');
    let ok = 0;
    for (let i = 0; i < count; i++) {
      const ev = probe(st, d, dst, { now });
      if (ev?.type === 'echo-reply') {
        ok++;
        out.push(v6 ? `Reply from ${dst}: time<1ms` : `Reply from ${dst}: bytes=32 time<1ms TTL=${ev.ttl}`);
      } else if (ev?.type === 'unreach') out.push(`Reply from ${v6 ? fmt6(parse6(ev.from)!, true) : ev.from}: ${ev.code === 0 ? 'Destination net unreachable.' : 'Destination host unreachable.'}`);
      else if (ev?.type === 'ttl-exceeded') out.push(`Reply from ${v6 ? fmt6(parse6(ev.from)!, true) : ev.from}: TTL expired in transit.`);
      else if (v6 && !ev && !h.ip6 && !isLinkLocal(parse6(dst)!)) out.push('PING: transmit failed. General failure. ');
      else if (v6) out.push('Request timed out.');
      else if (!h.ip || !h.mask || (!sameNet(dst, h.ip, h.mask) && !h.gw)) out.push('PING: transmit failed. General failure. ');
      else out.push('Request timed out.');
    }
    const lost = count - ok;
    out.push('', `Ping statistics for ${dst}:`, `    Packets: Sent = ${count}, Received = ${ok}, Lost = ${lost} (${Math.round((lost * 100) / count)}% loss),`);
    if (ok) out.push('Approximate round trip times in milli-seconds:', '    Minimum = 0ms, Maximum = 1ms, Average = 0ms');
    return out.join('\n') + '\n';
  }
  if (cmd === 'tracert' || cmd === 'traceroute') {
    let dst = t[1];
    if (dst && isIp6(dst)) dst = fmt6(parse6(dst)!, true);
    else if (!dst || !isIp(dst)) return 'Unable to resolve target system name.\n';
    out.push('', `Tracing route to ${dst} over a maximum of 30 hops:`, '');
    traceLines({ st, d, now }, dst, (hop, from, times) => {
      out.push(`${padL(hop, 3)}  ${times.map((x) => (x === undefined ? padL('*', 7) : padL(`${x} ms`, 7))).join(' ')}  ${from?.includes(':') ? from.toLowerCase() : from ?? 'Request timed out.'}`);
    });
    out.push('', 'Trace complete.');
    return out.join('\n') + '\n';
  }
  if (cmd === 'arp') {
    if (t[1] === '-d') {
      if (t[2] && t[2] !== '*') d.arp = d.arp.filter((e) => e.ip !== t[2]);
      else d.arp = [];
      return '';
    }
    if (t[1] !== '-a') return 'Usage: arp -a | arp -d [* | <ip>]\n';
    if (!d.arp.length) return 'No ARP Entries Found\n';
    out.push('', `Interface: ${h.ip ?? '0.0.0.0'} --- 0x1`, '  Internet Address      Physical Address      Type');
    for (const e of d.arp) out.push(`  ${pad(e.ip, 22)}${pad(e.mac.replace(/\./g, '').replace(/(..)(?=.)/g, '$1-'), 22)}dynamic`);
    return out.join('\n') + '\n\n';
  }
  void peerOf;
  void carries;
  void lineStatus;
  return 'Invalid Command.\n';
}

// ---------- PC commands for the v2.0 labs: capture, files, SCP, AAA log, broadcast storm ----------

function hostV2(st: SimState, d: Device, cmd: string, t: string[], now: number): string | undefined {
  const h = d.host!;
  if (cmd === 'capture' || cmd === 'wireshark' || cmd === 'tshark') {
    if ((t[1] ?? '').toLowerCase() === 'clear') {
      h.capture = [];
      h.capN = 0;
      return 'Capture cleared.\n';
    }
    const buf = h.capture ?? [];
    if (!buf.length) return 'No frames captured yet.\n';
    return ['  No.  Time          Source            Destination       Protocol Info', ...buf.slice(-60)].join('\n') + '\n';
  }
  if (cmd === 'dir' || cmd === 'ls') {
    const files = Object.entries(h.files ?? {});
    if (!files.length) return ' Directory of C:\\Users\\lab\n\nFile Not Found\n';
    return [' Directory of C:\\Users\\lab', '', ...files.map(([n, x]) => `12/14/2026  09:00 AM    ${String(x.length).padStart(10)} ${n}`), `               ${files.length} File(s)`, ''].join('\n');
  }
  if (cmd === 'type' || cmd === 'cat' || cmd === 'more') {
    const f = t[1] && h.files?.[t[1]];
    if (f === undefined || f === '' && !t[1]) return 'The system cannot find the file specified.\n';
    return f.endsWith('\n') ? f : f + '\n';
  }
  if (cmd === 'aaalog') {
    if (!h.aaa) return 'This PC is not an AAA server.\n';
    const log = h.aaa.log ?? [];
    return log.length ? log.join('\n') + '\n' : 'No requests received yet.\n';
  }
  if (cmd === 'storm') {
    if ((t[1] ?? '').toLowerCase() === 'stop') {
      h.storm = false;
      return 'The broadcast storm has stopped.\n';
    }
    h.storm = true;
    const pe = peerOf(st, d, d.ifaces[0]);
    let note = '';
    if (pe && isSwitch(pe[0])) {
      const [sw, port] = pe;
      const sc = stormOf(port);
      const P = shortIf(port.name);
      if (sc.level !== undefined && STORM_PCT > sc.level && !port.errDisabled && port.adminUp) {
        if (sc.action === 'shutdown') {
          port.errDisabled = 'storm-control';
          port.errAt = now;
          emitLog(st, sw.name, `*${timestamp(now)}: %STORM_CONTROL-3-SHUTDOWN: A packet storm was detected on ${P}. The interface has been disabled.`);
          emitLog(st, sw.name, `*${timestamp(now)}: %PM-4-ERR_DISABLE: storm-control error detected on ${P}, putting ${P} in err-disable state`);
        } else {
          emitLog(st, sw.name, `*${timestamp(now)}: %STORM_CONTROL-3-FILTERED: A Broadcast storm detected on ${P}. A packet filter action has been applied on the interface.`);
          if (sc.action === 'trap') emitLog(st, sw.name, `*${timestamp(now)}: %STORM_CONTROL-3-FILTERED: storm-control trap sent for ${P}`);
        }
      } else if (sc.level === undefined) note = `\n[${sw.name} ${P} has no storm control: the broadcasts are flooded to every port in the VLAN.]`;
    }
    return `Sending broadcast frames as fast as the network card can (about ${STORM_PCT}% of the link). Type "storm stop" to end it.${note}\n`;
  }
  if (cmd === 'scp' || cmd === 'pscp') {
    const args = t.slice(1).filter((x) => !x.startsWith('-'));
    const rem = (x: string) => /^([^@\s]+)@([\d.]+):(.+)$/.exec(x);
    if (args.length !== 2 || (!rem(args[0]) && !rem(args[1]))) return 'usage: scp <user>@<ip>:<file> <local-file>   or   scp <local-file> <user>@<ip>:flash:<name>\n';
    const pull = !!rem(args[0]);
    const [, user, ip, path] = rem(pull ? args[0] : args[1])!;
    const r = tcpConnect(st, d, ip, 22, now);
    if (r !== 'open') return `ssh: connect to host ${ip} port 22: ${r === 'refused' ? 'Connection refused' : r === 'unreachable' ? 'No route to host' : 'Connection timed out'}\nlost connection\n`;
    const target = Object.values(st.devices).find((x) => x.kind !== 'host' && x.ifaces.some((f) => f.ip === ip));
    if (!target) return `${user}@${ip}: Permission denied (publickey,password).\nlost connection\n`;
    const why = scpServerRefuses(st, target, user, undefined, now);
    if (why?.startsWith('auth')) return `${user}@${ip}'s password:\nPermission denied, please try again.\n[${why.slice(6)}]\n`;
    if (why) return `${user}@${ip}'s password:\nConnection closed by ${ip} port 22\nlost connection\n[${target.hostname}: ${why.slice(8)}]\n`;
    const fl = (target.flash ??= {});
    const fname = path.replace(/^flash0?:\/?/i, '');
    const isFlash = /^flash0?:/i.test(path) || !/^(running-config|startup-config|system:running-config|nvram:startup-config)$/i.test(path);
    if (pull) {
      let text: string | undefined;
      if (/running-config$/i.test(path)) text = runningConfig(st, target, false) + '\n';
      else if (/startup-config$/i.test(path)) text = target.startup ? target.startup + '\n' : undefined;
      else text = fl[fname];
      if (text === undefined) return `${user}@${ip}'s password:\nscp: ${path}: No such file or directory\n`;
      const local = args[1] === '.' ? fname.replace(/[:/]/g, '_') : args[1];
      (h.files ??= {})[local] = text;
      return `${user}@${ip}'s password:\n${fname.padEnd(30)} 100% ${String(text.length).padStart(6)}    ${(text.length / 1024).toFixed(1)}KB/s   00:00\n`;
    }
    const src = h.files?.[args[0]];
    if (src === undefined) return `${args[0]}: No such file or directory\n`;
    if (isFlash) fl[fname] = src;
    else if (/running-config$/i.test(path)) applyConfig(st, target, src, now);
    else return `scp: ${path}: Permission denied\n`;
    return `${user}@${ip}'s password:\n${args[0].padEnd(30)} 100% ${String(src.length).padStart(6)}    ${(src.length / 1024).toFixed(1)}KB/s   00:00\n`;
  }
  return undefined;
}
