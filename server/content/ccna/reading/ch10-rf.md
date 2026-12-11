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
