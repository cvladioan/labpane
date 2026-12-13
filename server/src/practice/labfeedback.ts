// Feedback on lab checks, in the spirit of Exercism's analyzers: on a failed check say what the device
// actually shows (not just "failed"), and on a pass add a few tips about cleaner or safer config.

/** Literal words and numbers a check's regex looks for, e.g. "^10\s+SALES" -> ["10", "SALES"]. */
export function regexTokens(expect: string): string[] {
  const cleaned = expect
    .replace(/\\[sSdDwWbB]/g, ' ')
    .replace(/\(\?[:=!<][^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\{\d+(,\d*)?\}/g, ' ')
    .replace(/\\(.)/g, '$1');
  // Alternations: keep the first branch's words only, so "(SALES|Sales)" still gives one token.
  const tokens = cleaned
    .split(/[\s^$*+?()|]+/)
    .map((t) => t.replace(/^[.,:;"']+|[.,:;"']+$/g, ''))
    .filter((t) => t.length >= 2 || /^\d$/.test(t));
  return [...new Set(tokens)].slice(0, 6);
}

const lines = (out: string) => out.split('\n').map((l) => l.replace(/\s+$/, '')).filter((l) => l.trim());

/** One sentence (plus a line of output) on why a check failed. */
export function explainFailure(c: { node: string; command: string; expect: string; absent?: boolean }, output: string, error?: string): string {
  if (error) return `The command could not run on ${c.node}: ${error.split('\n')[0]}`;
  const out = output ?? '';
  if (/% ?(Invalid input|Incomplete command|Unknown command|Ambiguous command)/i.test(out))
    return `${c.node} did not accept \`${c.command}\`. Is the device in the right mode, or is the feature configured at all?`;
  if (c.absent) {
    const m = out.match(new RegExp(c.expect, 'm'));
    const line = m ? lines(out).find((l) => l.includes(m[0].trim())) ?? m[0] : '';
    return `This should be gone, but ${c.node} still shows: \`${line.trim().slice(0, 120)}\``;
  }
  // Same text in another case: a name typed as "Sales" instead of "SALES".
  if (new RegExp(c.expect, 'mi').test(out)) {
    const m = out.match(new RegExp(c.expect, 'mi'))!;
    return `Almost: ${c.node} shows \`${m[0].trim().slice(0, 80)}\`, but the case differs. Names and passwords are case-sensitive.`;
  }
  if (!out.trim()) return `\`${c.command}\` on ${c.node} printed nothing yet. The part this check looks for is not configured.`;
  const tokens = regexTokens(c.expect);
  if (!tokens.length) return `\`${c.command}\` on ${c.node} does not show what this check needs yet.`;
  const L = lines(out);
  // The output line that shares the most words with what is expected: usually the half-done config.
  const score = (l: string) => tokens.filter((t) => new RegExp(`(^|[^A-Za-z0-9])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^A-Za-z0-9]|$)`, 'i').test(l)).length;
  let best = '';
  let bestScore = 0;
  for (const l of L) {
    const s = score(l);
    if (s > bestScore) (best = l), (bestScore = s);
  }
  // Status words (active, up, connected...) say little on their own: show only the specific words.
  const GENERIC = /^(active|up|down|connected|notconnect|full|on|yes|no|is|line|protocol|enabled|disabled|static|dynamic)$/i;
  const specific = tokens.filter((t) => !GENERIC.test(t));
  const want = (specific.length ? specific : tokens).join(' ');
  const key = specific[0] ?? tokens[0];
  if (!bestScore || !new RegExp(`(^|[^A-Za-z0-9])${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^A-Za-z0-9]|$)`, 'i').test(best) || bestScore < Math.ceil(tokens.length / 2)) return `Nothing about \`${want}\` in \`${c.command}\` on ${c.node} yet.`;
  const missing = (specific.length ? specific : tokens).filter((t) => !new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i').test(best));
  return `Closest line on ${c.node}: \`${best.trim().slice(0, 120)}\`${missing.length ? `, but it lacks \`${missing.join(' ')}\`` : `, but not in the form the check expects (${want})`}.`;
}

/** Tips on a running-config that passed the task: things a reviewer would mention, at most three. */
export function configTips(node: string, running: string): string[] {
  if (!/^interface /m.test(running)) return [];
  const tips: string[] = [];
  const blocks = running.split(/\n(?=\S)/);
  const ifs = blocks.filter((b) => b.startsWith('interface '));
  if (/^enable password /m.test(running) && !/^enable secret /m.test(running))
    tips.push(`${node}: use \`enable secret\` instead of \`enable password\`; the secret is hashed, the password is not.`);
  const vty = blocks.find((b) => b.startsWith('line vty'));
  if (vty && /transport input (telnet|all)/.test(vty))
    tips.push(`${node}: the VTY lines allow Telnet. \`transport input ssh\` keeps passwords off the wire.`);
  const trunks = ifs.filter((b) => /switchport mode trunk/.test(b));
  if (trunks.length && trunks.some((b) => !/switchport nonegotiate/.test(b)))
    tips.push(`${node}: trunk ports still send DTP. \`switchport nonegotiate\` on trunks is the usual hardening.`);
  const accessNoMode = ifs.filter((b) => /switchport access vlan/.test(b) && !/switchport mode access/.test(b));
  if (accessNoMode.length)
    tips.push(`${node}: ${accessNoMode[0].split('\n')[0].replace('interface ', '')} has an access VLAN but no \`switchport mode access\`, so it can still negotiate a trunk.`);
  const access = ifs.filter((b) => /switchport mode access/.test(b));
  if (access.length >= 2 && access.every((b) => !/description /.test(b)))
    tips.push(`${node}: none of the access ports has a description. A short \`description\` makes the next troubleshooting faster.`);
  return tips.slice(0, 3);
}
