### The idea
Hosts in different VLANs need a **router** to talk. There are two common ways: **router-on-a-stick** and **SVIs** on a layer 3 switch.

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
The switch port facing the router must be a **trunk**.

### SVIs on a layer 3 switch
Each VLAN gets a virtual interface that routes inside the switch. Faster, no single link bottleneck.
```
ip routing
interface vlan 10
 ip address 192.168.10.1 255.255.255.0
```
An SVI is **up/up** only if the VLAN exists and at least one port in it (access or trunk) is up and forwarding. Without `ip routing`, the switch does not route between SVIs.

A **routed port** is a switch port with `no switchport` and an IP: used for links to routers.

### What changes per hop (PC1 VLAN 10 → PC2 VLAN 20 via ROAS)
1. PC1 → R1: dst MAC = R1, tag 10 on the trunk.
2. R1 routes: new src MAC = R1, dst MAC = PC2, tag 20. TTL − 1.
3. The **IP addresses never change**; MACs and the VLAN tag do.


### Also on the exam
- A **Layer 3 switch** routes between its SVIs in hardware after `ip routing`; it can also run OSPF, ACLs and (on some models) NAT, like a router.
- SVI state: VLAN missing → **down/down**; VLAN exists but no up port in it → **up/down**; `shutdown` → administratively down.
- Each VLAN's hosts use the SVI (or subinterface) IP as their default gateway; inter-VLAN traffic needs the hosts' ARP for that gateway.

> Exam traps: the subinterface VLAN must match the tag (`encapsulation dot1Q 20` for VLAN 20). Hosts use the subinterface or SVI IP as their gateway.
