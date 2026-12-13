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


### Why it works this way
Auto-negotiation exists so two ends agree on the best speed and duplex both support, with no one setting anything. It works by exchanging fast link pulses when the cable comes up. When one side is hard-set, it stops sending those pulses. The auto side can still sense the speed from the signal, but it cannot learn the duplex, so the standard tells it to assume half duplex at 10/100 Mbps. That is the root of the classic duplex mismatch: the link comes up, pings work, but the half-duplex side sees the other side's traffic as collisions.

Counters are how an interface tells you what went wrong at Layer 1 and 2. CRC errors mean frames arrived damaged (cabling, interference, or the far side of a mismatch). Late collisions mean a collision after the first 64 bytes, which should never happen on a correct full-duplex link, so they point straight at a duplex mismatch or a cable that is too long.

### Worked example: a slow link to a server
Users say the file server on SW1 Gi0/5 is slow. On SW1:

```
SW1# show interfaces gi0/5 | include duplex|collisions|CRC
  Half-duplex, 100Mb/s, media type is 10/100/1000BaseTX
     0 runts, 0 giants, 0 throttles
     0 input errors, 0 CRC, 0 frame, 0 overrun, 0 ignored
     1734 output errors, 1290 collisions, 0 interface resets
     0 babbles, 1287 late collision, 0 deferred
```

Read it in order. Half duplex at 100 Mb/s on a gigabit port means negotiation did not finish. Late collisions on this side mean the other side is sending while this side thinks the wire is free, so the server must be hard-set to 100/full. Fix it by making both sides match: either set the server NIC back to auto, or set `speed 100` and `duplex full` on Gi0/5. Then clear counters and check that late collisions stay at zero.

### Also on the exam
- Fibre: **multimode (MMF)** for short runs inside a building (e.g. 1000BASE-**SX**), **single-mode (SMF)** for long runs (1000BASE-**LX**, 10GBASE-LR). Common connector **LC**; modules are **SFP** (1G) and **SFP+** (10G).
- Copper UTP reaches 100 m. Auto-MDIX lets straight cables work between like devices.
- **err-disabled**: the switch shut the port to protect the network (port security, BPDU guard, link flap). Find the reason with `show interfaces status err-disabled` or the log, fix it, then `shutdown` / `no shutdown`.
- **PoE** powers phones and APs over the cable: 802.3af (PoE) 15.4 W, **802.3at (PoE+) 30 W**, 802.3bt up to 60/90 W.
- Error counters: **runts** (too short), **giants** (too long), **CRC/input errors** (bad cable, noise, duplex mismatch), **late collisions** (duplex mismatch on the half-duplex side).

> Exam traps: CRC errors without collisions = check the cable first. Output drops are a capacity problem, not a cable problem.
