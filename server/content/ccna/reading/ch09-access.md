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
