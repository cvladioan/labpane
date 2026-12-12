### The idea
Most network problems start at layer 1: the cable, the optic, or speed and duplex settings. You need to pick the right medium and read the error counters.

### Media
| Medium | Use | Max distance |
|---|---|---|
| Copper UTP (Cat5e/6): 100BASE-TX, **1000BASE-T** | PCs, phones, APs | 100 m |
| Multimode fiber (LED/VCSEL) | Inside a building, between racks | ~300–550 m |
| Single-mode fiber (laser) | Between buildings, long links | kilometres |

Straight-through cable for PC↔switch. Crossover used to be needed for switch↔switch, but **auto-MDIX** now fixes that automatically.

### Speed and duplex
- Both ends should **auto-negotiate**, or both be set by hand to the same values.
- If one end is hard-set and the other is on auto, the auto side often falls back to **half duplex** → **duplex mismatch**: the link works but is slow, with late collisions on the half side and CRC errors on the full side.
- A hard-set `speed 100` means the port only links at 100 Mbps: a NIC that cannot do that speed gets no link.
- 1000BASE-T uses all **four pairs**; a damaged pair can leave a gigabit link stuck at 100 Mbps.
- Commands: `speed 100`, `duplex full`, `description Uplink to CORE1` (interface mode). `show interfaces status` gives one line per switch port (VLAN, duplex, speed).

### Reading `show interfaces`
| Counter | Usually means |
|---|---|
| CRC / input errors | Bad cable, connector, optic or interference (layer 1) |
| Runts | Frames under 64 bytes (collisions, bad NIC) |
| Giants | Frames over the max size (MTU or jumbo mismatch) |
| Late collisions | Duplex mismatch or cable too long |
| Output drops | Congestion: more traffic than the link can send |

Status lines: `up/up` fine · `up/down` layer 1 OK, layer 2 problem · `down/down` cable or far end · `administratively down` someone typed `shutdown`.


### Also on the exam
- Fibre: **multimode (MMF)** for short runs inside a building (e.g. 1000BASE-**SX**), **single-mode (SMF)** for long runs (1000BASE-**LX**, 10GBASE-LR). Common connector **LC**; modules are **SFP** (1G) and **SFP+** (10G).
- Copper UTP reaches 100 m. Auto-MDIX lets straight cables work between like devices.
- **err-disabled**: the switch shut the port to protect the network (port security, BPDU guard, link flap). Find the reason with `show interfaces status err-disabled` or the log, fix it, then `shutdown` / `no shutdown`.
- **PoE** powers phones and APs over the cable: 802.3af (PoE) 15.4 W, **802.3at (PoE+) 30 W**, 802.3bt up to 60/90 W.
- Error counters: **runts** (too short), **giants** (too long), **CRC/input errors** (bad cable, noise, duplex mismatch), **late collisions** (duplex mismatch on the half-duplex side).

> Exam traps: CRC errors without collisions = check the cable first. Output drops are a capacity problem, not a cable problem.
