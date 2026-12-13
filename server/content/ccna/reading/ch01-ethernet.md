### The idea
On a LAN, data travels inside **Ethernet frames**. A frame is an envelope: the outside says who it is for and who sent it, and the inside carries the real data (usually an IP packet).

### The frame, in wire order

| Field | Size | What it is for |
|---|---|---|
| Preamble + SFD | 8 bytes | Wakes up and syncs the receiver ("a frame starts now"). Not counted in frame size. |
| **Destination MAC** | 6 bytes | Who the frame is for. Comes first so a switch can decide fast. |
| **Source MAC** | 6 bytes | Who sent it. Switches learn from this. |
| **EtherType** | 2 bytes | What is inside: 0x0800 = IPv4, 0x86DD = IPv6, 0x0806 = ARP. |
| Payload | 46–1500 bytes | The packet. Padded up to 46 if smaller. |
| **FCS** | 4 bytes | A checksum (CRC). The receiver recalculates it; if it does not match, the frame is dropped. |

Memory hook: **"To, From, Type, Data, Check."** Minimum frame 64 bytes, maximum 1518 (1522 with an 802.1Q tag). Frames under 64 bytes are **runts** and are dropped. The largest payload, 1500 bytes, is the **MTU**.

### MAC addresses
- 48 bits = **6 bytes** = 12 hex digits: Cisco style `0000.0a00.0011`, or `00:00:0a:00:00:11`.
- First 24 bits = **OUI** (the vendor), last 24 bits = the NIC's own number.
- `ffff.ffff.ffff` = **broadcast** (everyone in the VLAN).
- If the lowest bit of the first byte is 1 it is **multicast** (e.g. `0100.5e..` for IPv4 multicast: `0100.5e00.0005` is 224.0.0.5, OSPF hellos; `3333..` for IPv6, `3333.0000.0001` = all nodes ff02::1).
- Broadcast and multicast are only ever **destinations**. A source MAC with the group bit set is invalid.

### Which MAC goes in the frame?
- Destination on **my subnet** → the destination host's own MAC.
- Destination on **another subnet** → the **default gateway's** MAC; the IP destination stays the far host.
- A **switch** forwards the frame unchanged (it only adds or removes an 802.1Q tag on trunks). A **router** builds a new frame at every hop.

### On the map
PC1 sends an ARP request to find PC3. The frame on the PC1–SW1 link is:
`Dst ffff.ffff.ffff · Src PC1's MAC · EtherType 0x0806 (ARP) · ARP payload · FCS`.


### Why it works this way
Ethernet only moves frames between devices on one link or one switched LAN. Everything in the frame exists for that job. The preamble lets the receiver lock on to the bit timing. The destination MAC comes first so a switch can start deciding where to send the frame before the rest arrives. The type field says which protocol is inside (0x0800 IPv4, 0x86DD IPv6, 0x0806 ARP) so the receiver hands the payload to the right software. The FCS at the end lets the receiver throw away a damaged frame; Ethernet does not resend it, so recovery is left to TCP or the application.

MAC addresses are burned in at the factory and are flat: the first half names the vendor (OUI), the second half is a serial number. Nothing in a MAC says where the device is, which is why MACs work only locally and IP addresses are needed to cross routers.

### Worked example: one frame, read field by field
PC1 (MAC 0050.7966.6801) sends an IPv4 packet to its gateway R1 (MAC 0c1a.2b3c.4d01).

| Field | Value | Why |
|---|---|---|
| Preamble + SFD | 7 + 1 bytes | Timing; not counted in the frame size |
| Destination MAC | 0c1a.2b3c.4d01 | The next device on this link: the gateway |
| Source MAC | 0050.7966.6801 | PC1's own NIC |
| Type | 0x0800 | IPv4 inside |
| Payload | 46 to 1500 bytes | The IP packet; padded up to 46 if smaller |
| FCS | 4 bytes | CRC to detect damage |

So the smallest frame is 64 bytes (6 + 6 + 2 + 46 + 4) and the largest normal frame is 1518 bytes (1522 with an 802.1Q tag). If R1 sees a bad FCS, it silently drops the frame and adds one to the CRC counter in `show interfaces`.

### Also on the exam
- **Frame fields in order**: preamble + SFD, destination MAC, source MAC, (802.1Q tag), Type/Length, data (46-1500 bytes), **FCS** (a CRC over the frame; a bad FCS means the frame is dropped and counted as a CRC error).
- The **I/G bit** (lowest bit of the first byte) says unicast (0) or group (1). The **U/L bit** next to it says universally or locally administered. The first 3 bytes are the **OUI** (vendor).
- An **802.1Q tag** is 4 bytes inserted after the source MAC: **TPID 0x8100**, then **PCP** (3-bit priority, used by QoS), **DEI** (1 bit, drop eligible) and the 12-bit **VLAN ID**.
- Old hubs and half duplex share one collision domain and use **CSMA/CD** (listen, send, back off after a collision). Switches with full duplex have no collisions.
- A switch never changes the IP header or the TTL; a router rewrites the L2 header and decrements the TTL at each hop.
- Sizes: MAC 6 bytes each, EtherType 2, FCS 4, payload at least **46** (padded) and at most 1500. Frames under 64 bytes are **runts**; frames over the maximum are **giants** unless **jumbo frames** (payload up to ~9000) are enabled on every device in the path.
- Reading a MAC: the first 6 hex digits are the OUI (`0050.56c0.0008` → `005056`). In the first byte, the lowest bit is I/G (odd = group, e.g. 0x01, 0x03, 0x33) and the next bit is U/L (0x02 = locally administered, common for VMs). Formats: `0011.2233.4455` = `00:11:22:33:44:55` = `00-11-22-33-44-55`.
- IPv4 multicast MACs are **0100.5e** + the low 23 bits of the group (224.0.0.5 → `0100.5e00.0005`); IPv6 uses **3333** + the low 32 bits.
- The 802.1Q tag goes after the source MAC and before the EtherType; the VLAN ID is 12 bits (1-4094 usable). A switch adding a tag recalculates the FCS.
- **Collision domains**: a hub is one; each switch port is its own. **Broadcast domains**: one per VLAN; a router separates them (one per router interface). CSMA/CD after a collision sends a jam signal and waits a random back-off. A **duplex mismatch** shows late collisions on the half side and CRC errors/runts on the full side.
- The same source MAC appearing on two ports in quick succession (MAC flapping) points to a loop or a duplicated MAC.

> Exam traps: the **destination** comes before the source; the preamble is not part of the 64-byte minimum; a router rewrites both MACs at every hop, but the IP addresses stay the same.
