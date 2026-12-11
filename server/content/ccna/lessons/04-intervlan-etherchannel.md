# 4. Inter-VLAN with SVIs vs ROAS; EtherChannel / LACP
Topology: ccna-reference, then ccna-etherchannel.
Concepts: svi-routing, l3-switch, etherchannel-lacp, etherchannel-load-balancing

## Probe
- Compare: R1 router-on-a-stick vs SW1 as an L3 switch with SVIs. How does the frame path change for PC1 -> PC2?
- Two links between SW1 and SW2: why does one block, and what changes with EtherChannel?

## Worked example
1. With SVIs on SW1 (ip routing, interface vlan 10/20), PC1 -> PC2 never leaves SW1: hairpin through the trunk disappears. Gateway MAC = SVI MAC.
2. EtherChannel: Gi0/1 + Gi0/3 -> Po1, channel-group 1 mode active (LACP) both sides. STP sees one link, both members forward. Hashing by src-dst MAC/IP picks a member per flow.
Show: show etherchannel summary (flags P = bundled, SU = L2 in use), show spanning-tree (Po1 as one port).

## Predict checkpoints
- PC1 -> PC2 with SVIs: number of hops, which MACs.
- Which LACP mode pairs form a channel? (active/active, active/passive; passive/passive does not.)

## Misconceptions to hunt
- EtherChannel doubles a single flow's speed.
- on mode negotiates.

## Faded practice
- Learner writes the SVI config for VLAN 10/20 and predicts show ip route on SW1.

## Fault ideas
- One side mode on, other side active: suspended (s) members.
- Mismatched allowed VLANs on members: member does not bundle.

## Facts to drill
- LACP 802.3ad, modes active/passive; PAgP Cisco, desirable/auto.
- Up to 8 active members (LACP can hold 16, 8 standby).
