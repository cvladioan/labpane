> This module is on the old v1.1 exam only. It is useful background, but you can skip it for v2.0.

### NTP
Keeps device clocks in sync, so logs from different devices line up. **Stratum** = distance from the reference clock (stratum 1 is directly attached to an atomic/GPS clock; lower is better).
```
ntp server 10.1.99.123
show ntp status
```
A router can also serve time: `ntp master 3`.

### QoS in one page
When a link is congested, QoS decides what goes first.
1. **Classify and mark** traffic as close to the source as possible (DSCP in the IP header, e.g. **EF = 46** for voice; CoS in the 802.1Q tag). The **trust boundary** is where the network starts believing those markings.
2. **Queue**: **LLQ** gives voice a strict priority queue, plus bandwidth guarantees for other classes.
3. **Police** (drop or re-mark excess traffic) or **shape** (buffer excess and send it later).
4. **WRED** drops some TCP packets early as queues fill, to avoid all flows slowing at once.

Voice needs low **delay** (< 150 ms), low **jitter** (< 30 ms) and low **loss** (< 1%).

### TFTP and FTP
| | TFTP | FTP |
|---|---|---|
| Transport | UDP 69 | TCP 20/21 |
| Login | None | Username/password (clear text) |
| Use | Simple file copy to/from devices | Bigger transfers |

FTP uses a separate data connection, which makes it awkward through firewalls and NAT. Prefer SCP/SFTP today.
