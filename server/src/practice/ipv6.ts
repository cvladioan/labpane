// IPv6 helpers: expand, RFC 5952 compression, EUI-64.
export function expand6(addr: string): string | null {
  const a = addr.trim().toLowerCase().replace(/\/\d+$/, '');
  if (!/^[0-9a-f:]+$/.test(a) || (a.match(/::/g) ?? []).length > 1) return null;
  const [head, tail] = a.includes('::') ? a.split('::') : [a, undefined];
  const h = head ? head.split(':') : [];
  const t = tail !== undefined ? (tail ? tail.split(':') : []) : [];
  const missing = 8 - h.length - t.length;
  if (tail === undefined && h.length !== 8) return null;
  if (tail !== undefined && missing < 1) return null;
  const groups = [...h, ...Array(tail !== undefined ? missing : 0).fill('0'), ...t];
  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  return groups.map((g) => g.padStart(4, '0')).join(':');
}

export function compress6(full: string): string {
  const groups = full.split(':').map((g) => g.replace(/^0+(?=.)/, ''));
  // longest run of 2+ zero groups, leftmost on ties (RFC 5952)
  let best = -1, bestLen = 0;
  for (let i = 0; i < 8; ) {
    if (groups[i] === '0') {
      let j = i;
      while (j < 8 && groups[j] === '0') j++;
      if (j - i > bestLen && j - i >= 2) [best, bestLen] = [i, j - i];
      i = j;
    } else i++;
  }
  if (best < 0) return groups.join(':');
  const left = groups.slice(0, best).join(':');
  const right = groups.slice(best + bestLen).join(':');
  return `${left}::${right}`;
}

/** EUI-64 interface ID from a MAC: insert fffe, flip the U/L bit. */
export function eui64(mac: string): string {
  const hex = mac.toLowerCase().replace(/[^0-9a-f]/g, '');
  const b = hex.match(/../g)!.map((x) => parseInt(x, 16));
  b[0] ^= 0x02;
  const bytes = [b[0], b[1], b[2], 0xff, 0xfe, b[3], b[4], b[5]];
  const g: string[] = [];
  for (let i = 0; i < 8; i += 2) g.push(((bytes[i] << 8) | bytes[i + 1]).toString(16));
  return g.join(':');
}
