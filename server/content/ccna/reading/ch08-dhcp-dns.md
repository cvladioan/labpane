### The idea
**DHCP** gives hosts their IP settings automatically. **DNS** turns names into IP addresses.

### DHCP: DORA
| Step | Message | Sent as |
|---|---|---|
| D | **Discover** – "any DHCP server?" | Broadcast |
| O | **Offer** – "you can have 192.168.10.20" | Unicast or broadcast |
| R | **Request** – "I'll take it" | Broadcast (so other servers know) |
| A | **Ack** – "it's yours for 1 day" | Unicast or broadcast |

UDP ports: server **67**, client **68**. The client gets IP, mask, **default gateway**, DNS servers, lease time.

### Router as DHCP server
```
ip dhcp excluded-address 192.168.10.1 192.168.10.10
ip dhcp pool VLAN10
 network 192.168.10.0 255.255.255.0
 default-router 192.168.10.1
 dns-server 10.1.99.53
```
Check: `show ip dhcp binding`.

### DHCP relay
Broadcasts do not cross routers. If the server is in another subnet, the router interface facing the **clients** forwards them as unicast:
```
interface g0/0.10
 ip helper-address 10.1.99.10
```
The relay puts its own interface IP in **giaddr**, so the server knows which pool to use.

### DNS
The host asks its DNS server "what is the IP of www.example.com?" over **UDP 53** (TCP 53 for large answers and zone transfers).
Records: **A** (IPv4), **AAAA** (IPv6), **CNAME** (alias), **MX** (mail), **PTR** (reverse).
Test with `nslookup www.example.com`. "Works by IP, not by name" = DNS problem.

> Exam trap: the helper address goes on the client-facing interface, not on the server side.

### Also on the exam
- DHCP uses **UDP 67** (server) and **68** (client); DNS uses **UDP 53** for queries and TCP 53 for large answers and zone transfers. ACLs must allow these.
- A DNS record has a **TTL**: how long resolvers cache it.
- A DHCP server checks an address is free (ping) before offering it; a client may ARP for it (gratuitous ARP) to detect a duplicate.
- Router as a DNS client: `ip name-server 8.8.8.8` (lookups need `ip domain-lookup`, on by default). `show ip dhcp conflict` lists addresses the server found already in use.
- Lease renewal: at half the lease time (T1) the client unicasts a **DHCPREQUEST** to its server; only if that fails does it broadcast later (T2). `ipconfig /flushdns` clears a Windows DNS cache.
