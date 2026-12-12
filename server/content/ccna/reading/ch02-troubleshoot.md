### The idea
When a PC "has no network", check its addressing first. Most faults are one of four: **wrong IP, wrong mask, wrong gateway, duplicate IP.**

### What to look at on the host
- Windows: `ipconfig /all` shows IP, mask, gateway, DNS and DHCP server. `ipconfig /release` then `ipconfig /renew` gets a fresh DHCP lease.
- Linux: `ip addr` (address and prefix) and `ip route` (the `default via ...` line is the gateway).
- `nslookup <name>` tests DNS only (Windows and Linux; `dig` on Linux/macOS).
- `tracert` (Windows) / `traceroute` (Linux, IOS) lists each router hop. The last hop that answers is the last router that worked; look at the next hop (and its return route).

### Fault patterns
| Symptom | Likely cause |
|---|---|
| Reaches local hosts, nothing remote | Gateway wrong, missing, or not in the PC's subnet |
| Cannot reach some "nearby" remote subnets | **Prefix too short** (e.g. /16 instead of /24): they look local, so the PC ARPs for them instead of using the gateway |
| Some local hosts are sent to the gateway | **Prefix too long** (e.g. /25 instead of /24): they look remote |
| Works sometimes, "IP address conflict" warning | **Duplicate IP** (ARP entries flip between two MACs) |
| Address 169.254.x.x | DHCP failed (APIPA) |
| Works by IP, not by name | DNS |
| "Media disconnected" on the NIC | Layer 1: cable, or switch port down / err-disabled |

### Order of checks
1. `ping 127.0.0.1` → the IP stack works.
2. Ping your own IP.
3. Ping the **gateway**.
4. Ping a remote IP.
5. Ping a remote **name**.

The first step that fails tells you the layer to fix. If the gateway replies "Destination unreachable", the gateway has no route to the target: a routing problem beyond the host. If ping fails but other traffic works, a **host firewall** may be blocking ICMP.

### Example
PC: 10.1.1.50/16, gateway 10.1.1.1, but the LAN is 10.1.1.0/24 and other sites are 10.1.x.0/24. The /16 makes 10.1.2.20 look local, so the PC ARPs for it and gets no answer (unless the router answers with **proxy ARP**, which IOS does by default). Fix: /24.

> Exam trap: the gateway must be inside the host's own subnet. "Mask too big/small" is ambiguous: think in prefix length, too short or too long.

### Also on the exam
- **169.254.x.x (APIPA)** means DHCP failed: check the VLAN, the port, and the relay (`ip helper-address`).
- A DHCP pool with the wrong **default-router** gives clients a working IP that cannot leave the subnet.
- Work bottom-up: link and VLAN, then IP/mask/gateway, then ARP (`arp -a`), then ping the gateway, then beyond. A NIC that is down or a port in the wrong VLAN fails before IP matters.
