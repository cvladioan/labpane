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

### Why it works this way
You cannot watch every device all the time, so devices have to report and answer. Syslog is the device telling you something happened, with a severity from 0 (system unusable) to 7 (debug); you choose how much detail goes where, because a debug flood to the console can freeze a busy router. SNMP is a manager asking devices for values (Get), changing them (Set), or receiving unsolicited alerts (Trap, Inform). Values live in the MIB, a tree of numbered objects. Everything is only useful if the clocks agree, which is NTP's job: without it, logs from two routers cannot be put in order.

Security grew over versions: SNMPv1 and v2c send a community string in cleartext; SNMPv3 adds users, authentication and encryption. Likewise, file copies should use SCP or SFTP over SSH instead of TFTP or FTP.

### Worked example: set up logging and read a message
```
R1(config)# service timestamps log datetime msec
R1(config)# logging host 10.1.99.20
R1(config)# logging trap warnings
R1(config)# logging buffered 16384 informational
R1(config)# ntp server 10.1.99.1
```

A message arrives:
```
*Dec 13 09:41:07.312: %OSPF-5-ADJCHG: Process 1, Nbr 2.2.2.2 on GigabitEthernet0/1 from FULL to DOWN, Neighbor Down: Dead timer expired
```

1. Facility OSPF, severity **5** (notification), mnemonic ADJCHG.
2. It goes to the buffer (informational = 6 and lower numbers) but **not** to the syslog server, because `logging trap warnings` sends only severity 4 and lower (more serious).
3. The `*` before the time means the clock is not synchronised to NTP. Check `show ntp associations` until the server shows `*` (selected peer).
4. To have adjacency changes on the server too, use `logging trap notifications`.

### Also on the exam
- SNMP: v2c uses a community string (`snmp-server community monitor ro 10` adds ACL 10). **SNMPv3** levels: **noAuthNoPriv** (username), **authNoPriv** (HMAC SHA/MD5 authentication), **authPriv** (authentication + encryption with AES/DES). Polls use UDP 161, traps UDP 162.
- Syslog: `logging host 10.1.99.5`, `logging trap informational` (sends severity 6 and more severe), `service timestamps log datetime msec`. Without **NTP**, timestamps across devices do not line up.
- Copy files with `copy flash:new.bin sftp://10.1.99.5/new.bin` (or scp:// / tftp://).
- Console tips: `logging synchronous` (under `line con 0`) reprints your half-typed line after a log message; `logging console warnings` limits what reaches the console; `logging buffered` keeps a local copy for `show logging`. Syslog servers listen on **UDP 514**.
- SCP server on IOS: `ip scp server enable` (needs SSH plus `aaa new-model` with exec authorization). Then `copy running-config scp:` or `copy flash:x.bin sftp://server/x.bin`.
