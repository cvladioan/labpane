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

### Why it works this way
Each VLAN is a separate subnet, and a host only sends traffic for another subnet to its default gateway. So something with an interface (and an IP address) in each VLAN has to route between them. Router-on-a-stick does it with one router port and one subinterface per VLAN: the trunk carries tagged frames up, the router routes them and sends them back down with the other VLAN's tag. It is simple and cheap, but all inter-VLAN traffic shares one link twice.

A Layer 3 switch does the same job in hardware with SVIs (`interface vlan 10`), one per VLAN, so traffic is routed inside the switch at full speed. The SVI is only up/up when the VLAN exists and at least one port in that VLAN is up, which is a common reason an SVI stays down.

### Worked example: configure ROAS for two VLANs
R1 G0/0 connects to SW1 Gi0/1. VLAN 10 is 192.168.10.0/24, VLAN 20 is 192.168.20.0/24.

```
R1(config)# interface g0/0
R1(config-if)# no shutdown
R1(config-if)# interface g0/0.10
R1(config-subif)# encapsulation dot1Q 10
R1(config-subif)# ip address 192.168.10.1 255.255.255.0
R1(config-subif)# interface g0/0.20
R1(config-subif)# encapsulation dot1Q 20
R1(config-subif)# ip address 192.168.20.1 255.255.255.0

SW1(config)# interface gi0/1
SW1(config-if)# switchport mode trunk
```

- The physical interface needs `no shutdown`; the subinterfaces follow it.
- The subinterface number (.10) is only a label. The `encapsulation dot1Q 10` line is what matches the tag. A typo such as `dot1Q 21` on .20 makes VLAN 20 fail while the address looks right.
- Hosts in VLAN 10 use 192.168.10.1 as their gateway, hosts in VLAN 20 use 192.168.20.1.

### Also on the exam
- A **Layer 3 switch** can also run OSPF and ACLs like a router. To reach other networks it needs routes too, e.g. a default route `ip route 0.0.0.0 0.0.0.0 <router IP>`, and the router needs routes back to the VLAN subnets.
- If each PC pings its own gateway but not hosts in the other VLAN, check the PCs' default gateway settings and host firewalls (many block ping).

> Exam traps: the subinterface VLAN must match the tag (`encapsulation dot1Q 20` for VLAN 20). An SVI with no active port is up/down, not down/down.
