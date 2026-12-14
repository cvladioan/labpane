### How to use this module
This is exam practice: questions from **every** chapter, mixed together, against the clock. Mixing topics is harder than practicing one at a time, and that is the point: on the exam you never know what comes next.

### Exam technique
- **Read the last line first**: what is actually being asked?
- **Eliminate** clearly wrong options, then choose between the rest.
- Watch for **"NOT"**, **"first"**, **"most likely"**, **"choose two"**.
- Subnetting: write the block size down, do not do it in your head.
- Do not get stuck: if a question takes more than 2 minutes, make your best choice and move on (you cannot go back on the real exam).

### Quick refresh before you start
| Topic | One-line rule |
|---|---|
| Switching | Learn from source MAC, forward by destination MAC, flood unknowns |
| Local/remote | Same subnet → ARP the host; else ARP the gateway |
| STP | Lowest bridge ID is root; lowest cost to root wins |
| Routing | Longest prefix, then AD, then metric |
| OSPF | Area, subnet, timers, MTU, auth must match |
| ACLs | Top down, first match, implicit deny |
| NAT | Inside local → inside global; PAT = overload |
| DHCP | Discover, Offer, Request, Ack; helper on the client side |

When you miss something here, go back to that module's Read tab and redo a few of its practice items.

### Worked example: one exam question, read like an expert
Question: "PC-A (VLAN 10, 10.1.10.20/24) cannot reach a server at 10.1.50.5. Other PCs in VLAN 10 can. PC-A can ping other PCs in VLAN 10. What is the most likely cause?" Options: A) trunk does not allow VLAN 10, B) wrong default gateway on PC-A, C) missing route on the router, D) STP blocking the access port.

1. **Underline the facts.** Only PC-A fails. PC-A can reach its own VLAN. Other VLAN 10 PCs reach the server.
2. **Rule out by evidence.** A) If the trunk dropped VLAN 10, every VLAN 10 PC would fail. C) A missing route would also affect every PC. D) If STP blocked PC-A's port, PC-A could not ping its own VLAN either.
3. **What is left.** Only something specific to PC-A that affects only traffic leaving the subnet: its default gateway. **B**.
4. **Check the trap.** "Most likely" means pick the single cause that explains every fact, not one that is merely possible.

Use the same three moves on every scenario question: list the facts, strike each option that contradicts a fact, and choose the one that explains them all.

### Also on the exam
This module mixes every chapter. If a question feels new, open the reading of the module it comes from: the explanation after each answer names the topic.
