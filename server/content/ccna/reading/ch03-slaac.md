### The idea
IPv6 hosts can configure themselves. Routers send **Router Advertisements (RAs)** with the prefix, and hosts build their own address. This uses **NDP** (Neighbor Discovery, part of ICMPv6), which also replaces ARP.

### NDP messages
| Message (ICMPv6 type) | Purpose |
|---|---|
| Router Solicitation (RS, 133) | Host: "any routers here?" (to ff02::2) |
| Router Advertisement (RA, 134) | Router: "here is the prefix, I am a gateway" (from its link-local, to ff02::1 or unicast) |
| Neighbor Solicitation (NS, 135) | "What is your MAC?" (replaces ARP request) |
| Neighbor Advertisement (NA, 136) | "Here is my MAC" (replaces ARP reply) |

(Redirect is type 137.)

**DAD** (Duplicate Address Detection): before using a new address, the host sends an NS for its own address, from `::` to that address's solicited-node group. No NA back → address is unique.

The RA's **router lifetime** says whether the router is a default gateway: lifetime 0 = "use my prefix, but not me as a gateway". Hosts accept RAs from **every** router: two routers with different prefixes → hosts build an address from each. A rogue RA can hijack the gateway; **RA guard** on the switch blocks RAs on host ports.

### SLAAC and EUI-64
With SLAAC, the host takes the /64 prefix from the RA and makes its own 64-bit interface ID: random (most OSes, for privacy) or **EUI-64**:
1. Split the 48-bit MAC in half: `0050.56ab.cdef` → `0050.56` | `ab.cdef`.
2. Insert `fffe` in the middle: `0050:56ff:feab:cdef`.
3. **Flip the 7th bit** of the first byte: `00` → `02` (and `02` → `00`: flip, not set).
Result: `0250:56ff:feab:cdef`.

Random IDs are used for **privacy**: EUI-64 puts the MAC in the address, so the device could be tracked across networks.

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
Without `ipv6 unicast-routing` the router sends no RAs and does not route IPv6. With it, the router sends RAs on every interface with a global /64 (unless `ipv6 nd ra suppress`).

Other interface commands:
- `ipv6 address 2001:db8:acad:10::/64 eui-64`: router builds its own interface ID with EUI-64.
- `ipv6 address autoconfig`: the interface gets its address by SLAAC (router acting as a host). `ipv6 address dhcp`: DHCPv6 client.
- `ipv6 nd managed-config-flag` / `ipv6 nd other-config-flag`: set the M / O flag in RAs.

> Exam trap: a static route to a **link-local** next hop must also name the exit interface: `ipv6 route ::/0 g0/1 fe80::2`.

### Why it works this way
IPv6 was designed so a host can configure itself with no server. The router already knows the subnet prefix, so it advertises it in Router Advertisements. The host takes the /64 prefix and builds the 64-bit interface ID itself, either from its MAC (EUI-64) or randomly for privacy. Because the interface ID is always 64 bits, SLAAC only works on /64 subnets.

Before using an address, the host runs Duplicate Address Detection: it sends a Neighbor Solicitation for its own new address. If anyone answers, the address is taken. RA flags tell the host whether it should also ask a DHCPv6 server: the M flag means "get your address from DHCPv6" (stateful), the O flag means "use SLAAC for the address but get other information such as DNS from DHCPv6" (stateless DHCPv6).

### Worked example: EUI-64 from a MAC
R1 G0/0 has MAC `0050.7966.6801` and the command `ipv6 address 2001:db8:10:1::/64 eui-64`.

1. Split the MAC in half: `0050.79` | `66.6801`.
2. Insert `FFFE` in the middle: `0050:79FF:FE66:6801`.
3. Flip the 7th bit of the first byte. `00` = `00000000`; flipping bit 7 gives `00000010` = `02`.
4. Interface ID: `0250:79ff:fe66:6801`.
5. Full address: `2001:db8:10:1:250:79ff:fe66:6801/64`.

A PC on that LAN receives R1's RA with prefix 2001:db8:10:1::/64, builds its own address the same way (or randomly), runs DAD, and uses R1's link-local address as its default gateway. If the router has no `ipv6 unicast-routing`, it sends no RAs and the PCs get only link-local addresses.

### Also on the exam
- **EUI-64** flips the **U/L bit** (7th bit of the first byte) when building the interface ID from the MAC, and inserts FFFE in the middle.
- The RA carries two flags: **M** (managed: get the address from DHCPv6, stateful) and **O** (other: get DNS and other options from DHCPv6, stateless). M=0, O=0 = SLAAC only.
- Hosts often use random (privacy) interface IDs instead of EUI-64 (RFC 4941/7217).
- SLAAC needs a **/64** prefix in the RA. Hosts with only an fe80:: address are not getting usable RAs (suppressed, blocked by RA guard, wrong VLAN, no ipv6 unicast-routing).
