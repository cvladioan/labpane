// The easy-to-hard ladder every module follows. A level unlocks the next one once the
// learner is accurate on it; lower levels keep coming back now and then as review.
import type { PracticeItem } from './types.js';

export const LEVELS = [
  { level: 1, name: 'Recall', about: 'terms, defaults, which command does what' },
  { level: 2, name: 'Apply', about: 'work it out: calculate, predict, pick the config' },
  { level: 3, name: 'Read and build', about: 'read real output, do it in the lab' },
  { level: 4, name: 'Troubleshoot', about: 'find the fault, design, combine topics' },
] as const;
export const LEVEL_PASS = { minAttempts: 8, window: 10, accuracy: 0.8 };

/** Level of each generator type (generated ids are gen:<type>:<seed>). */
export const GEN_LEVEL: Record<string, number> = {
  'mask-prefix': 1, 'binary-octet': 1, 'admin-distance': 1, 'stp-cost': 1, 'port-numbers': 1, 'syslog-severity': 1,
  'ipv6-compress': 2, 'ipv6-type': 1, 'virt-scenario': 1, 'qos-ntp': 1, 'wifi-channels': 1, 'rest-api': 1,
  'subnet-facts': 2, 'hosts-to-prefix': 2, 'which-subnet': 2, 'local-or-remote': 2, 'trunk-pass': 2, 'wildcard-match': 2,
  'eui64': 2, 'stp-root': 2, 'ospf-rid': 2, 'ospf-dr': 2, 'ospf-cost': 2, 'autoneg-result': 2, 'etherchannel-modes': 2,
  'stp-guard': 2, 'nat-config': 2, 'fhrp-active': 2, 'port-security': 2, 'dhcp-snoop-dai': 2, 'wlan-security': 2, 'ai-ops': 2,
  'mac-forward': 3, 'longest-match': 3, 'acl-match': 3, 'interface-errors': 3, 'etherchannel-summary': 3, 'cdp-lldp-read': 3,
  'nat-terms': 3, 'json-read': 3,
  'packet-walk': 3, 'arp-process': 2, 'and-network': 3, 'stp-roles': 3, 'svi-state': 3, 'vlsm-plan': 3, 'mac-learn': 3, 'capture-read': 3, 'traceroute-read': 3, 'dhcp-walk': 3, 'ipsec-packet': 3, 'agent-workflow': 3, 'prompt-quality': 3,
  'dns-fault': 4, 'ospfv3-fault': 4, 'wlan-auth-fault': 4,
};

/** Level of an item: explicit, else from its generator, else a guess from its shape. */
export function levelOf(it: Pick<PracticeItem, 'id' | 'type' | 'prompt' | 'level'>): number {
  if (it.level) return it.level;
  if (it.id.startsWith('gen:')) return GEN_LEVEL[it.id.split(':')[1]] ?? 2;
  if (it.type === 'lab') return /\b(fix|broke|broken|troubleshoot|fault|why .* (not|fail))/i.test(it.prompt) ? 4 : 3;
  if (it.type === 'free') return /\b(design|troubleshoot|fix|why)\b/i.test(it.prompt) ? 4 : 3;
  if (it.prompt.includes('```')) return 3;
  if (it.type === 'short') return 2;
  return 1;
}
export const levelOfId = (id: string, items: Map<string, PracticeItem>) =>
  id.startsWith('gen:') ? GEN_LEVEL[id.split(':')[1]] ?? 2 : items.has(id) ? levelOf(items.get(id)!) : 1;
