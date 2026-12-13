### The idea
IPv6 has no broadcast. Instead there are a few address types, and you can recognise each from its first digits.

### The types
| Type | Starts with | Like IPv4… | Notes |
|---|---|---|---|
| **Global unicast** | `2000::/3` (2 or 3) | Public address | Routable on the Internet |
| **Unique local** | `fc00::/7` (in practice `fd`) | Private (RFC 1918) | Not routed on the Internet |
| **Link-local** | `fe80::/10` | 169.254 (sort of) | Every IPv6 interface has one; never leaves the link; used by NDP and routing protocols |
| **Multicast** | `ff00::/8` | Multicast/broadcast | One-to-many |
| Anycast (v1.1 only) | (looks like unicast) | – | Same address on several devices; traffic goes to the nearest |
| Loopback | `::1` | 127.0.0.1 | |
| Unspecified | `::` | 0.0.0.0 | |

### Multicast groups to know
| Address | Who listens |
|---|---|
| `ff02::1` | All nodes on the link |
| `ff02::2` | All routers on the link |
| `ff02::5` / `ff02::6` | OSPFv3 routers / DR and BDR |
| `ff02::1:2` | DHCPv6 servers and relays |
| `ff02::1:ffXX:XXXX` | **Solicited-node**: built from the last 24 bits of a unicast address; used to replace ARP |

Example solicited-node: for `2001:db8::12:3456:789a`, the last 24 bits are `56:789a` → `ff02::1:ff56:789a`.

### Link-local in use
Routers send RAs from their link-local, so a host's **default gateway is an fe80:: address**. Routing protocols (OSPFv3) use link-locals for neighbours and next hops, so a transit link needs no global address. A static route with a link-local next hop must also name the exit interface (link-locals are only unique per link).

### On IOS
- `ipv6 enable`: turns on IPv6 and creates **only a link-local** address.
- `ipv6 address 2001:db8:1:1::1/64`: adds a global address (the link-local is created too).
- `show ipv6 interface brief`: each interface with its link-local and global addresses.
- `show ipv6 interface g0/0`: addresses plus the multicast groups joined (ff02::1, ff02::1:ffXX:XXXX…).


### Why it works this way
IPv6 has no broadcast. Instead, every job that IPv4 did with broadcast uses a specific multicast group, so only devices that care receive it: all nodes (ff02::1), all routers (ff02::2), OSPF routers (ff02::5 and ff02::6), and the solicited-node group that replaces ARP. Address types are recognised from the first bits, so a router or host can tell from the prefix alone how far a packet may travel. Link-local (fe80::/10) never leaves the link, which is exactly what routing protocols and neighbour discovery need: they work even before any global address exists. Global unicast (2000::/3) is routable on the internet, and unique local (fc00::/7) is the private-address equivalent.

Every IPv6 interface always has a link-local address, which is why routers use link-local addresses as next hops in the routing table.

### Worked example: classify each address on R1
```
R1# show ipv6 interface brief
GigabitEthernet0/0     [up/up]
    FE80::1
    2001:DB8:10:1::1
GigabitEthernet0/1     [up/up]
    FE80::1
    FD00:1:2::1
```

- `FE80::1` is link-local. It can be the same on both interfaces because it only has meaning on its own link.
- `2001:DB8:10:1::1` is global unicast (starts with 2). The 2001:db8::/32 range is reserved for documentation, so you see it in labs and books.
- `FD00:1:2::1` is unique local: private, not routed on the internet.
- R1 also joins ff02::1, ff02::2 and the solicited-node group ff02::1:ff00:1 for each address ending in ::1, so neighbours can find it without a broadcast.

### Also on the exam
- **Unique local (ULA)** fc00::/7 (in practice fd00::/8): private addresses, like RFC 1918, not routed on the Internet.
- Multicast you must know: ff02::1 all nodes, ff02::2 all routers, **ff02::5 / ff02::6** OSPFv3 routers / DR-BDR, ff02::a EIGRP, ff02::1:ffXX:XXXX **solicited-node** (used by NDP).
- **NDP** replaces ARP: **NS/NA** (neighbour solicitation/advertisement) resolve MACs; **RS/RA** find routers. **DAD** sends an NS for its own address before using it, to catch duplicates.

> Exam traps: link-local is `fe80`, not `fd`. `fd` is unique local. An interface normally has several IPv6 addresses at once (link-local + global).
