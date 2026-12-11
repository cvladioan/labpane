# 9. DHCPv4 with relay, DNS
Topology: ccna-reference with SRV1 as DHCP + DNS server for VLAN 10 (R1 G0/0.10 ip helper-address 192.168.20.50).
Concepts: dhcp-dora, dhcp-relay, dns-resolution, dns-records

## Probe
- PC1 has no IP. What is in the IP header of its first packet?
- SRV1 is in another VLAN. How does PC1's broadcast reach it?

## Worked example
DORA: Discover (0.0.0.0:68 -> 255.255.255.255:67, src MAC PC1, dst ffff...), R1 relays as unicast 192.168.10.1 -> 192.168.20.50 with giaddr 192.168.10.1 (picks pool), Offer back to R1, R1 forwards to PC1, Request (broadcast), Ack. Then PC1 ARPs gateway.
DNS: PC1 asks SRV1 (UDP 53) for www.example.test A record; recursive vs iterative; TTL; A/AAAA/CNAME/MX/NS/PTR.

## Predict checkpoints
- Source and destination IPs of the relayed Discover between R1 and SRV1.

## Misconceptions to hunt
- DHCP broadcast crosses routers by itself.
- DNS uses TCP only.

## Faded practice
- Learner draws DORA as a sequence diagram from scratch.

## Fault ideas
- helper-address on the wrong subinterface; PC gets 169.254.x.x (APIPA).
- DHCP pool default-router wrong.

## Facts to drill
- DHCP UDP 67 server / 68 client; DNS UDP/TCP 53.
- APIPA 169.254.0.0/16.
