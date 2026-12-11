# 5. STP / Rapid PVST+
Topology: ccna-reference (L2 view). Scenario: the SW1-SW2 loop, per VLAN.
Concepts: stp-root-election, stp-port-roles, rapid-pvst, stp-topology-change, portfast-bpduguard

## Probe
- Without STP, what happens to PC1's ARP broadcast with two SW1-SW2 links?
- SW1 is root for VLAN 10. Which SW2 port blocks for VLAN 10 and why that one?

## Worked example
1. Root election: lowest bridge ID (priority + VLAN ext + MAC). SW1 priority 24586 for VLAN 10 (spanning-tree vlan 10 root primary).
2. SW2 VLAN 10: root port = lowest cost to root; both links cost 4 (1G), tie -> lowest sender BID (same), then lowest sender port ID: Gi0/1 wins, Gi0/3 alternate (discarding).
3. VLAN 20 mirror image: SW2 root, SW1 Gi0/3 alternate.
4. Link failure SW1-SW2 Gi0/1: Rapid PVST+ moves Gi0/3 alternate -> root port immediately, TCN flushes MAC tables.
Show: show spanning-tree vlan 10 (Root ID, Bridge ID, roles Root/Desg/Altn, states FWD/BLK).
Use port-state markers (edit_topology aState/bState) and badges.

## Predict checkpoints
- After Gi0/1 fails: SW2's role for Gi0/3 in VLAN 10, and what happens to SW2's MAC table.

## Misconceptions to hunt
- The root bridge blocks ports.
- Blocking port drops BPDUs (it still receives them).
- One STP instance for all VLANs in PVST+.

## Faded practice
- Learner elects root and port roles for VLAN 99 given priorities and MACs.

## Fault ideas
- BPDU guard err-disables Fa0/1 after someone plugs a switch in: show interfaces status err-disabled.
- Root moved to an access switch by a rogue priority 0.

## Facts to drill
- Default priority 32768 (+ VLAN ID); priority in steps of 4096.
- Port costs: 10M 100, 100M 19, 1G 4, 10G 2.
- RSTP roles: root, designated, alternate, backup; states discarding, learning, forwarding.
