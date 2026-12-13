### The idea
To troubleshoot routing, follow the packet **hop by hop**: at each router, look up the destination, pick the next hop, and check the way back too.

### What happens at each router
1. Frame arrives; router checks it is for its MAC and the FCS is fine.
2. Removes the layer 2 header.
3. Looks up the **destination IP** (longest match).
4. **TTL − 1** (drop and send *time exceeded* if it reaches 0). Recalculates the IP header checksum.
5. ARPs for the next hop if needed, builds a **new frame** (new src and dst MAC) and sends it out.

The source and destination **IP stay the same** the whole way (unless NAT). The MACs change at every hop. A host sending off-subnet puts the **server's IP** but the **gateway's MAC** in its frame.
IPv6 calls the TTL the **Hop Limit** and has **no header checksum** to recalculate.

### Where packets die
- No matching route and no default → drop + ICMP **destination unreachable** (ping shows `U`).
- Route points to a next hop that is down → timeout (`.`).
- The **return route** is missing on a far router → the request arrives, the reply is lost: ping times out.
- An ACL drops it.
- A routing loop: TTL runs out (traceroute shows the same routers repeating).

### Using the tools
- `ping`: does it work at all? `!` success, `.` timeout, `U` unreachable.
- `traceroute`: which hop is the last to answer? Look **at and after** that hop for the missing route. Each line is one router; the last line is the destination itself.
- Paths can be **asymmetric** (out via R2, back via R3). A traceroute from the far end shows the return path.

### On the routing triangle
PC1 (192.168.10.10) → SRV1 (192.168.30.50): PC1 → R1 (gateway) → R3 → SRV1. If R3 has no route back to 192.168.10.0/24, the ping reaches SRV1 but the replies die at R3.

> Exam trap: "traceroute stops at hop 2" usually means look at hop 2's routing table (or the return path to the source).

### Why it works this way
Every router along a path makes its own decision with its own table. No router knows the whole path, and the reply is a completely separate journey. So a ping can fail in four places: the forward path, the destination itself, the return path, or a filter. At each hop the router decrements the TTL, does a lookup, rewrites the Layer 2 header for the next link (new source and destination MAC), and sends it on. The IP addresses do not change unless NAT is involved.

That is also how traceroute works: it sends packets with TTL 1, 2, 3 and so on, and each router that drops one for TTL expiry sends back an ICMP "time exceeded", revealing itself. Where the list stops tells you roughly where the problem is, but you must remember the reply also needs a working return path.

### Worked example: ping works from R1 but not from PC1
PC1 192.168.10.10 (gateway R1) pings SRV1 192.168.30.50 behind R3. It fails. From R1, `ping 192.168.30.50` works.

1. R1's ping uses its outgoing interface address, 10.0.13.1, as the source. R3 knows 10.0.13.0/30 because it is directly connected, so the reply comes back.
2. PC1's ping has source 192.168.10.10. R3 forwards the request to SRV1, SRV1 replies to its gateway R3, and R3 needs a route to 192.168.10.0/24.
3. On R3: `show ip route 192.168.10.10` prints "% Network not in table". That is the fault: no return route.
4. Prove it from R1 with an extended ping: `ping 192.168.30.50 source 192.168.10.1`. It fails the same way as PC1's.
5. Fix: add a route on R3 (static or OSPF). Test again from PC1.

The lesson: when testing from a router, set the source to the LAN interface, or you test a different path than the users take.

### Also on the exam
- Every Ethernet link has an **MTU** (1500 bytes by default). A packet larger than the next link's MTU is fragmented by IPv4 routers, or dropped if the **DF** (don't fragment) bit is set; the router then sends ICMP "fragmentation needed", which **PMTUD** uses to find the path MTU. IPv6 routers never fragment: they drop and tell the source (ICMPv6 Packet Too Big). Tunnels add headers, so the path MTU drops below 1500; if the ICMP replies are blocked, small packets (ping) work but big transfers stall.
- TCP starts with the **SYN, SYN-ACK, ACK** handshake; **RTT** (round-trip time) is what ping measures.
- MACs change per hop, IPs stay; TTL drops by 1 at each router.
