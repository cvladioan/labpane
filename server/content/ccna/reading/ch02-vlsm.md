### The idea
**VLSM** means using different subnet sizes inside one block, so you do not waste addresses: a big LAN gets a big subnet, a router link gets a /30.

### Step 1: pick the smallest prefix that fits
Need H hosts → find the smallest n where 2^n − 2 ≥ H. Prefix = 32 − n.

| Hosts needed | Prefix |
|---|---|
| up to 2 | /30 |
| up to 6 | /29 |
| up to 14 | /28 |
| up to 30 | /27 |
| up to 62 | /26 |
| up to 126 | /25 |
| up to 254 | /24 |
| up to 510 | /23 |

A point-to-point router link needs 2 addresses: a **/30**, or a **/31** (RFC 3021) to waste none.

### Step 2: allocate largest first
Sort the needs from biggest to smallest, then hand out subnets in order from the start of the block. Each subnet must start on a multiple of its own block size, so going largest-first keeps everything aligned with no gaps.

### Worked example: 192.168.1.0/24
Needs: Sales 100, Office 50, Lab 20, two router links.
| Need | Prefix | Subnet |
|---|---|---|
| Sales 100 | /25 | 192.168.1.0/25 (.0–.127) |
| Office 50 | /26 | 192.168.1.128/26 (.128–.191) |
| Lab 20 | /27 | 192.168.1.192/27 (.192–.223) |
| Link 1 | /30 | 192.168.1.224/30 |
| Link 2 | /30 | 192.168.1.228/30 |

Free for later: 192.168.1.232 – .255.


### Route summarisation
**Summarisation** (aggregation) advertises several contiguous subnets as **one shorter prefix**, so routing tables are smaller. It works when the subnets form an **aligned block**:
1. Count the networks: it must be a power of 2. Each doubling removes one bit: 2 × /24 = /23, 4 × /24 = **/22**, 8 × /24 = **/21** (mask 255.255.248.0).
2. The first network must be a multiple of that count in the changing octet. 172.16.8.0 - 172.16.11.0 → 8 is a multiple of 4 → **172.16.8.0/22**. 10.1.3.0 + 10.1.4.0 cannot be one /23: /23 blocks are 2-3 and 4-5.
3. Not a clean power of 2? The **smallest summary** is the smallest aligned block that contains them all: 10.1.1.0, 10.1.2.0, 10.1.3.0 /24 → **10.1.0.0/22** (it also covers 10.1.0.0/24).

Binary check: write the changing octet of each network; the summary keeps only the bits they all share. 8 = `00001000`, 11 = `00001011` → 6 shared bits → 16 + 6 = /22.

A summary must not cover subnets that live elsewhere: traffic for them is sent to this router and dropped (black-holed), unless a more specific route exists, because the **longest matching prefix** wins.

> Exam traps: "50 hosts" needs a /26, not a /27 (a /27 gives only 30). Check new subnets do not overlap existing ones. A summary's prefix is shorter (fewer 1s) than the routes it covers.
