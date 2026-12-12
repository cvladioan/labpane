### The idea
A **trunk** carries many VLANs over one link, usually between switches or to a router. Each frame gets an **802.1Q tag** saying which VLAN it belongs to.

### The 802.1Q tag
4 bytes inserted after the source MAC: TPID `0x8100` + priority (3 bits) + **VLAN ID (12 bits)**. The switch adds the tag when the frame enters the trunk and removes it on the far side before an access port.

### The native VLAN
Frames in the **native VLAN** cross the trunk **untagged**. Default native is VLAN 1. Both ends must agree; best practice is to use an unused VLAN.

### Config
```
interface gi0/1
 switchport mode trunk
 switchport trunk native vlan 999
 switchport trunk allowed vlan 10,20,99
```
- `allowed vlan 30` **replaces** the list (only 30 is allowed).
- `allowed vlan add 30` **adds** to it.
Check: `show interfaces trunk` (mode, native VLAN, allowed and active VLANs).

### DTP modes
| One side | Other side | Result |
|---|---|---|
| trunk | trunk, desirable or auto | trunk |
| dynamic desirable | desirable or auto | trunk |
| dynamic auto | dynamic auto | **access** |
| access | anything | access |

Two `dynamic auto` ports never form a trunk. Best practice: hard-code `switchport mode trunk` and `switchport nonegotiate`.

### Common faults
- **Native VLAN mismatch**: CDP logs `NATIVE_VLAN_MISMATCH`; untagged traffic leaks between the two VLANs.
- **VLAN missing from the allowed list**: only that VLAN breaks across the trunk.
- **Mode mismatch**: one side access, other side trunk → no trunk.

> Exam trap: the native VLAN is untagged, all others are tagged.

### Also on the exam
- **ISL** was Cisco's old trunk protocol (encapsulates the whole frame); modern switches only do **802.1Q** (IEEE, 4-byte tag).
- **VTP** can copy the VLAN list between switches; a switch with a higher revision number can wipe VLANs, so many networks use VTP transparent or off.
- A native VLAN mismatch is logged by CDP (`%CDP-4-NATIVE_VLAN_MISMATCH`) and leaks traffic between the two VLANs. STP also runs per VLAN across trunks.
