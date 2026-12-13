### The idea
Subnetting is just binary with a shortcut. Once you know 8 numbers, every mask becomes easy.

### Octet bit values
| 128 | 64 | 32 | 16 | 8 | 4 | 2 | 1 |
|---|---|---|---|---|---|---|---|

Add the values where the bit is 1: `11000000` = 128 + 64 = **192**. `00001010` = 8 + 2 = **10**.

Decimal → binary: walk left to right, subtract each value if it fits. 200 = 128 (72 left) + 64 (8 left) + 8 → `11001000`.

### Masks and prefixes
A mask is a row of 1s followed by 0s. The **prefix length** (/24) counts the 1s.

Only 9 values can appear in a mask octet. Learn them by heart:

| Bits on | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
|---|---|---|---|---|---|---|---|---|---|
| Value | 0 | 128 | 192 | 224 | 240 | 248 | 252 | 254 | 255 |

So `/26` = 24 bits (255.255.255) + 2 more bits (192) → **255.255.255.192**.
And `255.255.240.0` = 8 + 8 + 4 → **/20**.

### Network address = IP AND mask
**AND** each bit: 1 AND 1 = 1, anything with 0 = 0. The mask's 1s keep the network bits, its 0s zero the host bits.
`10.1.1.200` AND `255.255.255.192`: 200 = `11001000`, 192 = `11000000` → `11000000` = 192 → network **10.1.1.192**.

### Wildcard masks (used later in ACLs and OSPF)
Wildcard = 255 minus each mask octet. /24 → `0.0.0.255`, /30 → `0.0.0.3`, 255.255.240.0 → `0.0.15.255`.

### Hex (for MACs and IPv6)
One hex digit = 4 bits, digits 0-9 then **A-F = 10-15**. Two hex digits = one octet: `0x2F` = 2×16 + 15 = 47, `FF` = 255. `0x` just marks a number as hex.


### Why it works this way
Routers and hosts never see "192.168.1.0/24" the way we write it. They see 32 bits, and a mask is simply a pattern of 1s that says "these bits name the network, the rest name the host". Because the 1s are always contiguous from the left, a mask can be written as a count of 1s: the prefix length. Every subnetting rule follows from that. The network address is what remains when you keep the network bits and zero the host bits, which is exactly what a bitwise AND with the mask does. The broadcast is the same network bits with every host bit set to 1.

Wildcard masks flip the idea: 0 means "must match" and 1 means "do not care". That is why a wildcard is the mask subtracted from 255 in each octet, and why ACLs and OSPF `network` statements use them.

### Worked example: is 10.20.37.200 in 10.20.32.0/21?
1. /21 = 8 + 8 + 5 ones, so the mask is 255.255.**248**.0. The interesting octet is the third.
2. Write the third octets in binary. 37 = `00100101`. Mask 248 = `11111000`.
3. AND them: `00100101` AND `11111000` = `00100000` = **32**.
4. The network is 10.20.32.0, which matches. So yes, 10.20.37.200 is in 10.20.32.0/21.
5. The broadcast sets the 3 host bits of that octet and all of the last octet: `00100111` = 39, so 10.20.39.255.

Shortcut that gives the same answer: block size = 256 − 248 = 8. Multiples of 8 are 32, 40. 37 is between them, so the network is .32.0 and the broadcast is .39.255. The binary method is slower but never fails, so use it to check yourself when a question looks tricky.

### Also on the exam
- **Private ranges (RFC 1918)**: 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16. They are not routed on the Internet; NAT translates them.
- **Classes** (old, but still asked): first octet 1-126 = **A** (default /8), 128-191 = **B** (/16), 192-223 = **C** (/24), 224-239 = D (multicast). 127.x.x.x is loopback.
- **APIPA** 169.254.0.0/16: a host gives itself one of these when DHCP fails. Seeing 169.254.x.x means "no DHCP answer".

> Exam traps: a value like 250 can never be in a mask (its 1s are not contiguous). Count the 1s, not the octets.
