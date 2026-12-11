# 11. ACLs
Topology: ccna-reference.
Concepts: acl-standard-extended, acl-wildcard, acl-order-implicit-deny, acl-placement

## Probe
- An ACL has permit tcp any host 192.168.20.50 eq 80 then deny ip 192.168.10.0 0.0.0.255 any. Does PC1 reach SRV1 on 443?

## Worked example
Packet-by-packet matching: top-down, first match wins, implicit deny any at the end. Standard ACLs near destination (only source), extended near source. Direction relative to the interface (in = into the router).
Show: show access-lists (hit counters), show ip interface g0/0.10.

## Predict checkpoints
- For five packets, which line matches and the counter that increments.

## Misconceptions to hunt
- Wildcard = subnet mask.
- Outbound ACLs filter router-originated traffic.

## Faded practice
- Learner writes an extended ACL: VLAN 10 may reach SRV1 only on 80/443, plus ICMP echo.

## Fault ideas
- Deny line above permit; ACL applied out instead of in; missing permit for return OSPF (proto 89) blocks adjacency.

## Facts to drill
- Standard 1-99/1300-1999, extended 100-199/2000-2699.
- Wildcard for /27 = 0.0.0.31.
