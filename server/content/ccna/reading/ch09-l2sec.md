### The idea
Many attacks start on an access port inside the building. Switch features stop the common ones.

### Port security
Limits which and how many MACs can use a port.
```
interface fa0/1
 switchport mode access
 switchport port-security
 switchport port-security maximum 2
 switchport port-security mac-address sticky
 switchport port-security violation restrict
```
| Violation mode | Drops bad traffic | Logs/counts | Shuts the port |
|---|---|---|---|
| **protect** | Yes | No | No |
| **restrict** | Yes | Yes | No |
| **shutdown** (default) | Yes | Yes | **Yes, err-disabled** |

**Sticky** learns MACs dynamically and writes them into the running config (save it, or they are lost on reload).

### DHCP snooping
Stops **rogue DHCP servers**. Ports are **untrusted** by default: DHCP server messages (Offer/Ack) arriving on them are dropped. Mark only the uplink toward the real server as **trusted**.
```
ip dhcp snooping
ip dhcp snooping vlan 10
interface gi0/1
 ip dhcp snooping trust
```
It builds a **binding table** (MAC, IP, VLAN, port).

### Dynamic ARP Inspection (DAI)
Stops **ARP spoofing** by checking ARP messages on untrusted ports against the DHCP snooping binding table. Needs DHCP snooping first.
`ip arp inspection vlan 10`, trust the uplinks.

### Other attacks
- **MAC flooding** → port security.
- **VLAN hopping** → turn off DTP (`switchport mode access`, `nonegotiate` on trunks), unused native VLAN.
- Rogue IPv6 RAs → **RA guard**.

> Exam trap: the default violation mode is shutdown.
