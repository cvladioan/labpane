# 13. Layer 2 security
Topology: ccna-reference.
Concepts: port-security, dhcp-snooping, dynamic-arp-inspection, storm-control

## Probe
- An attacker on Fa0/5 answers DHCP faster than SRV1. What happens to PC1, and what stops it?

## Worked example
Port security (maximum, sticky, violation shutdown/restrict/protect), DHCP snooping (trusted uplinks, binding table), DAI checking ARP against the snooping bindings, storm control thresholds.
Show: show port-security interface, show ip dhcp snooping binding, show ip arp inspection.

## Misconceptions to hunt
- DHCP snooping alone stops ARP spoofing.

## Fault ideas
- Uplink not trusted for snooping: all clients lose DHCP.
- Violation shutdown after a hub is attached: err-disabled.

## Facts to drill
- Violation modes: protect (drop, no log), restrict (drop, log, counter), shutdown (err-disable).
