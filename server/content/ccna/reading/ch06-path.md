### The idea
To troubleshoot routing, follow the packet **hop by hop**: at each router, look up the destination, pick the next hop, and check the way back too.

### What happens at each router
1. Frame arrives; router checks it is for its MAC and the FCS is fine.
2. Removes the layer 2 header.
3. Looks up the **destination IP** (longest match).
4. **TTL − 1** (drop and send *time exceeded* if it reaches 0). Recalculates the IP header checksum.
5. ARPs for the next hop if needed, builds a **new frame** (new src and dst MAC) and sends it out.

The source and destination **IP stay the same** the whole way (unless NAT). The MACs change at every hop.

### Where packets die
- No matching route and no default → drop + ICMP **destination unreachable** (ping shows `U`).
- Route points to a next hop that is down → timeout (`.`).
- The **return route** is missing on a far router → the request arrives, the reply is lost: ping times out.
- An ACL drops it.
- A routing loop: TTL runs out (traceroute shows the same routers repeating).

### Using the tools
- `ping`: does it work at all? `!` success, `.` timeout, `U` unreachable.
- `traceroute`: which hop is the last to answer? Look **at and after** that hop for the missing route.

### On the routing triangle
PC1 (192.168.10.10) → SRV1 (192.168.30.50): PC1 → R1 (gateway) → R3 → SRV1. If R3 has no route back to 192.168.10.0/24, the ping reaches SRV1 but the replies die at R3.

> Exam trap: "traceroute stops at hop 2" usually means look at hop 2's routing table (or the return path to the source).
