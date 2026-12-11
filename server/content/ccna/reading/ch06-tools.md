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

### traceroute
Sends probes with **TTL = 1, 2, 3…** Each router that decrements the TTL to 0 sends back an **ICMP time exceeded**, which reveals its address. The destination answers last (port unreachable for UDP probes, or echo reply on Windows `tracert`).
- `* * *` = no answer for that hop: lost, or a device that filters ICMP. If later hops answer, the path still works.
- Repeating hops (R1, R2, R1, R2) = **routing loop**.

### Packet capture
Use **Wireshark** on a PC, or a **SPAN** (port mirror) on the switch to copy a port's traffic to a capture PC. Read it top to bottom: Ethernet → IP → TCP/UDP → app.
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
