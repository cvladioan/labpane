# 1. Ethernet, MAC learning, flooding, ARP
Topology: ccna-reference. Scenario: PC1 pings PC3 (same VLAN 10), all MAC tables and ARP caches empty.
Concepts: ethernet-frame, mac-learning, unknown-unicast-flooding, broadcast-domain, arp-resolution

## Probe
- PC1 wants to ping 192.168.10.13. What is the very first frame PC1 sends, and why that one?
- SW1 has an empty MAC table and receives a frame. What does it do with the source MAC? With the destination?

## Worked example (show fully the first time)
1. PC1: 192.168.10.13 is in 192.168.10.0/24, so local. ARP cache miss, so broadcast ARP request: src 0000.0a00.0011, dst ffff.ffff.ffff, EtherType 0x0806.
2. SW1: learns 0000.0a00.0011 on Fa0/1 VLAN 10. Broadcast, so flood out all VLAN 10 ports except ingress: Gi0/1 and Gi0/3 (both tagged 10; SW1 is root for VLAN 10 so both are designated) and Gi0/2 (tagged 10, R1 gets it too). SW2 Gi0/3 is alternate/discarding for VLAN 10, so SW2 drops the copy arriving there.
3. SW2: learns 0000.0a00.0011 on Gi0/1, untags, floods Fa0/1 to PC3.
4. PC3: target IP is its own, caches 192.168.10.11 -> 0000.0a00.0011, sends unicast ARP reply.
5. SW2 learns 0000.0a00.0013 on Fa0/1, dst 0000.0a00.0011 is known (Gi0/1), forwards, no flood. SW1 same, out Fa0/1.
6. PC1 caches PC3, sends ICMP echo: src/dst MAC = PC1/PC3, IP 192.168.10.11 -> .13, TTL 64 (Linux) / 128 (Windows); unchanged end to end since nothing routes.
Table updates to show: MAC table add on SW1/SW2 at each hop, ARP cache add on PC3 then PC1.

## Predict checkpoints
- ARP reply leaving SW2 Gi0/1: dst MAC, VLAN tag, flood or forward?
- ICMP echo at SW1 Gi0/1: which MACs, is TTL different from at PC1?

## Misconceptions to hunt
- Switch learns from destination MAC (it learns from source).
- The ARP reply is broadcast (it is unicast).
- TTL changes at switches.
- PC1 ARPs for the gateway (only for remote destinations).

## Faded practice
- PC3 pings PC1 now (tables warm): learner builds every hop.
- PC2 pings SRV1 (VLAN 20), empty tables: learner builds every hop, including which trunk ports flood.

## Fault ideas
- PC3 access port in VLAN 20 by mistake: ARP request never reaches PC3; show mac address-table shows PC3 in VLAN 20.
- Duplicate IP on PC2 set to .13: ARP replies from two MACs.

## Facts to drill
- Broadcast MAC ffff.ffff.ffff; ARP EtherType 0x0806, IPv4 0x0800.
- Default MAC aging 300 s on Cisco switches; default ARP timeout 4 h on IOS routers.
