# 6. Routing table, static/default/floating routes, L2 rewrite at every hop
Topology: ccna-reference. Scenario: PC1 -> 10.0.12.2 and PC1 -> WEB 203.0.113.80 (before NAT details).
Concepts: longest-prefix-match, administrative-distance, static-default-route, floating-static, l2-rewrite-per-hop

## Probe
- R1 has 0.0.0.0/0 via OSPF and 203.0.113.0/24 static. Which does it use for 203.0.113.80 and why?
- What changes in the frame and packet between R1 G0/1 and R2 G0/0?

## Worked example
1. R1 show ip route: C/L for connected, O*E2 0.0.0.0/0 via 10.0.12.2. Longest prefix wins; AD only breaks ties between sources for the same prefix.
2. PC1 -> WEB hop by hop: PC1->R1 (dst MAC R1 G0/0), R1 -> R2 (src 0000.0c00.1101, dst 0000.0c00.2200, TTL-1), R2 -> ISP (src 0000.0c00.2201, dst 0000.0c00.9900, TTL-1). IPs unchanged until NAT (lesson 10).
3. Floating static: on R1 `ip route 0.0.0.0 0.0.0.0 <backup next hop> 250` only appears when the AD 110 route vanishes.

## Predict checkpoints
- TTL and MACs on R2-ISP.
- Which route R2 uses for 192.168.10.11.

## Misconceptions to hunt
- Lowest AD beats longer prefix.
- Router rewrites destination IP.

## Faded practice
- Read a show ip route and predict the next hop for five destinations.

## Fault ideas
- Static route with wrong next hop on R2 for 192.168.20.0/24: return traffic fails one way.
- Missing default on R1 (OSPF default-information originate removed).

## Facts to drill
- AD: connected 0, static 1, eBGP 20, EIGRP 90, OSPF 110, RIP 120, iBGP 200.
- Route codes C, L, S, O, O IA, O E2, *.
