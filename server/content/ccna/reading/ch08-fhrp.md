### The idea
Hosts have **one** default gateway. If that router fails, they are cut off, even if a second router is right there. A **First Hop Redundancy Protocol** lets two routers share a **virtual IP** (and virtual MAC) that hosts use as their gateway.

### HSRP (Cisco)
- Roles: **active** (forwards) and **standby** (waits).
- Highest **priority** (default 100) wins; tie → highest IP.
- **Pre-emption is off by default**: a router with higher priority that comes back later does **not** take over unless you configure `preempt`.
- Virtual MAC: `0000.0c07.acXX` (v1, XX = group), `0000.0c9f.fXXX` (v2).
```
interface g0/0
 standby 1 ip 192.168.10.1
 standby 1 priority 110
 standby 1 preempt
```
**Tracking**: lower the priority if the uplink fails, so the other router takes over:
`standby 1 track 1 decrement 30` (with `track 1 interface g0/1 line-protocol`).

### VRRP (open standard)
- Roles: **master** and **backup**.
- Pre-emption is **on** by default.
- The virtual IP can be a real router's IP: that router is the **owner** (priority 255).
- Virtual MAC `0000.5e00.01XX`.

### GLBP (Cisco)
One virtual IP, but **load balances** across several routers by answering ARP with different virtual MACs.

Check: `show standby brief`, `show vrrp brief`.


### Also on the exam
- Config: HSRP `standby 10 ip 192.168.10.254`, `standby 10 priority 110`, `standby 10 preempt`. VRRP (classic IOS) `vrrp 5 ip 10.1.5.254`; IOS XE uses `vrrp 5 address-family ipv4`.
- HSRP v1 virtual MAC **0000.0c07.acXX** (XX = group in hex), v2 0000.0c9f.fXXX; VRRP 0000.5e00.01XX.
- **GLBP** (Cisco) load-balances: the **AVG** hands out different virtual MACs (one per forwarder) to different hosts, all for one virtual IP.
- HSRP **version 2** (`standby version 2`) allows groups 0-4095, uses multicast 224.0.0.102 and supports IPv6; v1 uses 224.0.0.2.
- If both routers show **Active** for one group, they are not hearing each other's hellos (wrong VLAN, link down, or group/version mismatch).

> Exam traps: hosts use the **virtual** IP as gateway, never the routers' real IPs. HSRP needs `preempt` to fail back.
