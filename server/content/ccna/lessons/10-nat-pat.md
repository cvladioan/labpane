# 10. NAT/PAT
Topology: ccna-reference. Scenario: PC1 opens http://203.0.113.80 through R2's PAT, both directions.
Concepts: nat-terminology, pat-overload, nat-translation-table, static-nat

## Probe
- Name the four NAT address types for PC1's packet leaving R2.
- How does R2 know which inside host a returning packet belongs to?

## Worked example
1. PC1 192.168.10.11:51000 -> 203.0.113.80:80 (TCP SYN). Unchanged through R1.
2. R2: inside G0/0, outside G0/1. Matches ACL permit 192.168.0.0 0.0.255.255, overload on G0/1: src becomes 198.51.100.2:51000 (or another port if taken). Entry: inside local 192.168.10.11:51000, inside global 198.51.100.2:51000, outside local = outside global 203.0.113.80:80. TTL -1, MACs rewritten.
3. Reply 203.0.113.80:80 -> 198.51.100.2:51000: R2 looks up NAT table, rewrites dst to 192.168.10.11:51000, routes to R1.
Show: show ip nat translations, show ip nat statistics.
Table updates: NAT table add at R2.

## Predict checkpoints
- Reply packet leaving R2 G0/0: all four addresses/ports.

## Misconceptions to hunt
- NAT happens on R1.
- Outside global is R2's address.

## Faded practice
- Static NAT for SRV1 (192.168.20.50 <-> 198.51.100.3): inbound connection walk.

## Fault ideas
- ip nat inside/outside swapped on R2 interfaces.
- NAT ACL only permits 192.168.10.0/24: VLAN 20 cannot browse.

## Facts to drill
- Inside local / inside global / outside local / outside global definitions.
