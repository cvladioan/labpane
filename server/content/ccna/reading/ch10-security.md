### The idea
Wi-Fi traffic travels through the air, so it must be authenticated and encrypted. Know the WPA versions and Personal vs Enterprise.

### Generations
| | Encryption | Status |
|---|---|---|
| WEP | RC4 | Broken, never use |
| WPA | TKIP | Legacy |
| **WPA2** | **AES-CCMP** | Common |
| **WPA3** | AES-CCMP (GCMP-256 only in Enterprise 192-bit mode) | Newest; **PMF required** |

### Personal vs Enterprise
- **Personal (PSK)**: everyone shares one passphrase. WPA2 derives keys from the PSK with the 4-way handshake (vulnerable to offline dictionary attacks on a captured handshake). **WPA3-Personal uses SAE**, which resists those.
- **Enterprise (802.1X)**: each user logs in with their own credentials, checked by a **RADIUS** server using EAP.
  - **Supplicant** = client software
  - **Authenticator** = AP or WLC
  - **Authentication server** = RADIUS (e.g. Cisco ISE)

**PMF (802.11w)** protects management frames (stops deauth attacks). **OWE / Enhanced Open** encrypts open guest networks.

### Creating a WLAN on a WLC (GUI)
1. WLANs → Create new: profile name, **SSID**, ID.
2. General: enable it, map it to an **interface/VLAN**.
3. Security → Layer 2: WPA2 and/or WPA3, **PSK** (enter the key) or **802.1X** (choose the RADIUS server under AAA).
4. Apply, then check a client joins.

### Client cannot connect – check
Wrong PSK, wrong security type (WPA3-only vs an old client), RADIUS unreachable or rejecting, WLAN mapped to the wrong VLAN/no DHCP, weak signal.

> Exam traps: hiding the SSID and MAC filtering are not real security. WPA3-Personal = SAE.
