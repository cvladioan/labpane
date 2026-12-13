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

### Why it works this way
A static route is a fact you type in: "to reach this network, send to that next hop". It never changes by itself, which makes it predictable and cheap, but also blind. If the next router dies while the link stays up, the static route stays in the table and traffic is lost. That is why static routes suit small or stub networks (one way out) and backups, while dynamic protocols suit anything with several paths.

The floating static route uses AD to make a backup. Give it an AD higher than the primary route's source. While the primary exists, the floating route is hidden; when the primary disappears from the table, the backup is installed. Every static route also needs a matching route in the other direction, because routing is decided separately at every hop and for every direction.

### Worked example: connect two sites with statics only
R1 LAN 192.168.10.0/24, R3 LAN 192.168.30.0/24, linked by 10.0.13.0/30 (R1 .1, R3 .2). There is also a slower path through R2 (R1 10.0.12.1 ↔ R2 10.0.12.2, R2 10.0.23.1 ↔ R3 10.0.23.2).

```
R1(config)# ip route 192.168.30.0 255.255.255.0 10.0.13.2
R1(config)# ip route 192.168.30.0 255.255.255.0 10.0.12.2 200
R3(config)# ip route 192.168.10.0 255.255.255.0 10.0.13.1
R3(config)# ip route 192.168.10.0 255.255.255.0 10.0.23.1 200
R2(config)# ip route 192.168.10.0 255.255.255.0 10.0.12.1
R2(config)# ip route 192.168.30.0 255.255.255.0 10.0.23.2
```

1. Normal day: R1 and R3 use the direct link (AD 1). The AD 200 routes are not in the table.
2. The R1–R3 link goes down. The connected route for 10.0.13.0/30 vanishes, so the next hop 10.0.13.2 is unreachable and the AD 1 route is removed. The AD 200 routes through R2 are installed.
3. R2 needs routes to both LANs or it drops the traffic. That is the step people forget.

### Also on the exam
- A static route to an **exit interface only** on Ethernet makes the router ARP for every destination and rely on the next router answering with **proxy ARP**; give a next hop (or both).
- A static route is only installed if its next hop is reachable (recursive lookup).
- **IP SLA** with `track` can remove a static route when a probe fails, so a floating backup takes over.
