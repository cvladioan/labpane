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
Several subnets can be advertised as one shorter prefix when they form an **aligned block**:
- Count the networks (must be a power of 2: 2, 4, 8 ...). 4 × /24 = one /22, 8 × /24 = one /21.
- The first network must be a multiple of that count in the changing octet. 172.16.8.0-172.16.11.0 → 8 is a multiple of 4 → **172.16.8.0/22**. 10.1.3.0 + 10.1.4.0 cannot be one /23: /23 blocks are 2-3 and 4-5.
- A summary must not cover subnets that live elsewhere, or traffic for them goes to the wrong router.

> Exam traps: "50 hosts" needs a /26, not a /27 (a /27 gives only 30). Check new subnets do not overlap existing ones.
