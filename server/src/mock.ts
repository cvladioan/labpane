// A scripted tutor turn for UI work and demos without calling Claude (LABPANE_MOCK=1).
// It calls the real tool handlers, so the pane behaves exactly as with the live tutor.

type ToolDef = { name: string; handler: (args: any, extra: unknown) => Promise<any> };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function runMockTurn(tools: ToolDef[], userText: string, say: (t: string) => void) {
  const call = async (name: string, args: any) => {
    const t = tools.find((x) => x.name === name)!;
    const res = await t.handler(args, undefined);
    if (res.isError) throw new Error(res.content[0].text);
    await sleep(300);
  };
  const stream = async (text: string) => {
    for (const word of text.split(/(?<= )/)) {
      say(word);
      await sleep(15);
    }
  };

  await stream(`(Mock tutor: you said "${userText.slice(0, 60)}".) Let's walk a ping on the reference lab. `);
  await call('show_topology', {});
  await call('set_plan', {
    goal: 'PC1 pings PC3 in the same VLAN, all tables empty',
    steps: [
      { title: 'Local or remote? PC1 decides', status: 'done' },
      { title: 'ARP request: flooding in VLAN 10', status: 'doing' },
      { title: 'ARP reply and MAC learning', status: 'todo' },
      { title: 'The ICMP echo itself', status: 'todo' },
    ],
  });
  await call('trace_packet', {
    title: 'PC1 → PC3: ARP request (who has 192.168.10.13?)',
    hops: [
      {
        at: 'PC1', link: 'PC1-SW1', egress: 'eth0',
        action: 'PC1 sees 192.168.10.13 is in its own /24, has no ARP entry, so it broadcasts an ARP request.',
        decidedBy: { table: 'ARP cache', entry: '(miss) 192.168.10.13' },
        headers: { l2: { srcMac: '0000.0a00.0011', dstMac: 'ffff.ffff.ffff', etherType: '0x0806 ARP' }, payload: 'ARP who-has 192.168.10.13 tell 192.168.10.11' },
      },
      {
        at: 'SW1', link: 'SW1-SW2', ingress: 'Fa0/1', egress: 'Gi0/1',
        action: 'SW1 learns 0000.0a00.0011 on Fa0/1 (VLAN 10), then floods the broadcast out every VLAN 10 port and trunk. On the trunk it adds an 802.1Q tag.',
        decidedBy: { table: 'MAC table', entry: 'learned 0000.0a00.0011 → Fa0/1 vlan 10; ffff.ffff.ffff → flood' },
        headers: { l2: { srcMac: '0000.0a00.0011', dstMac: 'ffff.ffff.ffff', vlan: '10', etherType: '0x0806 ARP' }, payload: 'ARP who-has 192.168.10.13 tell 192.168.10.11' },
        changed: ['l2.vlan'],
      },
      {
        at: 'SW2', link: 'SW2-PC3', ingress: 'Gi0/1', egress: 'Fa0/1',
        action: 'SW2 learns 0000.0a00.0011 on Gi0/1, removes the tag and floods out its VLAN 10 access port Fa0/1.',
        decidedBy: { table: 'MAC table', entry: 'learned 0000.0a00.0011 → Gi0/1 vlan 10; broadcast → flood' },
        headers: { l2: { srcMac: '0000.0a00.0011', dstMac: 'ffff.ffff.ffff', etherType: '0x0806 ARP' }, payload: 'ARP who-has 192.168.10.13 tell 192.168.10.11' },
        changed: ['l2.vlan'],
      },
      {
        at: 'PC3',
        action: 'PC3 owns 192.168.10.13: it caches PC1\'s MAC and prepares a unicast ARP reply.',
        decidedBy: { table: 'ARP cache', entry: 'added 192.168.10.11 → 0000.0a00.0011' },
        headers: { l2: { srcMac: '0000.0a00.0011', dstMac: 'ffff.ffff.ffff', etherType: '0x0806 ARP' }, payload: 'ARP who-has 192.168.10.13 tell 192.168.10.11' },
      },
    ],
  });
  await stream('Step through the hops on the right. Watch which fields change on the trunk. ');
  await call('show_diagram', {
    title: 'ARP exchange',
    mermaid: 'sequenceDiagram\n  participant PC1\n  participant SW1\n  participant SW2\n  participant PC3\n  PC1->>SW1: ARP request (broadcast)\n  SW1->>SW2: flood, tagged VLAN 10\n  SW2->>PC3: flood, untagged\n  PC3-->>PC1: ARP reply (unicast)',
  });
  await call('focus_tab', { tab: 'topology' });
  await call('ask_question', {
    prompt: 'PC3 now sends the **ARP reply**. Predict the frame as it leaves **SW2 Gi0/1**: src MAC, dst MAC, VLAN tag. Does SW2 flood it or forward it? Why?',
    kind: 'free',
    hint: 'What did SW2 learn when the request passed through?',
  });
  await call('record_understanding', {
    concepts: [{ id: 'arp-resolution', name: 'ARP resolution', status: 'shaky', evidence: 'Mock: not yet tested', prereqs: ['ethernet-framing'] }],
  });
  await stream('Your prediction is pinned under the pane. Think out loud in your answer.');
}
