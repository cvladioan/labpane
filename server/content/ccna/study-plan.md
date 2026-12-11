# Study plan (about 10 weeks, adjust to pace)

Each line = one Teach session goal, followed by a Practice session on the same material. Always frame as "walk the packet".

1. Ethernet frame, MAC learning, flooding, ARP: PC1 pings PC3 in the same VLAN, empty tables. (Foundations, even though v2.0 dropped MAC aging as an objective.)
2. Subnetting and the "local or remote?" decision: PC1 pings SRV1; host routing decision, ARP for gateway. (1.3)
3. VLANs, access ports, 802.1Q trunks, native VLAN, router-on-a-stick: the same ping, tag by tag. (2.1, 2.2)
4. Inter-VLAN with SVIs/L3 switch vs ROAS; EtherChannel/LACP. (2.1)
5. STP/Rapid PVST+: election, roles, a link failure and the resulting topology change. (2.5)
6. Routing table reading, static/default/floating routes; L2 rewrite at every hop PC1 → R2. (3.1, 3.2)
7. OSPFv2: adjacency states with packets, DR/BDR, router ID, LSAs, how the route appears in the table. (3.3) Then OSPFv3 for IPv6. (3.3, 1.4)
8. IPv6: addressing, link-local, SLAAC/NDP packet by packet. (1.4)
9. DHCPv4 incl. relay, DNS records and resolution flow. (1.7, 4.4)
10. NAT/PAT: PC1 → WEB on the internet and the reply, all four address types. (4.3)
11. ACLs: placement, exact match of specific packets. (4.6)
12. FHRP: HSRP/VRRP and failover seen from the host's ARP cache. (3.4)
13. L2 security: port security, DHCP snooping, DAI, storm control, RA guard. (4.7)
14. AAA (TACACS+/RADIUS), SFTP/SCP, IPsec VPN encapsulation. (4.1, 4.2, 4.5)
15. Wireless principles and client connectivity troubleshooting. (1.5, 1.6)
16. Ops: SNMP, syslog, management approaches, Ansible, AI in network ops. (5.x)
17. Troubleshooting with show commands, traceroute and captures across everything. (1.1, 2.3, 2.4)

Practice regularly mixes earlier topics ("ping fails, here is the output, find the cause").
