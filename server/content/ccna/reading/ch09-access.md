### The idea
Security starts with words and with locking down who can log in to devices.

### The vocabulary
- **Vulnerability**: a weakness (unpatched software, a default password).
- **Threat**: someone or something that could use it.
- **Exploit**: the actual method/code that uses the weakness.
- **Mitigation**: what reduces the risk (patching, ACLs, training).

Common attacks: phishing (social engineering), malware, DoS/DDoS, man-in-the-middle, password attacks (brute force, dictionary).

### Securing device access
```
enable secret Str0ng!Pass         (hashed; never "enable password")
service password-encryption       (hides other clear-text passwords, weakly)
username admin secret Str0ng!Pass
ip domain-name lab.local
crypto key generate rsa modulus 2048
line vty 0 4
 login local
 transport input ssh
 exec-timeout 10
```
Use **SSH**, never Telnet (clear text).

### AAA
**Authentication** (who are you), **Authorization** (what may you do), **Accounting** (what did you do), with a central server:
| | TACACS+ | RADIUS |
|---|---|---|
| Transport | TCP 49 | UDP 1812/1813 |
| Encrypts | Whole payload | Password only |
| AAA functions | Separate | Authn + authz combined |
| Typical use | Device admin logins | Network access (802.1X, VPN, Wi-Fi) |

**MFA** = two or more of: something you know, have, are.

### VPNs
- **Site-to-site**: gateway to gateway, whole networks, users need nothing (IPsec).
- **Remote access**: one user's device to the company (client or browser, SSL/TLS or IPsec).

> Exam trap: TACACS+ is TCP and encrypts everything; RADIUS is UDP and encrypts only the password.

### Also on the exam
- Restrict VTY access with a standard ACL: `access-list 10 permit 10.1.99.0 0.0.0.255`, then `line vty 0 15` / `access-class 10 in` and `transport input ssh`.
- SSH needs: `hostname`, `ip domain-name`, `crypto key generate rsa modulus 2048`, `ip ssh version 2`, a local user (`username admin secret ...`) and `login local` on the VTYs.
- Turn off unused services: `no ip http server`, `no cdp run` on edge ports, keep NTP authenticated.
- **IPsec** in brief (more in the VPN module): **ESP** (IP protocol 50) encrypts and authenticates; **AH** (51) only authenticates and breaks with NAT; **IKE** negotiates the keys. In **tunnel mode** the whole original packet is encrypted and a new outer IP header goes gateway to gateway. **GRE** tunnels without encryption.
- `login block-for 120 attempts 3 within 60` blocks logins for 120 s after 3 failures in 60 s (slows brute force). `exec-timeout 5 0` logs idle sessions out after 5 minutes.
- Keep a **local fallback** user: `aaa authentication login default group tacacs+ local` lets admins log in when the TACACS+ servers are unreachable.
- Lines take **`access-class 10 in`**; `ip access-group` is for interfaces. Every ACL ends with an implicit deny, so a management ACL must permit every admin subnet.
- AAA method lists are tried in order, but the next method is used only when a server **does not answer**; a server that rejects the password ends the login. Before `aaa new-model`, create a local user, or you can lock yourself out.
- Attack words: **DDoS** (flood from many machines), **man-in-the-middle** (relays and reads traffic, e.g. via ARP spoofing), **dictionary** (tries a word list) vs **brute force** (tries every combination). MFA factors: know (password, PIN), have (phone app, token), are (fingerprint).
