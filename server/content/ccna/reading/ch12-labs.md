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

### Why a fixed method beats guessing
Broken labs feel random, but every fault sits at one layer and one hop. Guessing jumps between devices and changes things that were fine, often adding a second fault. A fixed method narrows the problem with each test: first find where reachability stops (ping and traceroute from the user's side), then go to that device and check the layers in order (interface, address, route, filter). Each check either clears a layer or shows the fault. You stop as soon as one test fails and fix only that, then test again end to end, because one lab can hide two faults.

### Worked example: PC1 cannot reach SRV1
1. **Where does it stop?** From PC1: `ping 192.168.10.1` works, `ping 192.168.30.50` fails. `traceroute 192.168.30.50` shows hop 1 (192.168.10.1), then stars. So R1 has the packet and the problem is at R1 or beyond.
2. **R1's table.** `show ip route 192.168.30.0` on R1 shows a route via 10.0.13.2. Good. `ping 10.0.13.2` works, so the link to R3 is fine.
3. **R3.** `show ip interface brief` on R3: eth3 192.168.30.1 is up. `ping 192.168.30.50` from R3 works, so SRV1 is fine.
4. **Return path.** `show ip route 192.168.10.0` on R3: "% Network not in table". The request reached SRV1, but R3 cannot send the reply back. Found it.
5. **Why is the route missing?** R3 runs OSPF. `show ip ospf neighbor` shows R1 and R2 FULL, so the route should come from R1. On R1, `show ip ospf interface brief` lists eth1 and eth2 but not eth3: the PC1 LAN is not in OSPF.
6. **Fix and verify.** On R1 add `network 192.168.10.0 0.0.0.255 area 0` (and make eth3 passive). On R3 the route appears as `O 192.168.10.0/24`. Ping from PC1 to SRV1 works. Run traceroute once more to confirm the expected path.

### Follow the packet, device by device

Every network problem is a packet that stopped somewhere. Find the device where it stopped and the reason that device had, and you have found the fault. Each kind of device asks the same few questions, always in the same order.

**A PC (or any host) sending**

1. Is the destination in my subnet (my IP and my mask)? Yes: the next hop is the destination itself. No: the next hop is my default gateway.
2. Do I know the next hop's MAC (ARP cache)? No: broadcast an ARP request and hold the packet until the reply comes.
3. Build the frame: source MAC is mine, destination MAC is the next hop's. The IP header carries the real source and the final destination.

**A switch** (it reads only the Ethernet frame)

1. Which VLAN is the frame in? Access port: the port's VLAN. Trunk: the 802.1Q tag, or the native VLAN if the frame is untagged.
2. May it come in? The port must be up and STP forwarding, the VLAN must exist and be allowed, and port security, DHCP snooping and DAI must agree.
3. Learn: the source MAC is on this port, in this VLAN.
4. Forward: broadcast or unknown destination, flood every other port in the VLAN; known destination, out that one port; known on the same port, filter it.
5. Out a trunk the tag goes on (not for the native VLAN); out an access port the frame leaves untagged.

**A router**

1. Is the frame addressed to my MAC (or broadcast)? If not, ignore it.
2. Inbound ACL on the interface it came in on.
3. Is the destination IP mine? Then the packet is for me. If not, lower the TTL by one; at 0 drop it and send ICMP Time Exceeded.
4. Routing table: the longest prefix match wins. No match and no default route: drop it and send ICMP unreachable.
5. NAT (inside to outside), then the outbound ACL on the way out.
6. ARP for the next hop: the route's next hop, or the destination itself on a connected network. IOS drops the packet that triggered the ARP: the "." in ".!!!!".
7. A new frame: source MAC is my outgoing interface, destination MAC is the next hop's.

**What changes on the way, and what does not.** MAC addresses change at every router. IP addresses stay the same end to end, unless NAT changes them. The TTL drops by one at each router. VLAN tags exist only on trunks.

**The reply is a second journey.** A ping needs the way back as well. A missing return route, missing NAT, or an ACL on the way back fails it just the same, and the walk shows that the request arrived while the reply died.

### Walk a packet in the labs

Every simulator lab has a **Walk a packet** button on the Lab tab. Pick the sender, a ping, a TCP connection or a DNS lookup, and a destination. The map then plays every step: the device, the port in and out, the table entry that decided it (route, MAC entry, ACL line), what the device learned, and the full headers with the changed fields marked.

- Keep **Start with empty ARP caches and MAC tables** ticked to see the whole story, ARP included.
- Tick **Let me predict** to fill in the TTL, MAC addresses, VLAN tag or NAT address before a step shows.
- In a broken lab the walk ends at the device that stopped the packet and says why. That is where to start fixing, and after the fix, walk again to prove it.
- If you changed a lab and want the answers below to match, press **Reset lab** first.
