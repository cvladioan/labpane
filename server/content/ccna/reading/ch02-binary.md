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

### Wildcard masks (used later in ACLs and OSPF)
Wildcard = 255 minus each mask octet. /24 → `0.0.0.255`, /30 → `0.0.0.3`.


### Also on the exam
- **Private ranges (RFC 1918)**: 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16. They are not routed on the Internet; NAT translates them.
- **APIPA** 169.254.0.0/16: a host gives itself one of these when DHCP fails. Seeing 169.254.x.x means "no DHCP answer".

> Exam traps: a value like 250 can never be in a mask (its 1s are not contiguous). Count the 1s, not the octets.
