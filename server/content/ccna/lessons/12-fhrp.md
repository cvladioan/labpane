# 12. FHRP: HSRP / VRRP
Topology: ccna-fhrp.
Concepts: fhrp-purpose, hsrp-roles-priority, hsrp-virtual-mac, fhrp-failover

## Probe
- PC1's gateway is .254. Whose MAC is in PC1's ARP cache for .254?

## Worked example
R1 active (priority 110, preempt), R3 standby. Virtual MAC 0000.0c07.ac0a (HSRPv1 group 10). PC1 ARPs .254, R1 answers with the virtual MAC. R1 fails: hellos stop (3 s hello, 10 s hold), R3 becomes active and sends gratuitous ARP; switches relearn the virtual MAC on SW2's port towards R3. PC1's ARP cache does not change.
Show: show standby brief.

## Predict checkpoints
- MAC table entry for 0000.0c07.ac0a on SW1 before and after failover.

## Misconceptions to hunt
- Host ARP cache must be flushed on failover.
- Preempt is on by default in HSRP.

## Fault ideas
- Group number mismatch: both routers active.
- Preempt missing: R1 recovers but stays standby.

## Facts to drill
- HSRPv1 MAC 0000.0c07.acXX, v2 0000.0c9f.fXXX; VRRP 0000.5e00.01XX; GLBP Cisco load balancing.
