### The idea
**OSPFv3** is OSPF for IPv6. Same ideas (hellos, LSAs, SPF, areas, DR/BDR, cost), a few differences.

### What is different from OSPFv2
| | OSPFv2 | OSPFv3 |
|---|---|---|
| Routes | IPv4 | IPv6 |
| Enabled with | network statements or per interface | **per interface only** |
| Hello source | interface IPv4 address | interface **link-local** address |
| Next hops | neighbour's IPv4 | neighbour's **link-local** (`FE80::…`) |
| Multicast | 224.0.0.5 / .6 | `ff02::5` / `ff02::6` |
| Router ID | 32-bit | **still a 32-bit dotted number**; set it by hand if the router has no IPv4 |

### Config
```
ipv6 unicast-routing
ipv6 router ospf 1
 router-id 1.1.1.1
interface g0/0
 ipv6 ospf 1 area 0
```
Verify: `show ipv6 ospf neighbor`, `show ipv6 route ospf`.

### IPv6 static and default routes
```
ipv6 route 2001:db8:20::/48 2001:db8:0:12::2
ipv6 route ::/0 g0/1 fe80::2
```
A link-local next hop must also name the exit interface.


### Why it works this way
OSPFv3 is the same link-state engine as OSPFv2 (same packet types, areas, SPF, DR election), adapted for IPv6. The big change is that it runs on links, not on subnets. Hellos are sent from link-local addresses to ff02::5, and neighbours are identified by router ID, so two routers can be neighbours even before global addresses agree. Because of that, OSPFv3 is enabled per interface (`ipv6 ospf 1 area 0`) rather than with `network` statements.

The router ID is still a 32-bit number written like an IPv4 address. On a router with no IPv4 addresses at all, OSPFv3 cannot pick one, so you must set `router-id` by hand. And because IPv6 routing is off by default on IOS, `ipv6 unicast-routing` is the first command, otherwise the router acts only as a host.

### Worked example: enable OSPFv3 on R1
R1 has G0/0 2001:db8:10::1/64 (LAN) and G0/1 2001:db8:12::1/64 (to R2). No IPv4 addresses.

```
R1(config)# ipv6 unicast-routing
R1(config)# ipv6 router ospf 1
R1(config-rtr)# router-id 1.1.1.1
R1(config-rtr)# passive-interface g0/0
R1(config-rtr)# exit
R1(config)# interface g0/0
R1(config-if)# ipv6 ospf 1 area 0
R1(config-if)# interface g0/1
R1(config-if)# ipv6 ospf 1 area 0
R1(config-if)# end
R1# show ipv6 ospf neighbor
Neighbor ID   Pri  State     Dead Time  Interface ID  Interface
2.2.2.2       1    FULL/DR   00:00:36   4             GigabitEthernet0/1
R1# show ipv6 route ospf
O   2001:DB8:30::/64 [110/2]
     via FE80::2, GigabitEthernet0/1
```

1. Without the `router-id` line IOS prints "%OSPFv3-4-NORTRID" and the process does not start.
2. The next hop is R2's link-local address plus the exit interface, not R2's global address.

### Also on the exam
- Route codes in `show ipv6 route`: **O** intra-area, **OI** inter-area, **OE1/OE2** external type 1/2 (E2, the default, keeps the external cost fixed; E1 adds the internal cost).
- OSPFv3 runs on link-local addresses, uses ff02::5/ff02::6, and still uses a 32-bit IPv4-style router ID.
- OSPFv2 and OSPFv3 are separate processes: a dual-stack router runs both side by side.
- Route codes: **O** intra-area, **OI** inter-area, **OE1/OE2** external.
- Without `ipv6 unicast-routing` a router treats IPv6 like a host: it can have addresses, but it does not forward IPv6 packets between interfaces, and IOS refuses OSPFv3 (`% IPv6 routing not enabled`).

> Exam traps: forgetting `ipv6 unicast-routing`; forgetting the router ID on an IPv6-only router (OSPFv3 will not start); a LAN interface not enabled with `ipv6 ospf 1 area 0` is not advertised.
