// IPv6 helpers for the simulator: parsing, formatting, prefixes, EUI-64, multicast.
// Addresses are kept as IOS prints them (upper case, compressed); maths is done on bigint.

const MASK128 = (1n << 128n) - 1n;

/** Parse an IPv6 address (no prefix length). Returns undefined when it is not one. */
export function parse6(s: string): bigint | undefined {
  if (!/^[0-9a-fA-F:]+$/.test(s) || !s.includes(':')) return undefined;
  const dbl = s.split('::');
  if (dbl.length > 2) return undefined;
  const part = (x: string) => (x === '' ? [] : x.split(':'));
  const head = part(dbl[0]);
  const tail = dbl.length === 2 ? part(dbl[1]) : [];
  if ([...head, ...tail].some((g) => !/^[0-9a-fA-F]{1,4}$/.test(g))) return undefined;
  const missing = 8 - head.length - tail.length;
  if (dbl.length === 1 ? missing !== 0 : missing < 1) return undefined;
  const groups = [...head, ...Array(dbl.length === 2 ? missing : 0).fill('0'), ...tail];
  return groups.reduce((a, g) => (a << 16n) | BigInt(parseInt(g, 16)), 0n);
}

export const isIp6 = (s: string) => parse6(s) !== undefined;

/** Compressed form (RFC 5952 rules), upper case like IOS. */
export function fmt6(n: bigint, lower = false): string {
  const g: number[] = [];
  for (let i = 7; i >= 0; i--) g.push(Number((n >> BigInt(i * 16)) & 0xffffn));
  let bestAt = -1;
  let bestLen = 1;
  for (let i = 0; i < 8; ) {
    if (g[i] !== 0) {
      i++;
      continue;
    }
    let j = i;
    while (j < 8 && g[j] === 0) j++;
    if (j - i > bestLen) [bestAt, bestLen] = [i, j - i];
    i = j;
  }
  const hex = (a: number[]) => a.map((x) => x.toString(16)).join(':');
  const s = bestAt < 0 ? hex(g) : `${hex(g.slice(0, bestAt))}::${hex(g.slice(bestAt + bestLen))}`;
  return lower ? s : s.toUpperCase();
}

/** Normalise what the learner typed to IOS form, or undefined. */
export const norm6 = (s: string) => {
  const n = parse6(s);
  return n === undefined ? undefined : fmt6(n);
};

/** "2001:db8::1/64" -> [address, length] */
export function parsePrefix(s: string): [bigint, number] | undefined {
  const m = /^([0-9a-fA-F:]+)\/(\d{1,3})$/.exec(s);
  if (!m) return undefined;
  const a = parse6(m[1]);
  const len = Number(m[2]);
  if (a === undefined || len > 128) return undefined;
  return [a, len];
}

export const maskOf6 = (len: number) => (len === 0 ? 0n : (MASK128 << BigInt(128 - len)) & MASK128);
export const net6 = (a: bigint, len: number) => a & maskOf6(len);
export const inPrefix6 = (a: bigint, net: bigint, len: number) => net6(a, len) === net6(net, len);
export const isLinkLocal = (a: bigint) => a >> 118n === 0x3fan; // fe80::/10
export const isMulticast6 = (a: bigint) => a >> 120n === 0xffn;

/** The 64-bit interface ID built from a MAC (flip the U/L bit, insert FFFE). */
export function eui64(mac: string): bigint {
  const h = mac.replace(/[.:-]/g, '').toLowerCase();
  const b = h.match(/../g)!.map((x) => parseInt(x, 16));
  b[0] ^= 0x02;
  const bytes = [b[0], b[1], b[2], 0xff, 0xfe, b[3], b[4], b[5]];
  return bytes.reduce((a, x) => (a << 8n) | BigInt(x), 0n);
}

export const linkLocalOf = (mac: string) => (0xfe80n << 112n) | eui64(mac);
export const withEui = (prefix: bigint, mac: string) => net6(prefix, 64) | eui64(mac);

/** Solicited-node multicast group FF02::1:FFxx:xxxx for an address. */
export const solicited = (a: bigint) => (0xff02n << 112n) | (0x1ffn << 24n) | (a & 0xffffffn);
/** Ethernet MAC for an IPv6 multicast group: 3333 + last 32 bits. */
export function mcastMac(a: bigint) {
  const h = (a & 0xffffffffn).toString(16).padStart(8, '0');
  return `3333.${h.slice(0, 4)}.${h.slice(4)}`;
}
export const ALL_NODES = 0xff02n << 112n | 1n;
export const ALL_ROUTERS = 0xff02n << 112n | 2n;
export const isMcastMac = (m: string) => m.startsWith('3333.');
