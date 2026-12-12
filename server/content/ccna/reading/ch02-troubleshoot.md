### The idea
When a PC "has no network", check its addressing first. Most faults are one of four: **wrong IP, wrong mask, wrong gateway, duplicate IP.**

### What to look at on the host
`ipconfig /all` (Windows) or `ip addr` / `ip route` (Linux): IP, mask, gateway, DNS.

### Fault patterns
| Symptom | Likely cause |
|---|---|
| Reaches local hosts, nothing remote | Gateway wrong, missing, or not in the PC's subnet |
| Reaches some remote subnets but not "nearby" ones | **Mask too big**: the PC thinks they are local and ARPs for them instead of using the gateway |
| Cannot reach some local hosts | **Mask too small**: the PC thinks they are remote and sends them to the gateway |
| Works sometimes, "IP address conflict" warning | **Duplicate IP** |
| Address 169.254.x.x | DHCP failed (APIPA) |
| Works by IP, not by name | DNS |

### Order of checks
1. `ping 127.0.0.1` → the IP stack works.
2. Ping your own IP.
3. Ping the **gateway**.
4. Ping a remote IP.
5. Ping a remote **name**.

The first step that fails tells you the layer to fix.

### Example
PC: 10.1.1.50/16, gateway 10.1.1.1, but the LAN is 10.1.1.0/24 and other sites are 10.1.x.0/24. The /16 makes 10.1.2.20 look local, so the PC ARPs for it and gets no answer. Fix: /24.

> Exam trap: the gateway must be inside the host's own subnet.

### Also on the exam
- A **wrong mask that is too short** makes remote hosts look local: the PC ARPs for them directly and fails (unless the router does proxy ARP). Too long: some local hosts look remote and go via the gateway.
- **169.254.x.x (APIPA)** means DHCP failed: check the VLAN, the port, and the relay (`ip helper-address`).
- Work bottom-up: link and VLAN, then IP/mask/gateway, then ARP (`arp -a`), then ping the gateway, then beyond. A NIC that is down or a port in the wrong VLAN fails before IP matters.
