### The idea
A **VPN** builds a private, encrypted path across a public network like the Internet. **IPsec** is the standard way to do it between sites.

### Two kinds of VPN
| | Site-to-site | Remote access |
|---|---|---|
| Connects | Two **networks** | One **user device** to the company |
| Built by | The two gateways (routers/firewalls) | The user's client, or a browser |
| User needs | Nothing | A VPN client (or portal) and login, often with MFA |
| Usual tech | IPsec | TLS/SSL or IPsec |

### What IPsec provides
- **Confidentiality**: encryption (e.g. AES)
- **Integrity**: a hash proves the data was not changed
- **Authentication**: the peers prove who they are (pre-shared key or certificates)
- **Anti-replay**: old packets cannot be resent

Pieces: **IKE** (UDP 500) negotiates keys and settings; **ESP** (IP protocol 50) encrypts and protects the data. **AH** (51) authenticates only, no encryption.

### Tunnel mode: what the packet looks like
PC1 (192.168.10.11) → server 10.20.0.5 at a branch, through R2 (203.0.113.1) and the branch router (198.51.100.9):

| Part | Contents |
|---|---|
| **Outer IP** | src 203.0.113.1, dst 198.51.100.9, protocol 50 (ESP) |
| ESP header | |
| **Encrypted** | original IP header (192.168.10.11 → 10.20.0.5) + TCP/UDP + data |
| ESP trailer + auth | |

The Internet only sees the two gateways talking.

### Things that go wrong
- **NAT** translates the traffic before the VPN → it no longer matches the "interesting traffic" ACL. Exempt it from NAT.
- A NAT device in the path breaks plain ESP → **NAT-T** wraps it in UDP 4500.
- Extra headers make packets bigger → MTU problems with big transfers.
- Plain IPsec carries no multicast, so routing protocols need **GRE over IPsec**.

> Exam trap: ESP encrypts, AH does not.

### Why it works this way
The internet is cheap and everywhere, but anyone along the path can read or change packets. A VPN builds a private tunnel over it. IPsec provides the guarantees: confidentiality (encryption, AES), integrity (a hash so changes are detected, SHA), authentication (each peer proves who it is, with a pre-shared key or certificates) and anti-replay. IKE does the setup work first: phase 1 builds a secure channel between the peers, phase 2 uses it to agree on the keys for the user traffic.

In tunnel mode the whole original packet, private addresses included, is encrypted and wrapped in a new IP header between the two public addresses of the VPN gateways. That is why the internet sees only gateway-to-gateway traffic, and why the private networks can use RFC 1918 addresses.

### Worked example: follow one packet through a site-to-site tunnel
PC1 192.168.10.10 at HQ sends to SRV 192.168.50.20 at the branch. HQ router's public IP is 203.0.113.1, the branch's is 198.51.100.1.

| Point | Outer header | Inner packet |
|---|---|---|
| PC1 → HQ router | none | src 192.168.10.10, dst 192.168.50.20 |
| HQ router → internet | src 203.0.113.1, dst 198.51.100.1, ESP (protocol 50) | encrypted, unreadable |
| Branch router → SRV | none | src 192.168.10.10, dst 192.168.50.20 |

1. The HQ router matches the packet against its crypto ACL ("interesting traffic": 192.168.10.0/24 to 192.168.50.0/24).
2. If no tunnel exists yet, IKE negotiates it on UDP 500 (UDP 4500 if NAT sits in the path).
3. The router encrypts the original packet with ESP and adds the new outer IP header.
4. The branch router decrypts and forwards the original packet unchanged.

If the tunnel is up but only one direction works, compare the crypto ACLs: each side must be the mirror image of the other.

### GRE tunnels on IOS
GRE (IP protocol 47) wraps any packet, including multicast such as OSPF hellos, in a new IP header between two public addresses. It adds no encryption, so real sites run GRE inside IPsec, but the routing part is the same and the lab uses plain GRE.

```
HQ(config)# interface tunnel0
HQ(config-if)# ip address 172.16.0.1 255.255.255.252
HQ(config-if)# tunnel source g0/1
HQ(config-if)# tunnel destination 198.51.100.1
```

- The tunnel comes **up/up** as soon as it has a source and a route to the destination, even if the far end is not configured. Test it with a ping to the far tunnel address.
- Route the private LANs over the tunnel: a static route via the far tunnel address, or OSPF on the tunnel network. OSPF treats the tunnel as point-to-point (no DR) with cost 1000 (100 kbit/s).
- An ACL on the internet-facing interface must permit `gre` between the two public addresses, or the tunnel is up but carries nothing.
- `show interfaces tunnel0` shows the source, destination and "Tunnel protocol/transport GRE/IP".

### Also on the exam
- Plain IPsec carries only unicast IP, so routing protocols such as OSPF run over **GRE over IPsec** (or a VTI).
- Remote-access VPNs usually use **SSL/TLS** (e.g. Cisco AnyConnect/Secure Client) to an ASA/FTD; site-to-site VPNs use IPsec between routers or firewalls.
- Tunnel headers add bytes, so lower the MTU / TCP **MSS** on tunnel interfaces to avoid fragmentation.
- The **crypto ACL** ("interesting traffic") decides which packets enter the tunnel; everything else is routed normally.
- Remote-access VPNs end on a firewall or VPN concentrator (e.g. ASA/Firepower). TLS VPNs can be **clientless** (a browser portal) or use a client such as Cisco Secure Client (AnyConnect).
- Remote-access VPNs push DNS settings to clients; with split tunnelling, internal names must still go to the internal DNS servers (split DNS).
- Both tunnel ends must agree on SA lifetimes and rekeying; a mismatch makes the tunnel drop until new traffic rebuilds it.
- Building blocks: **AES** encrypts, **SHA** (HMAC) checks integrity, **Diffie-Hellman** lets the peers agree on a secret key without sending it. Peers authenticate with a **pre-shared key** (must match exactly) or **certificates** (scale better). Typing a PSK wrong fails **phase 1**.
- **IKE phase 1** builds a secure channel between the peers (encryption, hash, DH group and auth method must match). **Phase 2** builds the **IPsec SAs** for user data (transform set and mirrored crypto ACLs must match). An SA covers one direction, so a tunnel has a pair.
- **Transport mode** encrypts only the payload and keeps the original IP header; **tunnel mode** (site-to-site) encrypts the whole packet behind a new outer header. Firewalls between peers must allow UDP 500, **ESP** (IP 50) or UDP 4500 (NAT-T). An SSL/TLS VPN uses **TCP 443**.
- **GRE** (IP protocol 47) encapsulates but does not encrypt. A **VTI** is a tunnel interface protected by IPsec, so routes can point at it. **DMVPN** (mGRE + NHRP + IPsec) gives hub-and-spoke with on-demand spoke-to-spoke tunnels. An **MPLS VPN** is built by the provider on its own network (SLAs, no encryption by default).
- Remote access: **split tunnel** sends only company traffic into the tunnel; **full tunnel** sends everything via HQ (more control, slower Internet). The headend should require **MFA**.
