### The idea
IP gets a packet to the right **host**. **TCP or UDP** (layer 4) gets the data to the right **application** on that host, using **port numbers**.

### The layers (TCP/IP model)
| Layer | Name | Unit | Example |
|---|---|---|---|
| 5–7 | Application | data | HTTPS, DNS, SSH |
| 4 | Transport | segment (TCP) / datagram (UDP) | TCP, UDP |
| 3 | Internet / network | packet | IPv4, IPv6 |
| 2 | Data link | frame | Ethernet |
| 1 | Physical | bits | cables, radio |

### TCP vs UDP
| | TCP | UDP |
|---|---|---|
| Setup | Three-way handshake: **SYN, SYN-ACK, ACK** | None |
| Reliable? | Yes: sequence numbers, acks, resends | No |
| Flow control | **Window** size | None |
| Overhead | Higher | Lower |
| Used by | HTTPS, SSH, Telnet, FTP, SMTP | DNS, DHCP, TFTP, SNMP, syslog, NTP, voice/video |

Voice uses UDP because a resent packet would arrive too late to be useful.

### Ports
A client uses a random high **source** port; the **destination** is the server's well-known port. Replies swap them.

| Port | Service |
|---|---|
| TCP 20/21 | FTP |
| TCP 22 | SSH (and SCP/SFTP) |
| TCP 23 | Telnet |
| TCP 25 | SMTP |
| UDP/TCP 53 | DNS |
| UDP 67/68 | DHCP server/client |
| UDP 69 | TFTP |
| TCP 80 / 443 | HTTP / HTTPS |
| UDP 123 | NTP |
| UDP 161/162 | SNMP / traps |
| UDP 514 | Syslog |

IP protocol numbers to know: **1** ICMP, **6** TCP, **17** UDP, **50** ESP, **89** OSPF.


### Why it works this way
IP delivers packets on a best-effort basis: they can be lost, duplicated or arrive out of order. Applications need different things from that. A file download needs every byte, in order, so TCP adds sequence numbers, acknowledgements, retransmission and flow control (the window), at the cost of a handshake and extra headers. A voice call would rather lose a packet than wait for it to be resent, so it uses UDP, which adds only ports and a checksum.

Ports exist because one host runs many conversations at once. The pair of addresses and ports on both ends (the socket pair) tells the host which application each segment belongs to. Servers listen on well-known ports so clients know where to knock; clients pick a random high port so each conversation is unique.

### Worked example: opening a web page
PC1 (10.1.1.10) opens https://10.2.2.2.

1. PC1 picks source port 51514 and sends **SYN** to 10.2.2.2 port 443, with its starting sequence number.
2. The server replies **SYN-ACK**: its own sequence number, and ACK = PC1's number + 1.
3. PC1 sends **ACK**. The connection is open after three segments.
4. Data flows. If the server sends 3 segments and one is lost, PC1 acknowledges only up to the gap, and the server resends the missing one.
5. Either side ends with **FIN**, answered with ACK (four segments in total for a clean close). **RST** aborts at once.

If PC1 sends a SYN to a port where nothing listens, the server answers with RST: the host is up but the service is not. If nothing comes back at all, a firewall or ACL is likely dropping the SYN.

### Also on the exam
- Layers in one line: **L1** bits on the wire, **L2** frames and MACs, **L3** packets and IP addresses, **L4** segments and ports (TCP/UDP), then the application.
- The PC picks a random **ephemeral source port** (49152-65535 on most systems) for each connection; the server listens on the well-known port.
- **OSI model**: 1 physical, 2 data link, 3 network, 4 transport, 5 session, 6 presentation, 7 application. TCP/IP merges 5-7 into one application layer. **Encapsulation**: each layer adds its header on the way down; the receiver removes them on the way up.
- TCP flags: **SYN** opens, **FIN** closes politely (four messages: FIN, ACK, FIN, ACK), **RST** aborts (a host answers SYN with RST when nothing listens on that port; a firewall that drops gives no answer at all). Sequence numbers count bytes: seq 1000 + 500 bytes → ACK **1500** (the next byte expected). Lost data is resent when no ACK arrives. The **window** lets the sender send several segments before an ACK; a busy receiver advertises a smaller window (flow control).
- Headers: TCP at least **20** bytes, UDP **8** (ports, length, checksum). UDP leaves recovery to the application (TFTP has its own acks). The IPv4 **Protocol** field says what is inside (1 ICMP, 6 TCP, 17 UDP).
- A **socket** = IP + port; each connection uses its own source port, so many tabs to one server stay apart. Ranges: **0-1023** well-known, 1024-49151 registered, **49152-65535** ephemeral. Also: HTTP **80**, SMTP **25**, FTP **20/21**.

> Exam traps: DNS is normally UDP 53 but uses TCP 53 for large answers. In an ACL, the port goes after the address it belongs to (`eq 443` after the destination).
