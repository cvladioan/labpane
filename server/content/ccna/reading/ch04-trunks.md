### The idea
A **trunk** carries many VLANs over one link, usually between switches or to a router. Each frame gets an **802.1Q tag** saying which VLAN it belongs to.

### The 802.1Q tag
4 bytes inserted after the source MAC: TPID `0x8100` + priority (3 bits) + **VLAN ID (12 bits)**, so VLANs 1-4094 are usable. The switch adds the tag when the frame enters the trunk and removes it on the far side before an access port. **ISL** was Cisco's old trunk protocol; modern switches only do **802.1Q** (IEEE).

### The native VLAN
Frames in the **native VLAN** cross the trunk **untagged**. Default native is VLAN 1. Both ends must agree; best practice is to use an unused VLAN.

### Config
```
interface gi0/1
 switchport mode trunk
 switchport nonegotiate
 switchport trunk native vlan 999
 switchport trunk allowed vlan 10,20,99
```
- On some switches `switchport trunk encapsulation dot1q` must come before `switchport mode trunk`.
- `allowed vlan 30` **replaces** the list (only 30 is allowed).
- `allowed vlan add 30` **adds** to it; `allowed vlan remove 30` removes one.

### show interfaces trunk
Four sections, per trunk:
1. Mode, encapsulation, status (trunking) and **native VLAN**.
2. **VLANs allowed** on the trunk (the allowed list).
3. **Allowed and active**: allowed *and* existing in this switch's VLAN database.
4. **Forwarding state and not pruned**: of those, the VLANs STP is forwarding on this trunk. Only these actually pass traffic.

### DTP modes
| One side | Other side | Result |
|---|---|---|
| trunk | trunk, desirable or auto | trunk |
| dynamic desirable | desirable or auto | trunk |
| dynamic auto | dynamic auto | **access** |
| access | anything | access |

`dynamic auto` answers DTP but never asks; `dynamic desirable` asks. Two `dynamic auto` ports never form a trunk. `show interfaces gi0/1 switchport` shows the configured (**administrative**) mode and the resulting (**operational**) mode. Best practice: hard-code `switchport mode trunk` and `switchport nonegotiate`.

### Common faults
- **Native VLAN mismatch**: each side sends its own native VLAN untagged and the receiver puts those frames in *its* native VLAN, so in theory traffic **leaks between the two VLANs**. On Cisco, **CDP** logs `%CDP-4-NATIVE_VLAN_MISMATCH` and **PVST+** blocks the port for those VLANs (*PVID inconsistent*), so in practice they usually just stop working. Fix: the same native VLAN on both ends.
- **VLAN missing from the allowed list** (on either end): only that VLAN breaks across the trunk.
- **VLAN missing from one switch**: allowed but not "allowed and active" there.
- **Mode mismatch**: one side access, other side trunk → no trunk.

### Double tagging (VLAN hopping)
An attacker in the native VLAN sends a frame with **two** tags. The first switch strips the outer tag (it matches the native VLAN, so it is sent untagged) and the next switch reads the inner tag and puts the frame in the victim VLAN. Works one way only. Defences: make the native VLAN an unused VLAN with no hosts, and/or tag it with the global command `vlan dot1q tag native`.

> Exam traps: the native VLAN is untagged, all others are tagged. Forgetting `add` replaces the allowed list. STP runs per VLAN across trunks.

### Why it works this way
One link between two switches has to carry many VLANs. 802.1Q solves it by inserting a 4-byte tag after the source MAC. The tag carries a 12-bit VLAN ID (1–4094 usable), so the receiving switch knows which VLAN's table and flooding scope the frame belongs to. The tag is added when the frame enters the trunk and removed when it leaves on an access port, so end devices never see it.

The native VLAN is the one exception: its frames cross the trunk untagged. That existed for compatibility with devices that did not understand tags. It is also why both ends must agree on the native VLAN: an untagged frame is put into whatever the receiving side thinks the native VLAN is, so a mismatch silently joins two VLANs together.

### Worked example: a trunk that passes some VLANs but not others
PC in VLAN 20 on SW2 cannot reach its gateway on SW1. VLAN 10 works.

```
SW1# show interfaces trunk
Port        Mode         Encapsulation  Status        Native vlan
Gi0/1       on           802.1q         trunking      1

Port        Vlans allowed on trunk
Gi0/1       1,10,30

Port        Vlans allowed and active in management domain
Gi0/1       1,10,30
```

1. The trunk is up (Status trunking), so cabling and mode are fine.
2. VLAN 20 is missing from the allowed list. Someone typed `switchport trunk allowed vlan 10,30`, which replaced the list instead of adding to it.
3. Fix without breaking anything else: `switchport trunk allowed vlan add 20`.
4. Check the last section of the output: a VLAN appears in "allowed and active" only if it is allowed and also exists on this switch. If 20 is allowed but still missing there, create VLAN 20 on SW1.
