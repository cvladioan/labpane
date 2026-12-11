# 14. AAA, SSH/SCP, IPsec VPN
Topology: ccna-reference plus a remote site behind ISP when needed.
Concepts: aaa-tacacs-radius, ssh-config, ipsec-encapsulation

## Worked example
TACACS+ (TCP 49, encrypts whole body, separates AAA) vs RADIUS (UDP 1812/1813, encrypts password only). SSH config: hostname, ip domain-name, crypto key generate rsa, line vty transport input ssh, login local. IPsec tunnel mode: new outer IP header (public IPs), ESP (protocol 50) encrypts inner packet; GRE over IPsec for routing protocols.
Draw the packet before and after encapsulation as nested headers.

## Facts to drill
- ESP protocol 50, AH 51, IKE UDP 500 / NAT-T 4500.
