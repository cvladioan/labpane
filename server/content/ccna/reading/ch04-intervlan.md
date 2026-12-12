### The idea
Hosts in different VLANs need a **router** to talk. There are two common ways: **router-on-a-stick** and **SVIs** on a layer 3 switch. Each VLAN's hosts use the subinterface or SVI IP as their **default gateway**.

### Router-on-a-stick (ROAS)
One router interface, connected to a switch trunk, split into **subinterfaces** (one per VLAN). Each subinterface is the gateway for its VLAN.
```
interface g0/0
 no shutdown
interface g0/0.10
 encapsulation dot1Q 10
 ip address 192.168.10.1 255.255.255.0
interface g0/0.20
 encapsulation dot1Q 20
 ip address 192.168.20.1 255.255.255.0
```
- The physical interface needs only `no shutdown` (subinterfaces follow its state); it needs no IP.
- The switch port facing the router must be a **trunk** that allows every routed VLAN.
- The native VLAN's subinterface uses `encapsulation dot1Q 99 native` (untagged frames go there).
- **Hairpinning**: traffic between two VLANs goes up the trunk to the router and back down the same link, so that link carries it twice and is shared by all VLANs. It is a bottleneck and a single point of failure.

### SVIs on a layer 3 switch
Each VLAN gets a virtual interface (**SVI**) that routes inside the switch in hardware. Faster, no single-link bottleneck.
```
ip routing
interface vlan 10
 ip address 192.168.10.1 255.255.255.0
 no shutdown
```
Without `ip routing`, the switch does not route between SVIs.

**SVI state:**
- **up/up** only if the VLAN exists, at least one access or trunk port carrying that VLAN is up and STP-forwarding, and the SVI is not shut.
- VLAN missing from the VLAN database → **down/down**.
- VLAN exists but no active port in it → **up/down** (autostate).
- `shutdown` on the SVI → **administratively down**.

### Routed ports
A **routed port** is a switch port with `no switchport` and an IP: it belongs to no VLAN and acts like a router interface (used for links to routers). The `switchport` command turns it back into a layer 2 port and removes its IP configuration.

### What changes per hop (PC1 VLAN 10 → PC2 VLAN 20 via ROAS)
1. PC1 → R1: dst MAC = R1, tag 10 on the trunk.
2. R1 routes: new src MAC = R1, dst MAC = PC2, tag 20. TTL − 1.
3. The **IP addresses never change**; MACs and the VLAN tag do.

### Also on the exam
- A **Layer 3 switch** can also run OSPF and ACLs like a router. To reach other networks it needs routes too, e.g. a default route `ip route 0.0.0.0 0.0.0.0 <router IP>`, and the router needs routes back to the VLAN subnets.
- If each PC pings its own gateway but not hosts in the other VLAN, check the PCs' default gateway settings and host firewalls (many block ping).

> Exam traps: the subinterface VLAN must match the tag (`encapsulation dot1Q 20` for VLAN 20). An SVI with no active port is up/down, not down/down.
