### The idea
A **static route** is a route you type by hand. Simple, predictable, but it does not adapt if the network changes (unless you build a backup).

### Syntax
```
ip route <network> <mask> <next-hop IP | exit interface>
ip route 192.168.30.0 255.255.255.0 10.0.13.2
```
- **Next hop IP**: the most common. The next hop must be reachable (a connected or routed subnet), otherwise the route is not installed.
- **Exit interface**: fine on point-to-point links; on Ethernet prefer next hop (or both).
- **Both** (`ip route 10.2.0.0 255.255.0.0 g0/1 10.0.12.2`) is called a **fully specified** route.

### Special static routes
| Type | Example | Use |
|---|---|---|
| **Default route** | `ip route 0.0.0.0 0.0.0.0 203.0.113.1` | "Everything else goes to the ISP" (S* in the table) |
| **Host route** | `ip route 10.9.9.9 255.255.255.255 10.0.12.2` | One single address (/32) |
| **Floating static** | `ip route 0.0.0.0 0.0.0.0 10.0.13.2 200` | Backup: AD 200 is worse than OSPF (110), so it appears only if the OSPF route disappears |

IPv6 (IOS needs `ipv6 unicast-routing` first) uses prefix length instead of a mask:
- `ipv6 route 2001:db8:20::/48 2001:db8:0:12::2` (network), `ipv6 route ::/0 2001:db8:0:12::2` (default).
- A **link-local** next hop is only unique on its link, so add the exit interface: `ipv6 route ::/0 g0/1 fe80::2`.

In the lab (FRR) masks are written as prefix lengths too: `ip route 192.168.30.0/24 10.0.13.2`, `ipv6 route 2001:db8:30::/64 2001:db8:13::2`. FRR needs no `ipv6 unicast-routing`.

### On the routing triangle
R1 reaches R3's LAN 192.168.30.0/24 directly via 10.0.13.2. Add a floating backup via R2 with AD 200:
```
ip route 192.168.30.0 255.255.255.0 10.0.13.2
ip route 192.168.30.0 255.255.255.0 10.0.12.2 200
```
Shut the R1–R3 link and the backup appears in `show ip route`.

### Remember the return path
The far router also needs a route **back**. A ping fails if only one direction is routed.

> Exam trap: a floating static needs an AD **higher** than the main route.

### Also on the exam
- A static route to an **exit interface only** on Ethernet makes the router ARP for every destination and rely on the next router answering with **proxy ARP**; give a next hop (or both).
- A static route is only installed if its next hop is reachable (recursive lookup).
- **IP SLA** with `track` can remove a static route when a probe fails, so a floating backup takes over.
