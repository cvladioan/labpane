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


### Why it works this way
Anyone within range can capture wireless frames, so all protection has to come from authentication and encryption. WEP and WPA with TKIP were broken because of weak key handling, which is why WPA2 (AES-CCMP) and now WPA3 are required. With a pre-shared key, everyone who knows the passphrase can join. WPA2-Personal also lets an attacker who captured the 4-way handshake guess the passphrase offline. WPA3-Personal's SAE removes that offline attack, and Protected Management Frames stop fake disconnect frames.

Enterprise mode gives each user their own login through 802.1X: the AP (or WLC) only passes EAP messages between the client and a RADIUS server, and opens the port when the server says yes. Each user gets unique keys, and a leaver's account can be disabled without changing anything on other devices.

### Worked example: a WPA3 change breaks some clients
The WLAN "CORP" was WPA2-Personal. An admin changes it to WPA3-Personal only. New laptops connect; two older scanners and a 2018 phone cannot.

1. The old devices do not support SAE (and possibly not PMF), so they cannot complete the WPA3 handshake. The WLC log shows association attempts but failed authentication.
2. Options:
   - Set the WLAN to **WPA2/WPA3 transition mode**, so old devices use WPA2 and new ones WPA3 on the same SSID.
   - Or create a separate WPA2 SSID for legacy devices, ideally in its own VLAN with restricted access.
3. On the WLC GUI: WLANs → CORP → Security → Layer 2: enable both WPA2 and WPA3 policies, keep AES, set PMF to Optional (Required would lock out WPA2 clients).
4. Test with one legacy device, then check the client list for the protocol each device uses.

### Also on the exam
- **EAP methods**: **EAP-TLS** needs certificates on both client and server; **PEAP** uses only a server certificate and the user's password inside a TLS tunnel. The AP/WLC is the authenticator, the **RADIUS** server checks credentials.
- **WEP** (RC4, weak IVs) and **WPA/TKIP** (also RC4) are broken. WPA2 uses AES-CCMP. WPA3 requires AES-CCMP (**CCMP-128**) and PMF; **GCMP-256** is only for WPA3-Enterprise 192-bit mode.
- A captured WPA2-PSK handshake allows an **offline dictionary attack**; long random passphrases or **WPA3-SAE** stop it.
- A client that associates but gets 169.254.x.x has a VLAN/DHCP problem behind the WLC, not a radio problem. Weak signal: check **RSSI** and **SNR**.
- Guest WLANs: separate VLAN, ACL or firewall allowing only DHCP/DNS/Internet, client isolation (peer-to-peer blocking).
- RADIUS uses **UDP 1812** (authentication) and **1813** (accounting).
- On a WLC GUI: WLAN > Security > Layer 2 = WPA+WPA2 (or WPA3), then **Auth Key Mgmt** = PSK (enter the passphrase) or 802.1X.
- Hiding the SSID (no broadcast) is not security: clients reveal it in probe requests. WPA2/WPA3 **transition mode** lets old clients join while new ones use WPA3.
- **Rogue detection**: APs scan off-channel (or in monitor mode) for APs that are not yours.
- Clients validate the RADIUS server's certificate; after a certificate change, devices that do not trust the new CA refuse to join.
- **Evil twin**: a fake AP with your SSID. Clients that validate the RADIUS server certificate (802.1X) refuse it. **Deauth attacks** (spoofed deauthentication frames) are stopped by **PMF**.
- **MAC filtering** is weak: MACs travel in clear text and are easy to spoof. A WPA2 passphrase is 8-63 characters; long and random resists dictionary attacks.
- WLC GUI tabs: **General** (SSID, enable, interface/VLAN), **Security > Layer 2** (WPA2/WPA3, PSK or 802.1X), **Security > AAA Servers** (pick the RADIUS server for 802.1X). A RADIUS server can also assign a VLAN per user (VLAN override).
- If RADIUS logs show nothing for a failed login, the request never arrived: check reachability from the WLC and the shared secret.

> Exam traps: hiding the SSID and MAC filtering are not real security. WPA3-Personal = SAE.
