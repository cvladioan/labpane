# 15. Wireless principles and client connectivity
Topology: ccna-wireless.
Concepts: wlan-architectures, capwap, ssid-vlan-mapping, wpa2-wpa3, rf-channels

## Probe
- LAPTOP sends a packet to SRV1. Where does it get tunnelled, and where does VLAN 30 appear?

## Worked example
Lightweight AP in local mode: CAPWAP control (UDP 5246) and data (UDP 5247) to WLC1. 802.11 frame from LAPTOP -> AP1 encapsulates in CAPWAP to 192.168.99.5 -> WLC1 bridges onto VLAN 30 (SSID CORP) -> trunk -> R1 G0/0.30.
2.4 GHz non-overlapping 1/6/11; 5 GHz many channels. WPA2-Enterprise 802.1X with RADIUS; WPA3 SAE.

## Fault ideas
- WLC dynamic interface for VLAN 30 missing on the trunk allowed list.

## Facts to drill
- CAPWAP UDP 5246/5247; AP modes local, FlexConnect, monitor, sniffer, bridge.
