### The idea
An **access control list (ACL)** is an ordered list of permit/deny rules. A router checks packets against it to filter traffic.

### How it is processed
- **Top down**, **first match wins**, then stop.
- At the end there is an invisible **deny any** (implicit deny). An ACL with only deny lines blocks everything.
- One ACL **per interface, per direction, per protocol** (in and out).

### Standard vs extended
| | Standard (1–99, 1300–1999) | Extended (100–199, 2000–2699) |
|---|---|---|
| Matches | **Source IP only** | Protocol, source, destination, ports |
| Place it | **Near the destination** | **Near the source** |

### Wildcards
0 = must match, 1 = ignore. Wildcard = inverse of the mask.
- `host 10.1.1.5` = `10.1.1.5 0.0.0.0`
- `any` = `0.0.0.0 255.255.255.255`
- `192.168.10.0 0.0.0.255` = the whole /24

### Examples
```
access-list 10 permit 192.168.10.0 0.0.0.255
interface g0/1
 ip access-group 10 out

ip access-list extended WEB
 10 permit tcp 192.168.10.0 0.0.0.255 host 10.1.99.80 eq 443
 20 deny   ip any host 10.1.99.80
 30 permit ip any any
interface g0/0
 ip access-group WEB in
```
Named ACLs let you insert lines by sequence number (`15 permit ...`) and delete single lines.

### Predicting a result
Take the packet (protocol, source, destination, port), read the lines top down, stop at the first match. No match → denied.


### Why it works this way
An ACL is a list read from the top, one line at a time, and the first line that matches decides. Nothing after it is checked. That makes ACLs fast and predictable, but order is everything: a broad permit above a specific deny makes the deny useless. Every list ends with an invisible `deny any`, so anything you did not permit is dropped. That is safe by default, but it also means a list with only deny lines blocks everything.

Standard ACLs can only look at the source address, so they must sit close to the destination, or they would block that source from everywhere else too. Extended ACLs can match protocol, source, destination and ports, so they can sit close to the source and drop unwanted traffic before it crosses the network.

### Worked example: allow web to a server, block the rest from one subnet
Goal: hosts in 192.168.10.0/24 may reach the web server 10.2.2.2 on HTTPS only. Other traffic from that subnet to 10.2.2.0/24 is blocked. Everything else is allowed. R1 G0/0 faces the 192.168.10.0/24 users.

```
R1(config)# ip access-list extended USERS-IN
R1(config-ext-nacl)# 10 permit tcp 192.168.10.0 0.0.0.255 host 10.2.2.2 eq 443
R1(config-ext-nacl)# 20 deny ip 192.168.10.0 0.0.0.255 10.2.2.0 0.0.0.255
R1(config-ext-nacl)# 30 permit ip any any
R1(config-ext-nacl)# interface g0/0
R1(config-if)# ip access-group USERS-IN in
```

| Packet from 192.168.10.5 | Matches | Result |
|---|---|---|
| TCP to 10.2.2.2:443 | line 10 | permitted |
| TCP to 10.2.2.2:22 | line 20 | denied |
| ICMP to 10.2.2.9 | line 20 | denied |
| TCP to 8.8.8.8:443 | line 30 | permitted |

Without line 30 the implicit deny would block the internet too. `show access-lists USERS-IN` shows hit counts per line, which is the fastest way to see which line is catching traffic.

### Also on the exam
- Standard ACLs match source only: place them close to the destination. Extended ACLs match source, destination, protocol and ports: place them close to the source.
- Common ports in ACLs: HTTP 80, **HTTPS 443**, SSH 22, DNS 53, DHCP 67/68.
- VTY lines take an ACL with `access-class 5 in` (not `access-group`).
- An inbound ACL on an Internet-facing interface also sees the **replies** to your users' sessions; `permit tcp any any established` lets TCP replies back in.
- If an applied ACL number does not exist (deleted), IOS filters nothing on that interface; remove the `ip access-group` first anyway.
- Wildcards for non-octet blocks: /20 → 0.0.15.255 (matches 16 values in the third octet).

> Exam traps: the implicit deny also drops routing protocol traffic (e.g. OSPF hellos) if you forget to permit it. DNS is UDP 53.
