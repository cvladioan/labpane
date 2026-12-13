### The idea
IPv6 addresses are 128 bits, written as **8 groups of 4 hex digits**, separated by colons. Two rules make them shorter.

`2001:0db8:0000:0000:0000:ff00:0042:8329`

### The two compression rules
1. **Drop leading zeros** in each group: `0db8` → `db8`, `0042` → `42`, `0000` → `0`.
2. Replace **one** run of all-zero groups with `::`. Only **once** per address, otherwise you cannot tell how many zeros each `::` replaces.

Result: `2001:db8::ff00:42:8329`

### Preferred form (RFC 5952)
- Lowercase hex.
- Use `::` on the **longest** run of zero groups; if two runs tie, use the **first** one.
- Do not use `::` for a single zero group: write `0`.

Example: `2001:0db8:0000:0000:1000:0000:0000:0001` → two runs of two → compress the first → `2001:db8::1000:0:0:1`.

### Expanding
Count the groups you see, the `::` stands for the missing ones to make 8. `2001:db8::1` → 3 groups shown → `::` = 5 groups → `2001:0db8:0000:0000:0000:0000:0000:0001`.

### Prefix and interface ID
Almost every LAN is a **/64**: the first 4 groups are the network (prefix), the last 4 groups are the **interface ID** (the host part).
`2001:db8:acad:10::25/64` → prefix `2001:db8:acad:10::/64`, interface ID `::25`.
Each hex digit is 4 bits, so a hextet is 16 bits: /48 = first 3 hextets, /64 = first 4.

On IOS: `ipv6 address 2001:db8:acad:10::1/64` (prefix length after a slash, no mask).

### Global unicast structure and counting subnets
- Allocation: a **RIR** gives ISPs large blocks, the ISP gives a site a **/48** or **/56**, and the site cuts **/64**s for each LAN.
- A /48 site address = **global routing prefix** (48 bits, from the ISP) + **subnet ID** (16 bits, the 4th hextet, chosen by the site) + **interface ID** (64 bits).
- Number of smaller subnets = 2^(new length − old length): a /48 holds 2^16 = **65,536** /64s, a /56 holds 2^8 = **256** /64s, a /40 holds 2^8 = 256 /48s.
- `2001:db8:abcd::/48` → first /64s are `2001:db8:abcd:0::/64`, `2001:db8:abcd:1::/64`, …

### Why it works this way
IPv6 addresses are 128 bits, four times as long as IPv4, written as eight groups of four hex digits. That is too long to type safely, so two shortening rules exist, and both are designed to be reversible. Dropping leading zeros in a group is safe because each group always has four digits, so you can put the zeros back. Replacing one run of all-zero groups with `::` is safe because the total is always eight groups, so you can work out how many were removed. Using `::` twice is not allowed because you could not tell how to split the missing groups between the two places.

RFC 5952 picks one standard short form (lower case, longest zero run, first one on a tie, no `::` for a single group) so that logs, configs and search tools all show the same text for the same address.

### Worked example: expand, compress, find the prefix
Address: `2001:0DB8:0000:00A0:0000:0000:0000:0025/64`

1. Lower case and drop leading zeros: `2001:db8:0:a0:0:0:0:25`.
2. The longest zero run is groups 5–7 (three groups). Replace it with `::`: `2001:db8:0:a0::25`. The single zero in group 3 stays as `0`.
3. The /64 prefix is the first four groups: `2001:db8:0:a0::/64`.
4. The interface ID is the last four groups: `::25`.

Going back the other way: `2001:db8::1` has 3 groups written, so `::` stands for 8 − 3 = 5 zero groups: `2001:0db8:0000:0000:0000:0000:0000:0001`. A common trap is `a0` versus `a`: `a0` is `00a0`, while `a` is `000a`. Leading zeros may be dropped, trailing ones never.

### Also on the exam
- The **/64** split: the first 64 bits are the prefix (from the ISP and the site), the last 64 are the interface ID, filled in by hand, by **SLAAC** (random or **EUI-64**) or by DHCPv6.

> Exam traps: never remove zeros at the **end** of a group (`2001:db8:a00::` is not `2001:db8:a::`). Only one `::`.
