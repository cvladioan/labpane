# 7. OSPFv2 (then OSPFv3)
Topology: ccna-reference (OSPF view), later ccna-ospf-multiarea and ccna-ipv6.
Concepts: ospf-neighbor-states, ospf-hello-dead, ospf-router-id, ospf-dr-bdr, ospf-lsa-types, ospf-cost

## Probe
- R1 and R2 just got configured. What has to match for them to become neighbors?
- How does 192.168.10.0/24 end up in R2's routing table?

## Worked example
Sequence diagram + states: Down -> Init (hello received, my RID not listed) -> 2-Way (bidirectional) -> ExStart (master/slave by higher RID) -> Exchange (DBDs) -> Loading (LSR/LSU) -> Full.
- Hello 10 s / dead 40 s on broadcast; area, subnet/mask, auth, stub flags, MTU (stuck ExStart/Exchange) must match.
- RID: manual > highest loopback > highest active interface IP.
- DR/BDR on broadcast segments: highest priority then RID; R1-R2 /30 could use ip ospf network point-to-point to skip it.
- Type 1 router LSAs carry R1's links; SPF on R2 installs O 192.168.10.0/24 via 10.0.12.1, cost = sum of outgoing costs (ref BW 100 Mbps by default).
Show: show ip ospf neighbor, show ip ospf interface brief, show ip ospf database, show ip route ospf.

## Predict checkpoints
- R2 neighbor state if hello timers mismatch; if MTU mismatches.

## Misconceptions to hunt
- DR election is preemptive.
- Cost is hop count.

## Faded practice
- Multi-area (ccna-ospf-multiarea): learner predicts R2's O IA routes and which LSA types carry them (type 3 from ABR R1).

## Fault ideas
- Area mismatch on R2 G0/0: no neighbor, log %OSPF-4-ERRRCV.
- Passive-interface on R1 G0/1.
- Missing network statement for 192.168.20.0/24: R2 lacks that route.

## Facts to drill
- OSPF IP protocol 89, multicast 224.0.0.5 all routers, 224.0.0.6 DR/BDR.
- LSA 1 router, 2 network, 3 summary (ABR), 5 external (ASBR).
