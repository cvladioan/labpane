// A scripted tutor turn for UI work and demos without calling Claude (LABPANE_MOCK=1).
// It calls the real tool handlers, so the pane behaves exactly as with the live tutor.

type ToolDef = { name: string; handler: (args: any, extra: unknown) => Promise<any> };

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

const ARP = 'ARP who-has 192.168.10.13 tell 192.168.10.11';

export async function runMockTurn(tools: ToolDef[], userText: string, say: (t: string) => void, signal?: AbortSignal) {
  const sleep = async (ms: number) => {
    if (signal?.aborted) throw new Error('Stopped');
    await pause(ms);
  };
  const call = async (name: string, args: any) => {
    const t = tools.find((x) => x.name === name)!;
    const res = await t.handler(args, undefined);
    if (res.isError) throw new Error(res.content[0].text);
    await sleep(250);
  };
  const stream = async (text: string) => {
    for (const word of text.split(/(?<= )/)) {
      say(word);
      await sleep(12);
    }
  };

  const prac = /^\[practice(-help)? ([^\]]+)\]/.exec(userText);
  if (prac && !prac[1]) {
    const right = userText.length > 60;
    await call('grade_practice', { itemId: prac[2], correct: right, feedback: right ? 'Covers the key points.' : 'Too short: say what changes and why.' });
    await stream(right ? '(Mock tutor.) Good, that covers it. Press **Next** for the next item.' : '(Mock tutor.) Not yet. Which header does the switch actually look at?');
    return;
  }
  if (prac) {
    await stream(`(Mock tutor.) Let's look at ${prac[2]} together. Which part of the explanation surprised you?`);
    return;
  }

  if (userText.startsWith('[prediction]')) {
    await stream('(Mock tutor.) Look at the field you missed. What did SW2 learn about 0000.0a00.0011 when the request came in on Gi0/1?');
    return;
  }

  if (userText.startsWith('Prove it teach-back')) {
    await stream('(Mock tutor.) Why does that happen at layer 2 and not layer 3? ');
    await call('prove_it_result', { passed: true, feedback: '(Mock tutor.) Sound explanations; you named the mechanism, not just the result.' });
    await stream('Good. Recorded as passed. Next: the incidents, then the re-check in two weeks.');
    return;
  }

  if (/whiteboard/i.test(userText)) {
    await call('whiteboard', {
      title: 'How a switch learns MAC addresses',
      steps: [
        { say: 'Here is one switch, SW1, with three PCs on ports 1, 2 and 3.', draw: [
          { kind: 'node', x: 500, y: 120, device: 'switch', label: 'SW1' },
          { kind: 'node', x: 200, y: 430, device: 'pc', label: 'PC1  aaaa' },
          { kind: 'node', x: 500, y: 430, device: 'pc', label: 'PC2  bbbb' },
          { kind: 'node', x: 800, y: 430, device: 'pc', label: 'PC3  cccc' },
          { kind: 'line', x1: 470, y1: 150, x2: 220, y2: 395 },
          { kind: 'line', x1: 500, y1: 160, x2: 500, y2: 390 },
          { kind: 'line', x1: 530, y1: 150, x2: 780, y2: 395 },
          { kind: 'text', x: 395, y: 200, text: 'Gi0/1', size: 16 },
          { kind: 'text', x: 510, y: 215, text: 'Gi0/2', size: 16 },
          { kind: 'text', x: 570, y: 200, text: 'Gi0/3', size: 16 },
        ] },
        { say: 'The MAC table starts empty. The switch knows nothing yet.', draw: [
          { kind: 'box', x: 690, y: 30, w: 280, h: 150, label: 'MAC table', color: 'blue' },
        ] },
        { say: 'PC1 sends a frame to PC2. It arrives on Gi0/1 with source MAC aaaa.', draw: [
          { kind: 'arrow', x1: 175, y1: 370, x2: 400, y2: 160, label: 'src aaaa  dst bbbb', color: 'orange' },
        ] },
        { say: 'The switch learns from the SOURCE address: aaaa lives on Gi0/1.', draw: [
          { kind: 'text', x: 720, y: 110, text: 'aaaa -> Gi0/1', size: 20, color: 'green' },
          { kind: 'highlight', x: 705, y: 85, w: 220, h: 36 },
        ] },
        { say: 'bbbb is not in the table yet, so the switch floods the frame out every other port in the VLAN.', draw: [
          { kind: 'arrow', x1: 540, y1: 250, x2: 540, y2: 380, label: 'flood', color: 'red', dashed: true },
          { kind: 'arrow', x1: 600, y1: 160, x2: 830, y2: 370, label: 'flood', color: 'red', dashed: true },
        ] },
        { say: 'Exam trap: a switch never learns from the destination MAC. Only replies teach it where bbbb lives.', draw: [
          { kind: 'text', x: 60, y: 560, text: 'Learn: source MAC.  Forward: destination MAC.', size: 24, color: 'purple' },
        ] },
      ],
    });
    await stream('(Mock tutor.) Step through the **Board** on the right. When you are done: which address does the switch learn from?');
    return;
  }

  if (/\blab\b/i.test(userText)) {
    await stream('(Mock tutor.) Time to do it for real. ');
    await call('deploy_lab', { lab: 'ccna-routing', node: 'R1', task: 'Make PC1 ping SRV1 (192.168.30.50) using static routes on R1 and R3.' });
    await stream('Your lab is up in the **Lab** tab. Start on R1: which route is missing for 192.168.30.0/24? Check with `show ip route` first.');
    return;
  }

  if (/review|quiz/i.test(userText)) {
    // Sam waits until the learner has answered once (see the prompt): the first quiz turn has one question only.
    await stream('(Mock tutor.) Quick review, mixed. ');
    await call('ask_question', {
      prompt: 'A switch receives a frame whose destination MAC is not in its MAC table. What does it do?',
      kind: 'mcq',
      options: ['Drops it', 'Floods it out all ports in that VLAN except the one it came in on', 'Sends it to the default gateway', 'Sends an ARP request'],
      hints: ['Think about what the switch does NOT know.', 'Unknown unicast is treated like a broadcast.', 'It is the same thing it does with ffff.ffff.ffff.'],
    });
    await stream('Pick one and tell me why.');
    return;
  }

  if (/fault/i.test(userText)) {
    await call('show_topology', {});
    await call('set_view', { view: 'l2' });
    await call('start_fault', {
      symptom: 'PC2 cannot ping SRV1. PC1 can ping PC3.',
      answer: { nodes: ['SW1', 'SW2'], links: ['SW1-SW2'], explanation: 'VLAN 20 is missing from the allowed list on the SW1-SW2 trunk.' },
    });
    await call('set_device_output', {
      outputs: [{
        device: 'SW1', command: 'show interfaces trunk',
        output: 'Port        Mode         Encapsulation  Status        Native vlan\nGi0/1       on           802.1q         trunking      999\nGi0/2       on           802.1q         trunking      999\n\nPort        Vlans allowed on trunk\nGi0/1       10,99\nGi0/2       10,20,99',
      }],
    });
    await stream('(Mock tutor.) Here is a broken lab. Ask me for any show command, and click SW1 to see the one I already ran. Where do you start, and why there?');
    return;
  }

  if (/^[A-D]\) |My reasoning:/.test(userText)) {
    // An answer to the pinned question: correct it, then Sam joins with a misconception to catch.
    await call('clear_question', {}).catch(() => {});
    try {
      await call('classmate_says', { kind: 'mistake', text: 'So when the switch floods, it sends the frame back out the port it came in on too, right?' });
    } catch {
      /* the learner turned Sam off */
    }
    await stream('(Mock tutor.) Right idea: an unknown destination is flooded within the VLAN. Now, is Sam right about the port it came in on? Tell Sam why or why not.');
    return;
  }

  await stream(`(Mock tutor: you said "${userText.slice(0, 60)}".) Let's walk a ping on the reference lab. `);
  await call('show_topology', {});
  await call('set_view', { view: 'l2' });
  await call('edit_topology', { updateLinks: [{ id: 'SW1-SW2-b', aState: 'designated', bState: 'alternate' }] });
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
    initialTables: [
      { device: 'SW1', table: 'MAC table', rows: [] },
      { device: 'SW2', table: 'MAC table', rows: [] },
      { device: 'PC1', table: 'ARP cache', rows: [] },
      { device: 'PC3', table: 'ARP cache', rows: [] },
    ],
    hops: [
      {
        at: 'PC1', link: 'PC1-SW1', egress: 'eth0',
        action: 'PC1 sees 192.168.10.13 is in its own /24, has no ARP entry, so it broadcasts an ARP request.',
        decidedBy: { table: 'ARP cache', entry: '(miss) 192.168.10.13' },
        headers: { l2: { srcMac: '0000.0a00.0011', dstMac: 'ffff.ffff.ffff', etherType: '0x0806 ARP' }, payload: ARP },
      },
      {
        at: 'SW1', link: 'SW1-SW2', ingress: 'Fa0/1', egress: 'Gi0/1',
        action: 'SW1 learns 0000.0a00.0011 on Fa0/1 (VLAN 10), then floods the broadcast out every VLAN 10 port and trunk. On the trunk it adds an 802.1Q tag.',
        decidedBy: { table: 'MAC table', entry: 'ffff.ffff.ffff → flood VLAN 10' },
        headers: { l2: { srcMac: '0000.0a00.0011', dstMac: 'ffff.ffff.ffff', vlan: '10', etherType: '0x0806 ARP' }, payload: ARP },
        tableUpdates: [{ device: 'SW1', table: 'MAC table', entry: '10  0000.0a00.0011  DYNAMIC  Fa0/1', op: 'add' }],
      },
      {
        at: 'SW2', link: 'SW2-PC3', ingress: 'Gi0/1', egress: 'Fa0/1',
        action: 'SW2 learns 0000.0a00.0011 on Gi0/1, removes the tag and floods out its VLAN 10 access port Fa0/1.',
        decidedBy: { table: 'MAC table', entry: 'ffff.ffff.ffff → flood VLAN 10' },
        headers: { l2: { srcMac: '0000.0a00.0011', dstMac: 'ffff.ffff.ffff', etherType: '0x0806 ARP' }, payload: ARP },
        tableUpdates: [{ device: 'SW2', table: 'MAC table', entry: '10  0000.0a00.0011  DYNAMIC  Gi0/1', op: 'add' }],
        predict: ['l2.srcMac', 'l2.dstMac', 'l2.vlan'],
      },
      {
        at: 'PC3',
        action: "PC3 owns 192.168.10.13: it caches PC1's MAC and prepares a unicast ARP reply.",
        decidedBy: { table: 'ARP cache', entry: 'added 192.168.10.11 → 0000.0a00.0011' },
        headers: { l2: { srcMac: '0000.0a00.0011', dstMac: 'ffff.ffff.ffff', etherType: '0x0806 ARP' }, payload: ARP },
        tableUpdates: [{ device: 'PC3', table: 'ARP cache', entry: '192.168.10.11  0000.0a00.0011', op: 'add' }],
      },
    ],
  });
  await call('set_device_output', {
    outputs: [{
      device: 'SW1', command: 'show spanning-tree vlan 10',
      output: 'VLAN0010\n  Spanning tree enabled protocol rstp\n  Root ID    Priority    24586\n             This bridge is the root\n\nInterface        Role Sts Cost      Prio.Nbr Type\n---------------- ---- --- --------- -------- ----\nFa0/1            Desg FWD 19        128.1    P2p Edge\nGi0/1            Desg FWD 4         128.25   P2p\nGi0/2            Desg FWD 4         128.26   P2p\nGi0/3            Desg FWD 4         128.27   P2p',
    }],
  });
  await stream('Step through the hops on the right. Hop 3 is yours: fill in the frame as it leaves SW2 before it is revealed. ');
  await call('show_diagram', {
    title: 'ARP exchange',
    mermaid: 'sequenceDiagram\n  participant PC1\n  participant SW1\n  participant SW2\n  participant PC3\n  PC1->>SW1: ARP request (broadcast)\n  SW1->>SW2: flood, tagged VLAN 10\n  SW2->>PC3: flood, untagged\n  PC3-->>PC1: ARP reply (unicast)',
    messageHops: [1, 2, 3, 0],
  });
  await call('focus_tab', { tab: 'topology' });
  await call('ask_question', {
    prompt: 'Predict hop 3 in the inspector: the frame as it leaves **SW2 Fa0/1**. Is it tagged?',
    kind: 'free',
    hints: ['What kind of port is Fa0/1?', 'Access ports send frames untagged.'],
  });
  await call('record_understanding', {
    concepts: [
      { id: 'mac-learning', name: 'MAC learning', status: 'solid', kind: 'model', evidence: 'Mock: explained learning from source MAC', prereqs: ['ethernet-frame'] },
      { id: 'arp-resolution', name: 'ARP resolution', status: 'shaky', kind: 'procedure', evidence: 'Mock: not yet tested', prereqs: ['ethernet-frame'] },
      { id: 'ethernet-frame', name: 'Ethernet frame', status: 'solid', kind: 'fact', evidence: 'Mock' },
    ],
  });
  await call('grade_recall', { grades: [{ conceptId: 'mac-learning', grade: 'good' }, { conceptId: 'ethernet-frame', grade: 'again' }] });
  await stream('Think out loud in your answer.');
}
