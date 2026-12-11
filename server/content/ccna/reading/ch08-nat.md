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
