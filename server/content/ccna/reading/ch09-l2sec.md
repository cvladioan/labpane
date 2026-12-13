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

### Why it works this way
Switches trust whatever arrives on their ports, and Layer 2 protocols were designed with no authentication. Anyone plugged in can flood fake MACs until the table fills and the switch floods everything (MAC flooding), run a rogue DHCP server that hands out itself as the gateway, or send fake ARP replies to sit in the middle of a conversation. The defences add trust boundaries. Port security limits how many and which MACs a port may use. DHCP snooping marks ports as trusted (toward real servers) or untrusted (users), drops server messages on untrusted ports, and records who got which address. DAI then uses that record to drop ARP replies that lie about an IP-to-MAC mapping.

### Worked example: a rogue DHCP server
Users in VLAN 10 suddenly get addresses from 192.168.1.0/24 and cannot reach anything. Someone plugged a home router into SW1 Gi0/15.

```
SW1(config)# ip dhcp snooping
SW1(config)# ip dhcp snooping vlan 10
SW1(config)# interface gi0/24
SW1(config-if)# ip dhcp snooping trust
```

1. Gi0/24 is the uplink toward the real DHCP server (or relay). It is the only trusted port.
2. Every other port is untrusted. When the home router on Gi0/15 sends an Offer, SW1 drops it.
3. Clients now only hear the real server's Offer. `show ip dhcp snooping binding` lists MAC, IP, VLAN and port for each lease.
4. Add `ip arp inspection vlan 10` to stop ARP spoofing using those bindings, and `switchport port-security` on user ports to limit MACs.

Watch out: if you forget to trust the uplink, every Offer is dropped and nobody gets an address at all.

### Also on the exam
- **MAC flooding** fills the switch's MAC (**CAM**) table with fake source MACs, so the switch floods unknown unicast and an attacker can see it. Port security (maximum MACs) stops it.
- **DHCP starvation** sends many DISCOVERs with fake MACs to empty the pool; stop it with port security and `ip dhcp snooping limit rate`.
- **Storm control** drops broadcast, multicast or unknown unicast above a threshold: `storm-control broadcast level 5`; add `storm-control action shutdown` (err-disable) or `trap`.
- Static-IP hosts have no snooping binding, so DAI drops their ARPs unless you add an ARP ACL or a static binding.
- BPDU guard (on PortFast ports) err-disables a port that receives a BPDU.
- `show port-security interface g0/5` shows the mode, the violation count and the last source MAC; `show port-security address` lists every secure MAC.
