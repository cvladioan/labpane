### The idea
To send a packet on a LAN, a host needs the **MAC address** of the next device. **ARP** asks "who has this IP? tell me your MAC".

But first the host makes one decision: **is the destination on my subnet or not?**

### Local or remote?
Apply your own mask to your IP and to the destination IP. Same network → **local**. Different → **remote**.
- **Local** → ARP for the **destination itself**.
- **Remote** → ARP for the **default gateway**. The frame goes to the gateway's MAC, while the IP packet still says the real destination IP.

Example: PC1 is 192.168.10.11/24.
- To 192.168.10.13 → same /24 → ARP for 192.168.10.13.
- To 8.8.8.8 → remote → ARP for the gateway 192.168.10.1, then send the frame to the gateway's MAC.

### What ARP looks like
- **Request**: broadcast (`ffff.ffff.ffff`), "Who has 192.168.10.13? Tell 192.168.10.11".
- **Reply**: unicast, straight back to the asker: "192.168.10.13 is at 0000.0a00.0013".
- Both sides cache the answer. On Windows `arp -a`, on Cisco `show ip arp` (default timeout 4 hours).
- **Gratuitous ARP**: a host announces its own IP-to-MAC mapping without being asked (after boot or failover).

### On the map
PC1's ARP cache is empty and it wants PC3 (same VLAN, same subnet). It broadcasts an ARP request; SW1 floods it, PC3 answers with a unicast reply, then the real packet can go.


### Also on the exam
- **Gratuitous ARP (GARP)**: a host or router announces its own IP-to-MAC mapping without being asked. Used after an address change and by FHRPs (HSRP, VRRP) when a new router takes over the virtual MAC, so switches relearn the port.
- **Proxy ARP**: a router answers ARP for a remote address with its own MAC. It hides a wrong mask, so many designs turn it off (`no ip proxy-arp`).
- **Dynamic ARP Inspection (DAI)** drops ARP replies that do not match the DHCP snooping table (stops ARP spoofing). Covered in Layer 2 security.
- An ACL on a router never filters ARP: ARP is not IP. `show ip arp` (router) and `arp -a` (PC) show the cache.

> Exam traps: you never ARP for a remote host. The first ping to a new host often loses one packet while ARP resolves. A wrong mask changes the local/remote decision.
