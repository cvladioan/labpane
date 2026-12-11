### How to use this module
Break-fix labs: the routing lab is given to you with something broken. Find the fault and fix it as fast as you can. This is the skill the job (and the exam's lab-style questions) really tests.

### A method that always works
1. **Define the problem**: what exactly fails? (PC1 → SRV1 ping fails. Does the reverse fail too?)
2. **Test layer by layer, from the source**:
   - Interfaces up/up and the right IPs? `show ip interface brief`
   - Neighbours up? `show ip ospf neighbor`
   - Routes there, in both directions? `show ip route`
   - Anything filtering? `show access-lists`
3. **Find the first hop that is wrong**: `traceroute` shows where the path stops.
4. **Change one thing**, then **test again**.
5. **Confirm end to end** with ping (both directions if possible).

### The lab, as a reminder
| Device | Links |
|---|---|
| R1 | eth1 10.0.12.1 (to R2), eth2 10.0.13.1 (to R3), eth3 192.168.10.1/24 (PC1 LAN) |
| R2 | eth1 10.0.12.2 (to R1), eth2 10.0.23.1 (to R3), lo 2.2.2.2 |
| R3 | eth1 10.0.23.2 (to R2), eth2 10.0.13.2 (to R1), eth3 192.168.30.1/24 (SRV1 LAN) |
| PC1 | 192.168.10.10, gateway 192.168.10.1 |
| SRV1 | 192.168.30.50, gateway 192.168.30.1 |

### Typical faults
Interface shut, wrong IP or mask, missing or wrong static route, missing return route, a bad next hop, an OSPF network not advertised, a passive interface on a router link.
