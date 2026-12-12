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
