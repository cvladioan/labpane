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
- Both sides cache the answer. On Windows `arp -a`, on Linux `ip neigh`, on Cisco `show ip arp` (default timeout 4 hours = 240 minutes). `clear arp-cache` empties the IOS cache.
- Cisco drops the packet that triggered the ARP, which is why the first ping to a new host often shows one timeout (`.!!!!`).

### Reading `show ip arp`
```
Protocol  Address      Age (min)  Hardware Addr   Type  Interface
Internet  10.1.1.1         -      0000.0c11.1111  ARPA  Gi0/0
Internet  10.1.1.10        3      0000.0a00.0010  ARPA  Gi0/0
Internet  10.1.1.20        0      Incomplete      ARPA
```
- Age **`-`** = one of the router's **own** interface addresses (never ages).
- **Incomplete** = the router sent an ARP request but got **no reply** (host down, wrong VLAN, wrong subnet on the host).
- **Gratuitous ARP**: a host announces its own IP-to-MAC mapping without being asked (after boot or failover).

### On the map
PC1's ARP cache is empty and it wants PC3 (same VLAN, same subnet). It broadcasts an ARP request; SW1 floods it, PC3 answers with a unicast reply, then the real packet can go.


### Why it works this way
A host builds a packet with an IP address, but the Ethernet card can only deliver a frame to a MAC address on the same wire. Something has to translate one into the other, and it has to work with no setup. ARP does it the cheapest way possible: shout the question to everyone on the segment (broadcast), and let the one owner answer directly (unicast). Both sides cache the answer for a few minutes, so the broadcast happens only once per conversation.

The host never ARPs for a remote address. Routers do not forward broadcasts, so a question about a host in another subnet would never reach it. The host instead ARPs for the next device it can reach: its default gateway. That is why a wrong gateway breaks only remote traffic, and why the destination MAC changes at every router while the IP addresses stay the same.

### Worked example: PC1 pings a remote server
PC1 is 192.168.10.11/24 with gateway 192.168.10.1. It pings 10.2.2.2. Its ARP cache is empty.

1. PC1 ANDs both addresses with its mask: 192.168.10.0 versus 10.2.2.0. Different, so the server is remote.
2. PC1 needs the gateway's MAC, not the server's. It broadcasts: "Who has 192.168.10.1? Tell 192.168.10.11." Destination MAC ffff.ffff.ffff.
3. The switch floods the broadcast in VLAN 10. Only R1 answers, with a unicast reply giving its G0/0 MAC.
4. PC1 caches 192.168.10.1 → R1's MAC and sends the ICMP packet: destination IP 10.2.2.2, destination MAC = R1.
5. R1 routes it out another interface and, if needed, ARPs on that segment for its own next hop.

The first ping often times out on Cisco routers because the router drops the packet that triggered its ARP. The second one works. Check with `arp -a` on PC1: you see the gateway's MAC, never the server's.

### Also on the exam
- **Gratuitous ARP (GARP)**: a host or router announces its own IP-to-MAC mapping without being asked. Used after an address change and by FHRPs (HSRP, VRRP) when a new router takes over the virtual MAC, so switches relearn the port.
- **Proxy ARP**: a router answers ARP for a remote address with its own MAC. It is **on by default** in IOS and hides a host with a too-short mask, so many designs turn it off (`no ip proxy-arp` on the interface). With it off, that host ARPs for the "local" address and nobody answers.
- **ARP spoofing**: ARP has no authentication, so a host that receives a (gratuitous) ARP simply updates its cache. An attacker claims the gateway's IP with its own MAC and gets everyone's off-subnet traffic. **Dynamic ARP Inspection (DAI)** drops ARP messages that do not match the DHCP snooping table. Covered in Layer 2 security.
- An ACL on a router never filters ARP: ARP is not IP. `show ip arp` (router) and `arp -a` (PC) show the cache.

> Exam traps: you never ARP for a remote host. The first ping to a new host often loses one packet while ARP resolves. A wrong mask changes the local/remote decision.
