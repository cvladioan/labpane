### The idea
A switch learns where every device is, then sends each frame only where it needs to go. It does this with a **MAC address table** (port ↔ MAC, per VLAN).

### The three rules
1. **Learn** from the **source** MAC: "this MAC lives behind the port the frame came in on".
2. **Forward** by the **destination** MAC:
   - Known unicast → out **that one port** only.
   - **Unknown** unicast, **broadcast**, multicast → **flood** out every other port in the same VLAN.
3. **Never** send a frame back out the port it arrived on. If the destination is on the same port, filter (drop) it.

Entries learned this way are **DYNAMIC** and age out after 300 seconds without traffic.

### Example on the map
The table on SW1 is empty. PC1 sends a frame to PC2.
- SW1 learns *PC1's MAC → Fa0/1*.
- PC2's MAC is unknown → SW1 floods it out every other port in the VLAN (including the trunk).
- PC2 replies → SW1 learns *PC2's MAC → Fa0/2* and forwards the reply out Fa0/1 only, because it now knows PC1.

### Reading the table
```
SW1# show mac address-table
Vlan  Mac Address     Type     Ports
  10  0000.0a00.0011  DYNAMIC  Fa0/1
  10  0000.0a00.0013  DYNAMIC  Gi0/1
```
Many MACs on one port (like Gi0/1) = another switch is behind that port.


### Also on the exam
- Static MAC entries (`mac address-table static`) never age out and override learning.
- A switch also uses CPU-bound protocols (CDP, LLDP, STP BPDUs, DTP) that it consumes instead of forwarding. A frame with a bad **FCS** is dropped, never flooded.
- Each VLAN is a separate MAC table and a separate flooding domain. Without **STP**, a loop makes broadcasts circulate forever (frames have no TTL at L2).

> Exam traps: switches learn from the **source**, never the destination. A switch does not touch the IP header. Flooding stays **inside the VLAN**.
