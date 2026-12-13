### The idea
A router forwards each packet by looking up the destination IP in its **routing table**. If several routes match, the **longest prefix** (most specific) wins.

### Reading an entry
```
O    10.1.0.0/16 [110/20] via 10.0.0.2, 00:05:12, GigabitEthernet0/1
```
| Part | Meaning |
|---|---|
| `O` | Source: OSPF (C connected, L local, S static, S* default, D EIGRP, B BGP) |
| `10.1.0.0/16` | Destination network |
| `[110/20]` | **Administrative distance / metric** |
| `via 10.0.0.2` | Next hop |
| `Gi0/1` | Exit interface |

`C` = your connected subnet, `L` = your own interface IP as a /32. Both appear by themselves when an interface with an IP is up/up.

Filter the table: `show ip route ospf` (or `static`, `connected`). `show ip route 10.5.5.5` shows the one entry used for that address.
With a default route installed, the header says `Gateway of last resort is 203.0.113.1 to network 0.0.0.0`; without one, `Gateway of last resort is not set`.

### How the router chooses
1. **Longest prefix match** first. 10.1.1.5 matches 10.0.0.0/8, 10.1.0.0/16 and 10.1.1.0/24 → the **/24** wins.
2. If two sources offer the **same prefix**, the lower **administrative distance** wins.
3. Same source and prefix → lower **metric** wins (equal metrics → load balance).
4. Nothing matches → **default route** `0.0.0.0/0`, else drop + ICMP unreachable.

### Administrative distance (lower = more trusted)
| Source | AD |
|---|---|
| Connected | 0 |
| Static | 1 |
| eBGP | 20 |
| EIGRP | 90 |
| OSPF | 110 |
| RIP | 120 |
| EIGRP external | 170 |
| iBGP | 200 |


### Why it works this way
A router forwards each packet on its own, using only the destination address and its routing table. The table can hold several routes that all contain the destination, so the router needs a strict order. Longest prefix comes first because a more specific route carries more precise information: 10.1.1.0/24 knows more about 10.1.1.5 than 10.0.0.0/8 does. Administrative distance only matters when two different sources (say OSPF and a static route) offer the same prefix; it says which source to trust. The metric only compares routes from the same source. Mixing these up is the most common routing mistake on the exam.

The table also needs an outgoing interface for every route. A route with only a next-hop IP is resolved recursively: the router looks up the next hop in its own table to find the exit interface.

### Worked example: which route wins?
```
R1# show ip route
Gateway of last resort is 10.0.12.2 to network 0.0.0.0
S*    0.0.0.0/0 [1/0] via 10.0.12.2
      10.0.0.0/8 is variably subnetted, 5 subnets, 3 masks
O        10.2.0.0/16 [110/3] via 10.0.13.2, GigabitEthernet0/2
S        10.2.2.0/24 [1/0] via 10.0.12.2
O        10.2.2.128/25 [110/2] via 10.0.13.2, GigabitEthernet0/2
C        10.0.12.0/30 is directly connected, GigabitEthernet0/1
C        10.0.13.0/30 is directly connected, GigabitEthernet0/2
```

| Destination | Matching routes | Winner | Why |
|---|---|---|---|
| 10.2.2.200 | /0, /16, /24, /25 | 10.2.2.128/25 via 10.0.13.2 | Longest prefix, even though OSPF has AD 110 |
| 10.2.2.50 | /0, /16, /24 | 10.2.2.0/24 via 10.0.12.2 | .50 is outside .128/25 |
| 10.2.9.9 | /0, /16 | 10.2.0.0/16 via 10.0.13.2 | Longest of the two |
| 8.8.8.8 | /0 | Default via 10.0.12.2 | Nothing more specific |

The `[110/3]` reads as AD 110, metric (OSPF cost) 3.

### Also on the exam
- Selection order: **longest prefix** first, then the lowest **administrative distance (AD)** between protocols, then the lowest **metric** inside one protocol. Equal metrics = **ECMP**: the router load-shares over several next hops (OSPF up to 4 by default on IOS).
- A static route is installed only if its next hop is reachable, and it stays while the next hop looks reachable, even if the path fails further away. Floating static routes and tracked objects (**IP SLA**) or **BFD** let a router react to a failed path.
- The router keeps the IP header (only the TTL drops by 1) and builds a new L2 header for the next hop, using ARP.

> Exam traps: AD only compares routes to the **same prefix**. A /24 static never loses to a /16 because of AD – they are different prefixes and the longest match wins.
