# 16. Operations: SNMP, syslog, NTP, automation
Topology: ccna-reference with SRV1 as NMS/syslog/NTP.
Concepts: syslog-levels, snmp-versions, ntp, rest-json-ansible, sdn-controllers

## Worked example
Syslog levels 0-7 (emergency .. debug), UDP 514; SNMP GET/SET/TRAP, v3 auth/priv, UDP 161/162; NTP UDP 123, stratum. REST verbs vs CRUD, JSON structure reading, Ansible (agentless, SSH, YAML playbooks), controller-based vs traditional networking, northbound/southbound APIs.

## Facts to drill
- Syslog: 0 emergencies, 1 alerts, 2 critical, 3 errors, 4 warnings, 5 notifications, 6 informational, 7 debugging.
