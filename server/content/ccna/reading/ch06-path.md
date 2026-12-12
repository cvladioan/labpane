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

### Also on the exam
- Every Ethernet link has an **MTU** (1500 bytes by default). A packet larger than the next link's MTU is fragmented by IPv4 routers, or dropped if the **DF** (don't fragment) bit is set; the router then sends ICMP "fragmentation needed", which **PMTUD** uses to find the path MTU. IPv6 routers never fragment: they drop and tell the source (ICMPv6 Packet Too Big). Tunnels add headers, so the path MTU drops below 1500; if the ICMP replies are blocked, small packets (ping) work but big transfers stall.
- TCP starts with the **SYN, SYN-ACK, ACK** handshake; **RTT** (round-trip time) is what ping measures.
- MACs change per hop, IPs stay; TTL drops by 1 at each router.
