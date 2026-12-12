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


### Also on the exam
- Standard ACLs match source only: place them close to the destination. Extended ACLs match source, destination, protocol and ports: place them close to the source.
- Common ports in ACLs: HTTP 80, **HTTPS 443**, SSH 22, DNS 53, DHCP 67/68.
- VTY lines take an ACL with `access-class 5 in` (not `access-group`).
- An inbound ACL on an Internet-facing interface also sees the **replies** to your users' sessions; `permit tcp any any established` lets TCP replies back in.
- If an applied ACL number does not exist (deleted), IOS filters nothing on that interface; remove the `ip access-group` first anyway.
- Wildcards for non-octet blocks: /20 → 0.0.15.255 (matches 16 values in the third octet).

> Exam traps: the implicit deny also drops routing protocol traffic (e.g. OSPF hellos) if you forget to permit it. DNS is UDP 53.
