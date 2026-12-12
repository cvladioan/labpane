### The idea
You need to **monitor** devices (SNMP, syslog) and **manage them securely** (SSH, SCP/SFTP).

### SNMP
The manager (NMS) polls agents on devices; agents can also send alerts on their own.
| Message | Direction |
|---|---|
| **Get / GetNext / GetBulk** | Manager reads values |
| **Set** | Manager changes a value |
| **Trap** | Agent alerts, no acknowledgement |
| **Inform** | Agent alerts, acknowledged |

Data lives in the **MIB**, identified by OIDs. Versions: v1/v2c use clear-text **community strings**; **SNMPv3** adds authentication and encryption (use it). UDP 161 (queries), 162 (traps).

### Syslog
Format: `%FACILITY-SEVERITY-MNEMONIC: text`, e.g. `%LINEPROTO-5-UPDOWN: ... changed state to down`.

| Level | Name |
|---|---|
| 0 | Emergency |
| 1 | Alert |
| 2 | Critical |
| 3 | Error |
| 4 | Warning |
| 5 | Notification |
| 6 | Informational |
| 7 | Debugging |

Memory hook: "**E**very **A**wesome **C**isco **E**ngineer **W**ill **N**eed **I**ce-cream **D**aily". Lower number = more serious. `logging host 10.1.99.20` sends logs to a server (UDP 514); `logging synchronous` on the console stops logs from breaking your typing.

### Secure access and file copy
SSH needs: hostname, `ip domain-name`, `crypto key generate rsa`, a local user, and on the vty lines `login local` + `transport input ssh`.
Copy files with **SCP** or **SFTP** (encrypted) instead of TFTP/FTP (clear text).

> Exam trap: traps are not acknowledged, informs are.

### Also on the exam
- SNMP: v2c uses a community string (`snmp-server community monitor ro 10` adds ACL 10). **SNMPv3** levels: **noAuthNoPriv** (username), **authNoPriv** (HMAC SHA/MD5 authentication), **authPriv** (authentication + encryption with AES/DES). Polls use UDP 161, traps UDP 162.
- Syslog: `logging host 10.1.99.5`, `logging trap informational` (sends severity 6 and more severe), `service timestamps log datetime msec`. Without **NTP**, timestamps across devices do not line up.
- Copy files with `copy flash:new.bin sftp://10.1.99.5/new.bin` (or scp:// / tftp://).
- Console tips: `logging synchronous` (under `line con 0`) reprints your half-typed line after a log message; `logging console warnings` limits what reaches the console; `logging buffered` keeps a local copy for `show logging`. Syslog servers listen on **UDP 514**.
- SCP server on IOS: `ip scp server enable` (needs SSH plus `aaa new-model` with exec authorization). Then `copy running-config scp:` or `copy flash:x.bin sftp://server/x.bin`.
