/**
 * Which device a lab task starts on: where the learner types first, not only where the grader looks.
 * An explicit `start` wins; then "from PC1" (the learner acts from a host); then the first graded device the
 * prompt puts the learner on ("on SW1", "in R2", "R2's"); then the first graded device.
 */
export function taskNode(prompt: string, checks: { node: string }[] | undefined, nodes: string[], start?: string, hosts: string[] = []): string | undefined {
  if (start && nodes.includes(start)) return start;
  if (!nodes.length) return undefined;
  const esc = (n: string) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pick = (re: RegExp, among: string[]) => {
    if (!among.length) return undefined;
    const any = `(${[...among].sort((a, b) => b.length - a.length).map(esc).join('|')})`;
    const m = new RegExp(re.source.replace('NODE', any), 'i').exec(text);
    return m ? among.find((n) => n.toLowerCase() === m[1].toLowerCase()) : undefined;
  };
  const text = prompt.replace(/[`*_]/g, '');
  const graded = [...new Set((checks ?? []).map((c) => c.node).filter((n) => nodes.includes(n)))];
  return (
    pick(/\bfrom\s+NODE\b(?!'s)/, hosts) ??
    pick(/\b(?:on|in|into|at)\s+(?:the\s+)?NODE\b(?!'s)/, graded) ??
    pick(/\bNODE\b/, graded) ??
    graded[0]
  );
}
