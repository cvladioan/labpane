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
- If VLAN 10 does not exist yet, `switchport access vlan 10` creates it.
- `interface range gi0/1 - 24` applies the same commands to many ports at once.
- `no vlan 10` deletes a VLAN.

Check: `show vlan brief` lists each VLAN and its access ports. **Trunk ports are not listed** there (see `show interfaces trunk`).

### Who can talk?
Same VLAN (and same subnet) → directly, through the switch. Different VLANs → only through a router or layer 3 switch, even if they plug into the same switch. A PC moved to another VLAN is in another subnet: it needs a new address (DHCP renew or bounce the port).

### Voice VLAN
An IP phone with a PC behind it shares one port. The phone tags its own traffic with the **voice VLAN**; the PC's traffic stays untagged in the access VLAN. The switch tells the phone the voice VLAN via **CDP** or **LLDP-MED**.
```
interface fa0/5
 switchport mode access
 switchport access vlan 10
 switchport voice vlan 110
```

### VLAN numbers and the VLAN database
- **Normal range** 1-1005, **extended range** 1006-4094. All ports start in **VLAN 1**.
- VLAN 1 and 1002-1005 cannot be deleted; every other VLAN (2-1001, 1006-4094) can.
- VLANs are stored in **vlan.dat** in flash, not in the startup-config: `erase startup-config` leaves them, `delete flash:vlan.dat` removes them.
- Delete a VLAN that still has ports and those ports stay assigned to it but go **inactive** (no traffic) until it is recreated.

### Checking one port
`show interfaces gi0/3 switchport` shows the **administrative mode** (what you configured, e.g. `dynamic auto`) and the **operational mode** (what the port is doing now, e.g. `static access`), plus the access, voice and native VLAN as actually in effect. A missing access VLAN shows as `(Inactive)`. The running-config only shows what was typed.

### On the map
PC1 and PC3 are both in VLAN 10 on different switches: they talk at layer 2 over the trunk. PC2 is in VLAN 20: PC1 reaches it only through R1.

### Also on the exam
- **DTP** negotiates trunking: `dynamic auto` (waits), `dynamic desirable` (asks). auto + auto = access. Best practice: `switchport mode access` (or trunk) and `switchport nonegotiate` to turn DTP off.
- Unused ports: move them to an unused **"black-hole" VLAN** and `shutdown`, so nobody plugs in and lands in a production VLAN or VLAN 1.

> Exam traps: VLAN 1 is the default and cannot be deleted. A deleted VLAN's ports stay assigned and go **inactive**, they do not fall back to VLAN 1. Hosts never tag frames (phones on the voice VLAN are the exception).
