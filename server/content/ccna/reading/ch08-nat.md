### The idea
Private addresses (10/8, 172.16/12, 192.168/16) cannot be used on the Internet. **NAT** on the edge router swaps the private source address for a public one on the way out, and swaps it back on replies.

### The four names
| Term | Meaning | Example |
|---|---|---|
| **Inside local** | Inside host's real (private) address | 192.168.10.11 |
| **Inside global** | The public address it appears as | 203.0.113.5 |
| Outside local | Outside host as seen from inside | 8.8.8.8 |
| **Outside global** | Outside host's real address | 8.8.8.8 |

"Inside/outside" = which side the host is on. "Local/global" = which side's view.

### Three types
- **Static NAT**: one private ↔ one public, permanent. For servers reachable from the Internet.
  `ip nat inside source static 192.168.30.50 203.0.113.10`
- **Dynamic NAT**: private hosts take a public address from a pool, one at a time.
- **PAT (overload)**: thousands of hosts share **one** public IP, told apart by port numbers. What home routers do.
```
access-list 1 permit 192.168.0.0 0.0.255.255
ip nat inside source list 1 interface g0/1 overload
interface g0/0
 ip nat inside
interface g0/1
 ip nat outside
```

### Verify
`show ip nat translations`, `show ip nat statistics`, clear with `clear ip nat translation *`.

### Most common fault
Forgetting `ip nat inside` / `ip nat outside` on the interfaces, or an ACL that does not match the inside hosts → nothing gets translated.

> Exam trap: PAT = "overload".

### Why it works this way
There are not enough public IPv4 addresses for every device, so private ranges (RFC 1918) are used inside and are not routed on the internet. NAT rewrites the source address when traffic leaves, so replies come back to a public address the router owns, and the router reverses the change using its translation table. PAT goes further: many inside hosts share one public address, and the router tells the conversations apart by the source port, rewriting the port too when two hosts happen to use the same one.

The table is the key to everything. Inside-to-outside traffic creates the entry; outside-to-inside traffic can only come in if an entry already exists. That is why outside users cannot start connections to inside hosts unless you add a static entry (port forwarding).

### Worked example: read a PAT table
R1 G0/1 (outside) is 203.0.113.5. The config is `ip nat inside source list 1 interface g0/1 overload`.

```
R1# show ip nat translations
Pro  Inside global       Inside local        Outside local      Outside global
tcp  203.0.113.5:51000   10.1.1.10:51000     8.8.8.8:443        8.8.8.8:443
tcp  203.0.113.5:51001   10.1.1.11:51000     8.8.8.8:443        8.8.8.8:443
udp  203.0.113.5:49152   10.1.1.12:49152     1.1.1.1:53         1.1.1.1:53
```

1. Inside local is the private address and port the PC really uses. Inside global is what the internet sees.
2. PC .10 and PC .11 both picked source port 51000. PAT kept 51000 for .10 and changed .11 to 51001 so the replies can be told apart.
3. A reply from 8.8.8.8:443 to 203.0.113.5:51001 matches row 2, so R1 rewrites the destination to 10.1.1.11:51000.
4. Outside local equals outside global here because NAT does not change the outside host.

If the table stays empty while users complain, check `ip nat inside` and `ip nat outside` on the right interfaces and that ACL 1 matches 10.1.1.0/24.

### Also on the exam
- Pool syntax: `ip nat pool PUB 203.0.113.10 203.0.113.20 netmask 255.255.255.0`, then `ip nat inside source list 1 pool PUB` (add `overload` for PAT). PAT on the interface: `ip nat inside source list 1 interface g0/1 overload`.
- **Static PAT** (port forwarding) publishes one inside server: `ip nat inside source static tcp 10.1.1.80 443 203.0.113.2 443`.
- When a dynamic pool is exhausted, new hosts are not translated and their traffic is dropped.
- NAT breaks protocols that carry IPs inside the payload (FTP, SIP) unless the router has an **ALG**, and it breaks IPsec **AH**. IPv6 removes the need for NAT.
