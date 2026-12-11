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

`C` = your connected subnet, `L` = your own interface IP as a /32.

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
| iBGP | 200 |

> Exam traps: AD only compares routes to the **same prefix**. A /24 static never loses to a /16 because of AD – they are different prefixes and the longest match wins.
