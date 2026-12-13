### The idea
For any address and prefix, you must find four things fast: **network, broadcast, first host, last host**. The trick is the **block size**.

### The method (one "interesting" octet)
1. Find the octet where the mask is not 255 or 0. That is the interesting octet.
2. **Block size** = 256 − mask value in that octet.
3. Network = the multiple of the block size at or below the address in that octet.
4. Broadcast = next network − 1.
5. First host = network + 1. Last host = broadcast − 1.

### Worked example: 172.16.45.130/20
- /20 → mask 255.255.**240**.0 → interesting octet is the 3rd, block = 256 − 240 = **16**.
- Multiples of 16: …32, **48**… 45 sits in the block starting at **32**.
- Network **172.16.32.0**, next network 172.16.48.0 → broadcast **172.16.47.255**.
- Hosts **172.16.32.1 – 172.16.47.254**.

### Counting hosts
Usable hosts = 2^(host bits) − 2 (network and broadcast).

| Prefix | Hosts |
|---|---|
| /30 | 2 |
| /29 | 6 |
| /28 | 14 |
| /27 | 30 |
| /26 | 62 |
| /24 | 254 |

A **/31** has 2 addresses and no broadcast: allowed on point-to-point links (RFC 3021). A **/32** is a single host.

### Splitting a network
- Number of subnets = 2^(new prefix − old prefix). A /24 split into /26s = 2² = **4** subnets. To get N equal subnets, borrow enough bits: 4 subnets = 2 bits, so a /16 becomes /18s.
- The subnets are spaced one block apart, so the **Nth subnet** = first network + (N − 1) × block. 192.168.1.0/24 in /27s (block 32): .0, .32, .64, **.96** is the 4th.

> Exam traps: in /20 or /22 the interesting octet is the 3rd, so the 4th octet of the network is 0 and of the broadcast is 255. Always subtract 2 for hosts. An address ending in .255 can be a normal host (192.168.0.255/23 is). IOS refuses an interface address that overlaps another interface's subnet ("% ... overlaps with ...").

### Why it works this way
Every subnet is a block of addresses whose size is a power of two, and every block starts on a multiple of its own size. That is the whole trick. The mask decides the block size in the "interesting" octet (256 minus the mask value). Once you know the block size, the network is the multiple at or below the address, the broadcast is one less than the next multiple, and everything in between is usable. You subtract two hosts because the all-zeros host part names the network and the all-ones host part is the broadcast.

This is also why two subnets either do not overlap at all or one fully contains the other: blocks aligned on their own size can never partly overlap.

### Worked example 2: 10.0.130.77/18 and its neighbours
1. /18 → 255.255.**192**.0, interesting octet is the 3rd, block = 256 − 192 = **64**.
2. Multiples of 64: 0, 64, **128**, 192. 130 falls in the block starting at 128.
3. Network **10.0.128.0/18**. Next network 10.0.192.0, so broadcast **10.0.191.255**.
4. Usable hosts: **10.0.128.1 – 10.0.191.254**. Host bits = 32 − 18 = 14, so 2^14 − 2 = **16,382** hosts.
5. Previous subnet: 10.0.64.0/18. Next subnet: 10.0.192.0/18.

Common slip: in a /18 the 4th octet does not matter for finding the network. 10.0.191.0 is a valid host (it is not a network address here), and so is 10.0.150.255.
