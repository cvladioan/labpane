### The idea
Three tools find most faults: **ping** (does it work?), **traceroute** (where does it stop?), and a **packet capture** (what exactly is on the wire?). Show commands tell you why.

### ping
Sends ICMP echo requests and waits for echo replies.
| Symbol | Meaning |
|---|---|
| `!` | Reply received |
| `.` | Timeout (no answer) |
| `U` | A router sent ICMP destination unreachable |

The first ping to a new host often shows `.!!!!`: the first packet waited for ARP.

Extended ping options on IOS (type `ping` alone for the interactive version):
- `ping 10.2.2.2 source loopback0` – send from another address, which also tests the route **back** to it.
- `ping 10.2.2.2 repeat 1000` – more packets; `size 1500 df-bit` – big packets that must not be fragmented (MTU test).

### traceroute
Sends probes with **TTL = 1, 2, 3…** Each router that decrements the TTL to 0 sends back an **ICMP time exceeded**, which reveals its address. The destination answers last (port unreachable for UDP probes, or echo reply on Windows `tracert`).
- `* * *` = no answer for that hop: lost, or a device that filters ICMP. If later hops answer, the path still works.
- Repeating hops (R1, R2, R1, R2) = **routing loop**.

### Packet capture
Use **Wireshark** on a PC, or a **SPAN** (port mirror) on the switch to copy a port's traffic to a capture PC. Read it top to bottom: Ethernet → IP → TCP/UDP → app.
```
monitor session 1 source interface gi0/5
monitor session 1 destination interface gi0/24
```
- TCP SYN with no reply → filtered or no route back.
- SYN answered by **RST** → host is reachable, nothing listens on that port.
- DNS query with no answer → DNS server or UDP 53 blocked.

### Pick the tool
| Question | Tool |
|---|---|
| Can I reach it? | ping |
| Where does it stop? | traceroute |
| Why does this router drop it? | show ip route, show access-lists, show ip interface brief |
| What exactly is sent? | capture |

> Exam trap: traceroute relies on TTL and ICMP time exceeded.

### Also on the exam
- **SPAN** copies a port's or VLAN's traffic to another port on the same switch for a capture tool. **RSPAN** carries the copy to another switch over a dedicated RSPAN VLAN. **ERSPAN** carries it over an IP network in **GRE**.
- **NetFlow** records flows (who talked to whom, ports, bytes) and exports them to a collector: traffic statistics without full captures.
- Capture filters use **BPF** syntax: `host 10.1.1.5 and port 53`. In a capture, many retransmissions and duplicate ACKs point to packet loss.
- If ping fails but traceroute reaches the last router, check that router's LAN side: the ARP entry for the host, the host's gateway/mask, host firewalls, and ACLs.
- More ping symbols: **M** = could not fragment (too big with DF set: an MTU problem). Typing `ping` alone starts the interactive extended ping. ICMP types: **8** echo request, **0** echo reply, **3** destination unreachable, **11** time exceeded. U.U.U = a router has no route (or an ACL rejected the packet): check that router's table.
- TTL arithmetic: every router subtracts 1 (sent with 128, 3 routers → arrives 125; sent with 64, arrives 60 → 4 routers). IOS/Linux traceroute sends **UDP** probes to high ports starting at TTL 1; the destination answers **port unreachable**. Windows `tracert` uses ICMP echo.
- Wireshark **display filters**: `ip.addr == 10.1.1.5`, `tcp.port == 443`. tcpdump/capture filters use **BPF**: `host 10.1.1.5 and port 53`. `show ip arp` shows the router's IP-to-MAC table; `show interfaces` shows drops and errors.
- Troubleshooting methods: **bottom-up** (cables first, then up the layers), **top-down** (start at the application), **divide and conquer** (start in the middle, e.g. ping the gateway), **follow the path** (hop by hop with traceroute and each router's tables). If traceroute reaches the server but the app fails, routing is fine: test the TCP port. If a capture shows the server replying, look at the return path (routing, NAT, firewall).
