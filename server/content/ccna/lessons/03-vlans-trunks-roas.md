# 3. VLANs, access ports, 802.1Q trunks, native VLAN, router-on-a-stick
Topology: ccna-reference (L2 view). Scenario: the PC1 -> SRV1 ping again, tag by tag.
Concepts: vlan-segmentation, access-port, 8021q-tagging, native-vlan, router-on-a-stick

## Probe
- Where exactly is the 802.1Q tag added and removed on the PC1 -> R1 path?
- What does R1 G0/0.10 need in its config to accept VLAN 10 frames?

## Worked example
1. PC1 sends untagged. SW1 Fa0/1 is access VLAN 10, so the frame belongs to VLAN 10 internally.
2. SW1 Gi0/2 trunk: adds 4-byte tag, VID 10 (TPID 0x8100). Native VLAN 999, so only native would go untagged.
3. R1 G0/0.10 has encapsulation dot1Q 10: strips tag, routes. Out G0/0.20 with tag 20.
4. SW1 forwards VLAN 20 out Gi0/1 tagged 20; SW2 untags on Fa0/2.
IOS: switchport mode access / switchport access vlan 10; switchport mode trunk / switchport trunk native vlan 999 / switchport trunk allowed vlan 10,20,99; interface g0/0.10 / encapsulation dot1Q 10 / ip address 192.168.10.1 255.255.255.0.
Show: show interfaces trunk, show vlan brief.

## Predict checkpoints
- Frame on SW1-SW2 trunk carrying PC2 -> SRV1 traffic: tag?
- Same frame if VLAN 20 were the native VLAN.

## Misconceptions to hunt
- Hosts tag frames.
- The native VLAN is "VLAN 1, always untagged everywhere".
- Trunks carry all VLANs regardless of allowed list.

## Faded practice
- PC3 -> PC2: learner draws the tag at every link.

## Fault ideas
- VLAN 20 missing from SW1-SW2 allowed list: PC2 -> SRV1 fails, PC1 -> PC3 works.
- Native VLAN mismatch (SW1 999, SW2 1): CDP %NATIVE_VLAN_MISMATCH, traffic leaks between VLANs.
- R1 G0/0.20 has encapsulation dot1Q 30.

## Facts to drill
- 802.1Q tag 4 bytes, VID 12 bits (1-4094 usable), PCP 3 bits.
- DTP modes: dynamic auto + dynamic auto = access.
