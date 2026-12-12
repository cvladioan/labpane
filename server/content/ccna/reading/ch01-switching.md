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
Many MACs on one port (like Gi0/1) = another switch is behind that port. The full table also lists **STATIC** entries on port **CPU** (the switch's own system MACs, e.g. `0100.0ccc.cccc`); `show mac address-table dynamic` hides them.

Useful commands: `show mac address-table count` (how many), `show mac address-table interface gi0/5` or `vlan 10` (filter), `clear mac address-table dynamic` (empty it; entries are relearned), `mac address-table static 0011.2233.4455 vlan 10 interface gi0/3` (a fixed entry).

### When a MAC moves
- A MAC seen on a **new port** moves to that port in the table. Until the host sends again, frames for it still go to the old port.
- **MAC flapping**: the same MAC keeps jumping between two ports. Usual cause: a **layer 2 loop**.
- **MAC flooding** attack: a device sends thousands of fake source MACs, the table fills, and the switch floods unknown unicast like a hub. **Port security** (a maximum MAC count) stops it.
- A port with an IP phone (access VLAN + **voice VLAN**) shows two MACs: the phone in the voice VLAN and the PC behind it in the data VLAN.

### Forwarding methods
- **Store-and-forward** (Catalyst default): receives the whole frame and checks the **FCS** first, so corrupt frames are dropped.
- **Cut-through**: starts forwarding once it has read the **destination MAC**. Faster, but forwards corrupt frames. (Fragment-free waits for the first 64 bytes.)


### Also on the exam
- Static MAC entries (`mac address-table static`) never age out and override learning.
- A switch also uses CPU-bound protocols (CDP, LLDP, STP BPDUs, DTP) that it consumes instead of forwarding. A frame with a bad **FCS** is dropped, never flooded.
- Each VLAN is a separate MAC table and a separate flooding domain. Without **STP**, a loop makes broadcasts circulate forever (frames have no TTL at L2).

> Exam traps: switches learn from the **source**, never the destination. A switch does not touch the IP header. Flooding stays **inside the VLAN**.
