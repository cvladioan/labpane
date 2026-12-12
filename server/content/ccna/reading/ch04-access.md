### The idea
A **VLAN** splits one physical switch into several separate LANs. Hosts in different VLANs cannot talk at layer 2; they need a router. Each VLAN is its own broadcast domain and normally its own IP subnet.

### Access ports
An access port belongs to **one** VLAN. The PC sends normal, untagged frames and does not know about VLANs.

```
vlan 10
 name USERS
interface fa0/1
 switchport mode access
 switchport access vlan 10
```
Check: `show vlan brief` lists each VLAN and its access ports.

### Who can talk?
Same VLAN (and same subnet) → directly, through the switch. Different VLANs → only through a router or layer 3 switch, even if they plug into the same switch.

### Voice VLAN
An IP phone with a PC behind it shares one port. The phone tags its own traffic with the **voice VLAN**; the PC's traffic stays untagged in the access VLAN.
```
interface fa0/5
 switchport mode access
 switchport access vlan 10
 switchport voice vlan 110
```

### On the map
PC1 and PC3 are both in VLAN 10 on different switches: they talk at layer 2 over the trunk. PC2 is in VLAN 20: PC1 reaches it only through R1.


### Also on the exam
- **DTP** negotiates trunking: `dynamic auto` (waits), `dynamic desirable` (asks). auto + auto = access. Best practice: `switchport mode access` (or trunk) and `switchport nonegotiate` to turn DTP off.
- **Voice VLAN**: `switchport voice vlan 20` lets an IP phone tag voice in VLAN 20 while the PC behind it stays untagged in the access VLAN. The switch tells the phone the voice VLAN via **CDP** or **LLDP-MED**.
- VLAN 1 and 1002-1005 cannot be deleted; every other VLAN can. Normal range 1-1005, extended 1006-4094.

> Exam traps: VLAN 1 is the default and cannot be deleted. If you delete a VLAN, its ports stay assigned to it and go **inactive**. Hosts never tag frames (phones on the voice VLAN are the exception).
