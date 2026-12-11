# Reference topology (reuse in every session)

```
 PC1 --Fa0/1--+                          +--Fa0/1-- PC3
              [SW1]--Gi0/1==trunk==Gi0/1--[SW2]
 PC2 --Fa0/2--+   |                      +--Fa0/2-- SRV1
                  Gi0/2 (trunk, VLANs 10,20,99)
                  |
                  G0/0 (.10/.20/.99 subinterfaces)
                [R1] G0/1 ---10.0.12.0/30--- G0/0 [R2] G0/1 ---198.51.100.0/30--- [ISP] --- Internet (WEB 203.0.113.80)
```

VLANs: 10 USERS 192.168.10.0/24, 20 SERVERS 192.168.20.0/24, 99 MGMT 192.168.99.0/24, native VLAN 999 (unused).

| Device | Interface | IP | MAC |
|---|---|---|---|
| PC1 | eth0 (VLAN 10, SW1 Fa0/1) | 192.168.10.11/24 gw .1 | 0000.0a00.0011 |
| PC2 | eth0 (VLAN 20, SW1 Fa0/2) | 192.168.20.12/24 gw .1 | 0000.0a00.0012 |
| PC3 | eth0 (VLAN 10, SW2 Fa0/1) | 192.168.10.13/24 gw .1 | 0000.0a00.0013 |
| SRV1 | eth0 (VLAN 20, SW2 Fa0/2) | 192.168.20.50/24 gw .1 | 0000.0a00.0050 |
| R1 | G0/0.10 | 192.168.10.1/24 | 0000.0c00.1100 |
| R1 | G0/0.20 | 192.168.20.1/24 | 0000.0c00.1100 |
| R1 | G0/0.99 | 192.168.99.1/24 | 0000.0c00.1100 |
| R1 | G0/1 | 10.0.12.1/30 | 0000.0c00.1101 |
| R2 | G0/0 | 10.0.12.2/30 | 0000.0c00.2200 |
| R2 | G0/1 (to ISP) | 198.51.100.2/30 | 0000.0c00.2201 |
| ISP | G0/0 | 198.51.100.1/30 | 0000.0c00.9900 |
| SW1 / SW2 | SVI VLAN 99 | 192.168.99.11 / .12 | |

R1 and R2 run single-area OSPF (area 0) on 10.0.12.0/30 and the user subnets; R2 originates a default route to ISP and does PAT for 192.168.0.0/16 to 198.51.100.2.
SW1 and SW2 also have a second link Gi0/3–Gi0/3 (trunk) for redundancy, so STP has a loop to break. SW1 is STP root for VLAN 10, SW2 for VLAN 20. For HSRP/VRRP topics, add R3 as a second gateway on the user VLANs (virtual IP .254).

Picture: `/data/ccna/topology.png` (source `topology.svg`).

Extend it (add IPv6 2001:db8:10::/64 etc., an AP, an IP phone, a second area) when a topic needs it, but keep existing names and numbers.
