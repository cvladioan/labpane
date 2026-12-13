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

### Why it works this way
A host with no address cannot send a normal unicast, so DHCP starts with broadcasts: the client sends from 0.0.0.0 to 255.255.255.255 and the server answers. The four steps (Discover, Offer, Request, Ack) exist because there may be several servers: the client hears offers, then announces in a broadcast Request which one it accepts, so the others can take their offers back. Leases make addresses temporary, so addresses of devices that leave are reused.

DNS exists because people use names and packets need addresses. It is a distributed database: no server knows everything, but each knows where to ask next, from the root servers down to the server that owns the domain. Answers are cached for their TTL, which keeps the load low and explains why a changed record can take time to be seen.

### Worked example: a client in VLAN 20 gets an address from a central server
PC5 is in VLAN 20 (192.168.20.0/24). The DHCP server is 10.1.99.10 in the data centre. R1 is the gateway on G0/0.20.

```
R1(config)# interface g0/0.20
R1(config-subif)# ip helper-address 10.1.99.10
```

1. **Discover**: PC5 broadcasts. R1 receives it on G0/0.20, sets giaddr = 192.168.20.1 and forwards it as unicast to 10.1.99.10.
2. The server sees giaddr 192.168.20.1 and picks its 192.168.20.0/24 pool. **Offer**: it offers 192.168.20.50 with gateway 192.168.20.1 and DNS 10.1.99.53, sent back to R1, which passes it to PC5.
3. **Request**: PC5 broadcasts that it accepts that offer. R1 relays it again.
4. **Ack**: the server confirms. PC5 configures 192.168.20.50/24.
5. PC5 then resolves `intranet.lab.local` by asking 10.1.99.53 over UDP 53. The server answers from its zone with an A record.

If the helper address were on G0/0.10 by mistake, PC5's broadcasts would never leave VLAN 20 and Windows would fall back to 169.254.x.x.

### DNS on IOS and Windows
- On a PC: `ipconfig /all` shows the DNS server; `nslookup www.lab.local` asks it directly and shows which server answered. "Non-existent domain" means the server answered but has no such name; "timed out" means the query or the reply never arrived (routing or an ACL blocking UDP 53).
- On a router: `ip domain-lookup` (on by default) plus `ip name-server 10.2.2.53` lets `ping www.lab.local` work. `ip host FILES 10.2.2.90` adds a static name that needs no server. `show hosts` lists both.
- DHCP hands out the server with `dns-server` in the pool; clients pick it up at their next renewal (`ipconfig /renew`).
- An ACL that permits only web traffic to the servers silently breaks names: allow `udp ... eq domain` (53) to the DNS server too.

### Also on the exam
- DHCP uses **UDP 67** (server) and **68** (client); DNS uses **UDP 53** for queries and TCP 53 for large answers and zone transfers. ACLs must allow these.
- A DNS record has a **TTL**: how long resolvers cache it.
- A DHCP server checks an address is free (ping) before offering it; a client may ARP for it (gratuitous ARP) to detect a duplicate.
- Router as a DNS client: `ip name-server 8.8.8.8` (lookups need `ip domain-lookup`, on by default). `show ip dhcp conflict` lists addresses the server found already in use.
- Lease renewal: at half the lease time (T1) the client unicasts a **DHCPREQUEST** to its server; only if that fails does it broadcast later (T2). `ipconfig /flushdns` clears a Windows DNS cache.
- A Discover goes from **0.0.0.0** to **255.255.255.255**. With no answer, Windows picks an **APIPA** address in **169.254.0.0/16**. Windows: `ipconfig /all`, `ipconfig /release` (sends DHCPRELEASE), `ipconfig /renew`.
- Other DHCP messages: **NAK** (server refuses, e.g. wrong subnet), **DECLINE** (client found the address in use), **RELEASE** (client gives it back). With two Offers, the broadcast Request names the chosen server.
- Pool extras: `lease 7` (days; default 1), `domain-name lab.local` (option 15), `option 150 ip <tftp>` for Cisco IP phones. Options: 3 gateway, 6 DNS, 15 domain, 51 lease. `ip dhcp excluded-address` is global and must leave room in the range. `show ip dhcp pool` shows usage. A router can be a DHCP client with `ip address dhcp`.
- The router picks the pool whose network matches the receiving interface (or giaddr). Each client-facing interface or SVI needs its own `ip helper-address`; several helper lines send to several servers. The helper also forwards a few other UDP services (DNS, TFTP, NetBIOS, TACACS) by default.
- A client keeps its address while renewing; it gives up only when the lease expires.
- DNS lookup path: the PC asks its **resolver**; the resolver asks a **root** server, then the **TLD** (.com) server, then the **authoritative** server for the domain, and caches the answer for the TTL (86400 s = 1 day). **NS** records name a zone's servers; **MX** has a preference (lower first). The PC checks its **hosts file** first.
- `no ip domain-lookup` stops a router from treating a mistyped command as a host name ("Translating...").
