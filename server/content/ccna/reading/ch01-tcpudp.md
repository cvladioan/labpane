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

> Exam traps: DNS is normally UDP 53 but uses TCP 53 for large answers. In an ACL, the port goes after the address it belongs to (`eq 443` after the destination).
