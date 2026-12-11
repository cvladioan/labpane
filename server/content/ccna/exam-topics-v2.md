# CCNA 200-301 v2.0 exam topics (paraphrased) + packet checks

Source: Cisco "200-301 CCNA v2.0 Exam Topics" PDF. Dates: v1.1 through 2 Feb 2027, v2.0 from 3 Feb 2027.

## 1.0 Network Infrastructure and Connectivity (25%)
- 1.1 Diagnose interface and cable issues (copper, fiber). *Check: read `show interfaces` counters (CRC, runts, input errors, duplex/speed mismatch) and say what physically happened to the frames.*
- 1.2 Hypervisors, VMs, containers. *Check: where does a VM's frame enter the physical network; what does the vSwitch do to it.*
- 1.3 Troubleshoot IPv4 addressing and subnetting. *Check: given host IP/mask/gateway, will this packet be sent to ARP-for-host or ARP-for-gateway, and why.*
- 1.4 Troubleshoot IPv6 addressing and prefix sizing. *Check: SLAAC/NDP (RS/RA/NS/NA) messages with src/dst addresses, link-local vs global.*
- 1.5 Wireless principles: bands/channels, RF, security protocols, interference.
- 1.6 Troubleshoot wired and wireless client connectivity.
- 1.7 DHCPv4 client, server, relay on IOS. *Check: DORA with src/dst IP+MAC at every step, and how `ip helper-address` changes src/dst and sets giaddr.*

## 2.0 Switching and Network Access (25%)
- 2.1 Switch-to-switch / switch-to-router: physical ports, 802.1Q trunks, EtherChannel/LACP, SVIs. *Check: where the 802.1Q tag is added/removed, native VLAN behaviour, router-on-a-stick header rewrite.*
- 2.2 Edge ports for endpoints, APs, IP phones (voice VLAN), virtual hosts, appliances.
- 2.3 Validate documentation with CDP and LLDP.
- 2.4 Troubleshoot with show commands, ping, traceroute, packet captures. *Check: read a capture and explain each header field; explain traceroute via TTL expiry and ICMP time-exceeded.*
- 2.5 Rapid PVST+: root election, port roles/states, PortFast, BPDU guard/root guard etc. *Check: which BPDUs flow where, and what happens to a frame on a discarding port.*

## 3.0 IP Routing (20%)
- 3.1 Read a routing table and find the next hop. *Check: longest match, AD, metric; then the L2 rewrite at each hop.*
- 3.2 Static routes: default, network, host, floating.
- 3.3 Single-area OSPFv2 and OSPFv3: adjacencies, network types, DR/BDR, router ID. *Check: hello/DBD/LSR/LSU/LSAck with multicast addresses; why an adjacency is stuck in a state.*
- 3.4 HSRP and VRRP operational status. *Check: virtual IP/MAC, who answers ARP, what the hosts' frames look like before/after failover.*

## 4.0 Network Services and Security (20%)
- 4.1 Local users, AAA with TACACS+ and RADIUS.
- 4.2 SFTP/SCP file transfer.
- 4.3 NAT/PAT on IOS XE. *Check: inside local/global, outside local/global at each side; the translation table entry that rewrote the packet.*
- 4.4 Diagnose DNS record issues.
- 4.5 IPsec remote-access and site-to-site VPN. *Check: original vs encapsulated packet (outer IP, ESP).*
- 4.6 IPv4 ACLs. *Check: which line matches this exact packet, in which direction, on which interface.*
- 4.7 L2 security: DHCP snooping, DAI, storm control, RA guard, port security. *Check: which frame gets dropped and by which binding/table.*

## 5.0 AI, Network Operations and Management (10%)
- 5.1 Agentic AI in network operations.
- 5.2 Choosing prompts for generative AI in network ops.
- 5.3 Management approaches: device, cloud, controller, automation, IaC.
- 5.4 SNMP. 5.5 Config management (e.g. Ansible). 5.6 Syslog content, severities, facilities.

## Removed from v1.1 (only study these if sitting v1.1)
NTP config, QoS PHB, TFTP/FTP, TCP vs UDP, MAC learning/aging (still needed to understand switching!), 2-tier/3-tier/spine-leaf, WLC architectures and WLAN GUI setup, VRFs, security concepts/password policy, SSH as standalone topic, IPv6 anycast/multicast types, REST/JSON/SDN architecture, BPDU filter, Terraform.
