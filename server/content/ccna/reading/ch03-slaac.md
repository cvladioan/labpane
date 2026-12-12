### The idea
IPv6 hosts can configure themselves. Routers send **Router Advertisements (RAs)** with the prefix, and hosts build their own address. This uses **NDP** (Neighbor Discovery, part of ICMPv6), which also replaces ARP.

### NDP messages
| Message | Purpose |
|---|---|
| Router Solicitation (RS) | Host: "any routers here?" (to ff02::2) |
| Router Advertisement (RA) | Router: "here is the prefix, I am a gateway" |
| Neighbor Solicitation (NS) | "What is your MAC?" (replaces ARP request) |
| Neighbor Advertisement (NA) | "Here is my MAC" (replaces ARP reply) |

**DAD** (Duplicate Address Detection): before using a new address, the host sends an NS for its own address. No answer → address is unique.

### SLAAC and EUI-64
With SLAAC, the host takes the /64 prefix from the RA and makes its own 64-bit interface ID: random (most OSes, for privacy) or **EUI-64**:
1. Split the 48-bit MAC in half: `0050.56ab.cdef` → `0050.56` | `ab.cdef`.
2. Insert `fffe` in the middle: `0050:56ff:feab:cdef`.
3. **Flip the 7th bit** of the first byte: `00` → `02`.
Result: `0250:56ff:feab:cdef`.

### RA flags: who gives what
| Method | Address from | DNS from |
|---|---|---|
| SLAAC only | RA prefix | RA (RDNSS) |
| Stateless DHCPv6 (O flag = 1) | RA prefix (SLAAC) | DHCPv6 |
| Stateful DHCPv6 (M flag = 1) | DHCPv6 server | DHCPv6 |

The default gateway always comes from the RA (the router's link-local address).

### Router config
```
ipv6 unicast-routing
interface g0/0
 ipv6 address 2001:db8:acad:10::1/64
ipv6 route ::/0 2001:db8:0:12::2
```
Without `ipv6 unicast-routing` the router sends no RAs and does not route IPv6.

> Exam trap: a static route to a **link-local** next hop must also name the exit interface: `ipv6 route ::/0 g0/1 fe80::2`.

### Also on the exam
- **EUI-64** flips the **U/L bit** (7th bit of the first byte) when building the interface ID from the MAC, and inserts FFFE in the middle.
- The RA carries two flags: **M** (managed: get the address from DHCPv6, stateful) and **O** (other: get DNS and other options from DHCPv6, stateless). M=0, O=0 = SLAAC only.
- Hosts often use random (privacy) interface IDs instead of EUI-64 (RFC 4941/7217).
