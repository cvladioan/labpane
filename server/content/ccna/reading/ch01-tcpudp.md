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


### Also on the exam
- Layers in one line: **L1** bits on the wire, **L2** frames and MACs, **L3** packets and IP addresses, **L4** segments and ports (TCP/UDP), then the application.
- The PC picks a random **ephemeral source port** (49152-65535 on most systems) for each connection; the server listens on the well-known port.
- **OSI model**: 1 physical, 2 data link, 3 network, 4 transport, 5 session, 6 presentation, 7 application. TCP/IP merges 5-7 into one application layer. **Encapsulation**: each layer adds its header on the way down; the receiver removes them on the way up.
- TCP flags: **SYN** opens, **FIN** closes politely (four messages: FIN, ACK, FIN, ACK), **RST** aborts (a host answers SYN with RST when nothing listens on that port; a firewall that drops gives no answer at all). Sequence numbers count bytes: seq 1000 + 500 bytes → ACK **1500** (the next byte expected). Lost data is resent when no ACK arrives. The **window** lets the sender send several segments before an ACK; a busy receiver advertises a smaller window (flow control).
- Headers: TCP at least **20** bytes, UDP **8** (ports, length, checksum). UDP leaves recovery to the application (TFTP has its own acks). The IPv4 **Protocol** field says what is inside (1 ICMP, 6 TCP, 17 UDP).
- A **socket** = IP + port; each connection uses its own source port, so many tabs to one server stay apart. Ranges: **0-1023** well-known, 1024-49151 registered, **49152-65535** ephemeral. Also: HTTP **80**, SMTP **25**, FTP **20/21**.

> Exam traps: DNS is normally UDP 53 but uses TCP 53 for large answers. In an ACL, the port goes after the address it belongs to (`eq 443` after the destination).
