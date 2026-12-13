### The idea
Wi-Fi is a shared radio medium. You need to know the bands, which channels do not overlap, and how access points are managed.

### Bands
| Band | Non-overlapping channels | Notes |
|---|---|---|
| 2.4 GHz | **1, 6, 11** | Longer range, crowded, slower |
| 5 GHz | Many (20+) | Faster, shorter range |
| 6 GHz (Wi-Fi 6E/7) | Many clean channels | Needs 6E clients |

Neighbouring APs on 2.4 GHz should use 1, 6 and 11 so they do not interfere.

Measures: **RSSI** (received signal strength, e.g. −67 dBm is good for voice), **noise**, **SNR** (signal − noise; higher is better). **dBm** = power relative to 1 mW.

### Names
- **SSID**: the network name users see.
- **BSSID**: the MAC of the AP radio serving that SSID.
- BSS = one AP and its clients; ESS = several APs with the same SSID (roaming).

### AP architectures
| Type | Managed by | Notes |
|---|---|---|
| **Autonomous** | Each AP on its own | Small sites |
| **Lightweight** | A **WLC**, over **CAPWAP** tunnels | Central config, RF management (RRM), roaming |
| **Cloud-managed** | A cloud dashboard (e.g. Meraki) | Only management goes to the cloud |

CAPWAP: control (UDP 5246, encrypted) and data (UDP 5247) between AP and WLC.

### AP modes
**Local** (normal: serve clients, tunnel traffic to the WLC), **FlexConnect** (switch client traffic locally at a branch), **Monitor**, **Sniffer**, **Rogue detector**, **SE-Connect**, **Bridge**.

### Switch port for an AP
Lightweight AP in local mode → **access port** in the management VLAN. FlexConnect or autonomous AP serving several VLANs → **trunk**.
WLC ports: service port (out-of-band), distribution ports (data, often a LAG), console.

### Why it works this way
Wireless is one shared medium: every device in range on the same channel hears every transmission, and a radio cannot listen while it sends. So Wi-Fi cannot detect collisions the way old Ethernet did; it avoids them (CSMA/CA). A station listens, waits a random backoff, sends, and expects an ACK for every unicast frame. Anything that keeps the channel busy, such as a slow client or interference from a neighbour's AP, slows everyone on it.

That is why channel planning matters. In 2.4 GHz only channels 1, 6 and 11 do not overlap, so neighbouring APs must alternate between those three. 5 GHz has many more non-overlapping channels, so it handles dense areas better, while 2.4 GHz reaches further and passes walls more easily. Signal strength is measured in dBm on a log scale: every 3 dB halves or doubles the power, every 10 dB is a factor of ten.

### Worked example: plan channels for a corridor of 2.4 GHz APs
Five APs in a row, each overlapping only with its neighbours.

| AP | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| Channel | 1 | 6 | 11 | 1 | 6 |

1. No two neighbouring APs share a channel, so they do not have to wait for each other.
2. AP1 and AP4 both use channel 1, but they are far enough apart that their cells do not overlap (co-channel interference stays low).
3. If AP2 were on channel 3, it would overlap both channel 1 and channel 6 (adjacent channel interference), which is worse than sharing a channel.

A client 10 m from AP1 reads RSSI −55 dBm and noise −90 dBm, so SNR = 35 dB: excellent. In a far room it reads −78 dBm with the same noise: SNR 12 dB. That is too weak for voice (aim for about −67 dBm and 25 dB SNR), so add an AP there rather than raising power.

### Also on the exam
- **Wi-Fi generations**: 802.11b (2.4 GHz, 11 Mb/s), a (5 GHz, 54), g (2.4, 54), n = Wi-Fi 4 (both bands), ac = Wi-Fi 5 (5 GHz), ax = Wi-Fi 6/6E (2.4/5, and 6 GHz for 6E).
- 2.4 GHz channels are **20-22 MHz** wide and 5 MHz apart, so only **1, 6, 11** do not overlap. 5 GHz has many more non-overlapping channels.
- **BSS** = one AP and its clients; **ESS** = several BSSs with one SSID; **IBSS** = ad hoc, no AP. **SSID** is the network name, **BSSID** the AP radio's MAC for it.
- Wi-Fi is half duplex and cannot detect collisions while sending, so it uses **CSMA/CA** (wait, then send, expect an ACK).
- Signal quality: **RSSI** (received strength, e.g. -67 dBm is good for voice) and **SNR** (signal above noise; higher is better).
- Roaming with 802.1X is slow unless fast roaming (**802.11r** or **OKC**) is on. A WLC's **service port** is for out-of-band management; its distribution ports usually form a LAG (static, no LACP).
- **dBm** is power relative to 1 mW: 0 dBm = 1 mW, +3 dB doubles, +10 dB multiplies by 10 (20 dBm = 100 mW). Closer to 0 is stronger: -55 dBm beats -75 dBm. SNR = signal - noise (-65 and -90 → 25 dB).
- **Bridge/mesh** mode: APs link to a root AP over the air where cabling is hard.
- More power is not better: big cells cause co-channel interference and clients that cannot answer back. Prefer more APs at moderate power (RRM on the WLC tunes channels and power).
- **Monitor** mode only listens (rogue detection, no clients); **Sniffer** captures frames for an analyser. A FlexConnect AP that switches several VLANs locally needs a **trunk** port.
- Voice wants an SNR of about **25 dB** or more: -60 dBm signal with -68 dBm noise (SNR 8) is choppy even with full bars.
