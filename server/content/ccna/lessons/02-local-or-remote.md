# 2. Subnetting and the "local or remote?" decision
Topology: ccna-reference. Scenario: PC1 pings SRV1 (192.168.20.50, other VLAN), warm switch tables, empty ARP caches.
Concepts: subnet-math, host-routing-decision, default-gateway, arp-for-gateway

## Probe
- PC1 is 192.168.10.11/24. Is 192.168.20.50 local? Show the AND you did.
- When PC1 sends to SRV1, whose MAC goes in the destination field?

## Worked example
1. PC1 ANDs both IPs with /24: 192.168.10.0 vs 192.168.20.0, different, so remote. Next hop = gateway 192.168.10.1.
2. PC1 ARPs for 192.168.10.1 (not for .50). R1 G0/0.10 replies with 0000.0c00.1100.
3. PC1 sends ICMP: dst MAC 0000.0c00.1100, dst IP 192.168.20.50, TTL 128.
4. R1 receives on G0/0.10, matches connected 192.168.20.0/24 on G0/0.20, decrements TTL to 127, ARPs for .50 out VLAN 20, rewrites src MAC 0000.0c00.1100, dst 0000.0a00.0050, tag 20 on the trunk.
5. SW1 -> SW2 -> SRV1 in VLAN 20.
Highlight: IPs never change, MACs change at the router, TTL drops by one.

## Predict checkpoints
- Frame on SW1-R1 trunk going in vs coming back out: tags and MACs.

## Misconceptions to hunt
- Host ARPs for the remote IP.
- Router keeps the original source MAC.
- Subnet math errors on non-/24 masks.

## Faded practice
- Change PC1 to 192.168.10.11/16 (misconfigured mask): what does PC1 do now for .20.50? (ARPs directly, fails unless proxy ARP.)
- Subnetting drills: /26, /27, /30 boundaries, hosts per subnet, broadcast address.

## Fault ideas
- PC1 wrong default gateway 192.168.10.254: local works, remote fails.
- PC1 mask /16: remote 192.168.20.50 fails, 10.0.12.2 works.

## Facts to drill
- Hosts per subnet = 2^h - 2; /30 = 2 hosts, /31 point-to-point (RFC 3021).
- Private ranges 10/8, 172.16/12, 192.168/16.
