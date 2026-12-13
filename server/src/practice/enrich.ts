// Deep-understanding layer for generated questions (question redesign, 2026-12).
// Templates keep producing their scenario; this adds what every question must teach:
//  - a reason that explains the mechanism, with the evidence that proves it,
//  - a note on every wrong option: what you would see if THAT were the cause,
//  - for troubleshooting: a second step that asks for the fix.
import type { PracticeItem } from './types.js';
import type { Rng } from './rng.js';

interface Cause {
  m: RegExp; // matches the option text
  sign: string; // what you would see if this were the cause
  why: string; // the mechanism
  fix?: string; // what to do about it (second step)
}

// Troubleshooting causes, matched on the option text the templates use.
const CAUSES: Cause[] = [
  // ts-host-config
  { m: /^The default gateway is the wrong address/, sign: 'a gateway outside the PC\'s own subnet, or not the router\'s address; local hosts work, remote ones fail', why: 'Every packet to another subnet goes to the gateway\'s MAC. A gateway that is not the router (or is outside the subnet) means remote traffic has nowhere to go.', fix: 'Set the default gateway to the router\'s VLAN 10 interface address' },
  { m: /^The subnet mask is wrong/, sign: 'a mask shorter than the router\'s, so some remote addresses fall inside the PC\'s range and it ARPs for them directly', why: 'The PC decides local or remote with its own mask. Too short a mask makes nearby subnets look local, so it ARPs for those hosts and nobody answers.', fix: 'Set the mask to match the router\'s interface prefix' },
  { m: /^The PC's IP address is in the wrong subnet/, sign: 'an address outside the router\'s subnet, so even the gateway is "remote" to the PC', why: 'A host must sit in the same subnet as its gateway; otherwise it cannot even reach the gateway at layer 2.', fix: 'Give the PC an address inside the VLAN 10 subnet (or use DHCP)' },
  { m: /^No DNS server/, sign: 'DNS 0.0.0.0 or missing: pinging by IP works, names fail', why: 'Names are turned into addresses by DNS before any packet is sent. With no DNS server, every name lookup fails while IP traffic still works.', fix: 'Configure a DNS server address on the PC (or in the DHCP pool)' },
  { m: /^The PC settings are fine/, sign: 'IP, mask, gateway and DNS all consistent with the router\'s interface', why: 'When every host setting checks out, the fault is further along: switch port, VLAN, router or server.', fix: 'Leave the PC alone and check the switch port, the router and the server' },
  // ts-vlan-trunk
  { m: /is in VLAN \d+ instead of VLAN \d+$/, sign: 'the port listed under the wrong VLAN in show vlan brief', why: 'An access port carries exactly one VLAN. In the wrong one, the PC is in another broadcast domain and never reaches its gateway.', fix: 'switchport access vlan <right VLAN> on the PC\'s port' },
  { m: /is not allowed on the trunk/, sign: 'the VLAN missing from "Vlans allowed on trunk"', why: 'A trunk only carries VLANs in its allowed list. Frames of any other VLAN are dropped at the trunk.', fix: 'switchport trunk allowed vlan add <VLAN> on the trunk' },
  { m: /^Native VLAN mismatch/, sign: 'different native VLANs on the two ends (and CDP %NATIVE_VLAN_MISMATCH logs)', why: 'Untagged frames land in each side\'s own native VLAN. With different natives, those frames end up in the wrong VLAN and STP blocks them.', fix: 'Set the same switchport trunk native vlan on both ends' },
  { m: /does not exist on SW1, so its ports are inactive/, sign: 'the VLAN missing from show vlan brief, and its ports gone from the list', why: 'A port assigned to a VLAN that is not in the VLAN database is inactive: it forwards nothing until the VLAN exists.', fix: 'Create the VLAN (vlan <id>) on SW1' },
  { m: /is not trunking \(dynamic auto/, sign: 'no trunk in show interfaces trunk; administrative mode dynamic auto, operational mode access', why: 'dynamic auto only answers DTP; it never asks. If the far end is also auto (or access), no trunk forms.', fix: 'switchport mode trunk on Gi0/1 (and on the far end)' },
  // ts-routing
  { m: /has no route back to/, sign: 'the forward route present on R1, but no route to the source subnet on R2', why: 'A ping needs two working paths. The request arrives, but the reply has no route back and is dropped.', fix: 'Add a route on R2 back to 192.168.10.0/24 (via 10.0.12.1)' },
  { m: /^R1 has no route (at all )?to 192\.168\.30\.0\/24/, sign: 'no S or O entry for 192.168.30.0/24 on R1 and no ip route line', why: 'Without a matching route (and no default), R1 drops the packet and sends ICMP unreachable: ping shows U.', fix: 'Add ip route 192.168.30.0 255.255.255.0 10.0.12.2 on R1' },
  { m: /uses next hop 10\.0\.12\.6, which R1 cannot reach/, sign: 'an ip route line in the config but no S entry in the routing table', why: 'A static route is installed only if its next hop is reachable. 10.0.12.6 is outside R1\'s /30, so the route never enters the table.', fix: 'Fix the next hop to 10.0.12.2' },
  { m: /\(the server LAN\) is shut down/, sign: 'administratively down on the LAN interface, and no C route for its subnet', why: 'A shut interface has no connected route; packets for that LAN are dropped at R2.', fix: 'no shutdown on R2 G0/0' },
  { m: /^The routers are fine: check PC1/, sign: 'routes in both directions and every interface up/up', why: 'When the routers can route both ways, the fault is at the edge: the host\'s gateway, mask or firewall.', fix: 'Check PC1\'s default gateway and mask' },
  // ts-ospf-neighbor
  { m: /^Hello\/dead timers do not match$/, sign: 'different Hello/Dead values in show ip ospf interface', why: 'Hello and dead timers are carried in every hello and must match exactly, or the hello is ignored.', fix: 'Set the same ip ospf hello-interval (and dead-interval) on both sides' },
  { m: /^The interfaces are in different areas$/, sign: 'different Area numbers on the two interfaces', why: 'The area ID is in the hello header; routers in different areas on one link discard each other\'s hellos.', fix: 'Put both interfaces in the same area' },
  { m: /^The two interfaces are in different subnets$/, sign: 'Internet Address values in different subnets', why: 'On broadcast links OSPF checks the subnet and mask in the hello; different subnets never become neighbours.', fix: 'Readdress one side into the same /30' },
  { m: /passive, so it sends no hellos/, sign: '"No Hellos (Passive interface)" on one side', why: 'A passive interface still advertises its subnet but sends and accepts no hellos, so no neighbour can form on it.', fix: 'no passive-interface on that interface' },
  { m: /^MTU mismatch/, sign: 'IP MTU values that differ, and the neighbour stuck in EXSTART/EXCHANGE', why: 'Hellos pass, so the neighbour appears, but database description packets larger than the other side\'s MTU are refused.', fix: 'Set the same MTU on both interfaces (or ip ospf mtu-ignore)' },
  { m: /^Both routers have the same router ID$/, sign: 'the same Router ID on both sides (and DUP_RTRID logs)', why: 'Router IDs must be unique; a router ignores hellos that carry its own ID.', fix: 'Set a unique router-id and clear ip ospf process' },
  { m: /^Authentication is on only on R2$/, sign: 'an authentication line on one side only', why: 'Authentication type and key are checked on every OSPF packet; a mismatch drops the hellos.', fix: 'Configure the same authentication on both sides' },
  // ts-dhcp
  { m: /^There is no ip helper-address on G0\/0\.20/, sign: 'a remote DHCP server and no helper on the client-facing interface', why: 'DISCOVER is a broadcast; routers do not forward broadcasts unless the receiving interface has ip helper-address.', fix: 'ip helper-address 10.9.9.9 on G0/0.20' },
  { m: /^ip helper-address is on G0\/1/, sign: 'a helper on the uplink, none on the client subinterface', why: 'The helper acts on broadcasts that ARRIVE on its interface. The clients\' broadcasts arrive on G0/0.20.', fix: 'Move ip helper-address to G0/0.20' },
  { m: /^Every address in the pool is excluded$/, sign: 'excluded-address covering the whole pool range', why: 'Excluded addresses are never offered; with all of them excluded there is nothing to lease.', fix: 'Shrink the excluded range (for example .1 to .10)' },
  { m: /DHCP snooping drops the OFFERs$/, sign: 'snooping enabled and the uplink toward the server untrusted', why: 'DHCP snooping drops server messages (OFFER, ACK) that arrive on untrusted ports.', fix: 'ip dhcp snooping trust on SW1\'s uplink to R1' },
  { m: /^The pool network \(192\.168\.21\.0\)/, sign: 'a pool network that differs from the interface subnet', why: 'The router picks the pool that matches the receiving interface\'s subnet; no matching pool means no OFFER.', fix: 'Set network 192.168.20.0 255.255.255.0 in the pool' },
  { m: /^The default-router is wrong$/, sign: 'clients with addresses but no way off the subnet', why: 'A wrong default-router still gives clients an address; it only breaks remote traffic.', fix: 'Set default-router to the gateway address' },
  // ts-nat
  { m: /^G0\/0 is missing ip nat inside$/, sign: 'no ip nat inside on the LAN interface and an empty translation table', why: 'NAT only translates packets that go from an inside interface to an outside one.', fix: 'ip nat inside on G0/0' },
  { m: /^ACL 1 does not match the inside hosts' subnet$/, sign: 'access-list 1 permitting a different subnet than the LAN', why: 'Only sources permitted by the NAT ACL are translated; others go out untranslated and get no reply.', fix: 'Make ACL 1 permit the inside subnet' },
  { m: /^inside and outside are swapped/, sign: 'ip nat outside on the LAN side and ip nat inside on the ISP side', why: 'Direction matters: translation happens inside to outside. Swapped, the LAN traffic never matches.', fix: 'Swap the ip nat inside / outside commands' },
  { m: /^overload is missing/, sign: 'a small pool without overload: only as many hosts as pool addresses at once', why: 'Without overload each inside host needs its own public address until its translation times out.', fix: 'Add overload to the ip nat inside source command' },
  { m: /^There is no default route$/, sign: 'translations present but no route toward the ISP', why: 'NAT changes addresses; it does not route. Without a route out, translated packets are still dropped.', fix: 'Add a default route toward the ISP' },
  // ts-acl
  { m: /^The deny for the whole subnet comes first/, sign: 'a broad deny above a specific permit', why: 'ACLs are read top down and stop at the first match. The broad deny matches first, so the permit below never runs.', fix: 'Move the host permit above the subnet deny' },
  { m: /^The implicit deny at the end blocks everyone else$/, sign: 'no permit ip any any at the end', why: 'Every ACL ends with an invisible deny any; anything not permitted is dropped.', fix: 'Add permit ip any any at the end' },
  { m: /applied outbound on the LAN interface/, sign: 'ip access-group ... out on the interface where the hosts are', why: 'Direction is from the router\'s view. Hosts\' traffic ENTERS the LAN interface, so an outbound ACL there never sees it.', fix: 'Apply the ACL inbound on G0/0' },
  { m: /with wildcard 0\.0\.0\.255, which matches the whole subnet$/, sign: 'a host address paired with a /24 wildcard', why: 'The wildcard decides which bits must match. 0.0.0.255 ignores the last octet, so the "host" line matches the whole subnet.', fix: 'Use host <address> (wildcard 0.0.0.0)' },
  { m: /^Extended ACLs must be placed close to the destination$/, sign: '(never a fault: extended ACLs belong near the source)', why: 'Extended ACLs match source, destination and port, so they go near the source to drop traffic early.' },
  // ts-ipv6
  { m: /^ipv6 unicast-routing is missing/, sign: 'no ipv6 unicast-routing line: the router neither forwards IPv6 nor sends RAs', why: 'Without ipv6 unicast-routing, IOS acts as an IPv6 host: it keeps its addresses but routes nothing.', fix: 'ipv6 unicast-routing' },
  { m: /address is in a different \/64 than R1 G0\/0$/, sign: 'the PC\'s first four hextets differ from the router\'s', why: 'An IPv6 LAN is one /64. A host outside it cannot use the router as an on-link gateway.', fix: 'Give the PC an address in the router\'s /64 (or let SLAAC do it)' },
  { m: /^PC1's gateway .* is not R1/, sign: 'a gateway that is neither R1\'s global address nor its link-local', why: 'Hosts normally learn the router\'s link-local from the RA; a typed gateway that no router owns sends traffic nowhere.', fix: 'Use fe80::1 (R1\'s link-local) as the gateway, or let RAs set it' },
  { m: /^R1 has no route to 2001:db8:ffff::\/48$/, sign: 'no ipv6 route covering the server prefix', why: 'Routing needs a matching prefix; with no route and no default, R1 drops the packet.', fix: 'Add ipv6 route 2001:db8:ffff::/48 2001:db8:0:12::2' },
  { m: /^RAs are suppressed on G0\/0/, sign: 'ipv6 nd ra suppress all on the LAN interface: hosts keep only fe80:: and no gateway', why: 'Hosts build their global address and learn their gateway from RAs. Suppressed RAs leave them with nothing.', fix: 'no ipv6 nd ra suppress all on G0/0' },
  // ts-errdisable
  { m: /^Port security saw too many or unknown MACs/, sign: '%PM-4-ERR_DISABLE: psecure-violation', why: 'With violation mode shutdown, one MAC too many err-disables the whole port.', fix: 'Remove the extra device, then shutdown / no shutdown' },
  { m: /^BPDU guard: a switch was plugged into a PortFast edge port$/, sign: '%SPANTREE-2-BLOCK_BPDUGUARD', why: 'Edge ports expect end devices. A BPDU means a switch was connected, so BPDU guard shuts the port to protect STP.', fix: 'Remove the switch (or make the port a proper uplink), then shutdown / no shutdown' },
  { m: /^The link went up and down too often/, sign: '%PM-4-ERR_DISABLE: link-flap', why: 'A link that flaps repeatedly destabilises the network, so the switch disables it.', fix: 'Replace the cable or NIC, then shutdown / no shutdown' },
  { m: /^Too many DHCP packets: DHCP snooping rate limit exceeded/, sign: '%PM-4-ERR_DISABLE: dhcp-rate-limit', why: 'ip dhcp snooping limit rate caps DHCP packets per second on untrusted ports to stop starvation attacks.', fix: 'Find the flooding host, then shutdown / no shutdown (raise the limit only if the traffic is legitimate)' },
  { m: /^DAI rate limit exceeded/, sign: '%PM-4-ERR_DISABLE: arp-inspection', why: 'DAI limits ARP packets per second on untrusted ports (15 pps by default) and err-disables ports that exceed it.', fix: 'Find the ARP source, then shutdown / no shutdown (or raise ip arp inspection limit rate)' },
  // ts-etherchannel
  { m: /^The allowed VLAN lists differ between the member ports$/, sign: 'different switchport trunk allowed vlan lines on the members', why: 'All members of a bundle must carry the same VLANs; a member that differs is suspended.', fix: 'Configure the same allowed list on both members (or on the Port-channel)' },
  { m: /^The member ports have different speeds$/, sign: 'different speed lines on the members', why: 'A bundle shares load across identical links; a member at another speed is suspended.', fix: 'Set the same speed on both members' },
  { m: /^One member is an access port and the other a trunk$/, sign: 'switchport mode access on one member and trunk on the other', why: 'Members must share the same switchport mode.', fix: 'Make both members trunks (configure it on the Port-channel)' },
  { m: /^The native VLAN differs between the member ports$/, sign: 'different native vlan lines', why: 'Native VLAN is part of the trunk settings every member must share.', fix: 'Set the same native VLAN on both members' },
  { m: /^The member ports are in different access VLANs$/, sign: 'different switchport access vlan lines', why: 'Access members must be in the same VLAN.', fix: 'Put both members in the same access VLAN' },
  { m: /^The member ports have different duplex settings$/, sign: 'duplex full on one member, half on the other', why: 'Duplex must match on every member.', fix: 'Set full duplex on both members' },
  { m: /^EtherChannel supports only one active link$/, sign: '(never true: up to 8 active links)', why: 'LACP bundles up to 8 active links.' },
  // ts-fhrp
  { m: /^They cannot hear each other's hellos/, sign: 'both routers Active for the same group', why: 'Each router becomes Active when it hears no better router. Two Actives means the hellos are not getting through.', fix: 'Repair the link/VLAN between them or allow the HSRP multicast' },
  { m: /^Preempt is not configured on R1$/, sign: 'the higher-priority router staying Standby after it returns', why: 'HSRP does not take back the Active role by default; only preempt lets a better router take over.', fix: 'standby <group> preempt on R1' },
  { m: /^The group numbers do not match$/, sign: 'different group numbers in the standby commands', why: 'Routers only cooperate within the same group number.', fix: 'Use the same group number on both routers' },
  { m: /^The HSRP versions differ/, sign: 'standby version 2 on one router only', why: 'v1 and v2 use different multicast addresses and packet formats, so they never see each other.', fix: 'Use the same standby version on both' },
  { m: /^Interface tracking \(track \+ decrement\) is missing/, sign: 'the Active router keeping its priority after its uplink fails', why: 'Without tracking, HSRP only watches the LAN side. A dead uplink does not lower the priority, so traffic is black-holed.', fix: 'Track the uplink and decrement the priority (with preempt on the peer)' },
  { m: /^The virtual IPs differ/, sign: 'different standby ... ip addresses', why: 'A group has one virtual IP; different ones make two separate gateways.', fix: 'Configure the same virtual IP on both routers' },
  { m: /^Hosts must use the virtual IP as their default gateway/, sign: 'PCs pointing at a router\'s real address', why: 'Only the virtual IP moves to the new Active router. A real address dies with its router.', fix: 'Set the hosts\' gateway (DHCP default-router) to the virtual IP' },
  // ts-ops
  { m: /^logging trap \d only sends severity 0-\d/, sign: 'a logging trap level lower (more severe) than the messages you expect', why: 'logging trap N sends level N and everything more severe (lower numbers). Link up/down is level 5.', fix: 'logging trap notifications (5) or higher' },
  { m: /^The community string does not match/, sign: 'a community that differs only in case', why: 'Community strings are compared exactly, including case.', fix: 'Use the same community string on the NMS and the router' },
  { m: /does not permit the NMS address$/, sign: 'the SNMP ACL permitting another subnet', why: 'An ACL on the community limits which managers may poll; others are ignored, so polls time out.', fix: 'Permit the NMS address in the ACL' },
  { m: /^SCP server is not enabled or AAA authorization is missing/, sign: 'SSH works but copy scp: is refused', why: 'SCP rides on SSH but needs ip scp server enable and exec authorization.', fix: 'ip scp server enable and aaa authorization exec default local' },
  { m: /^No NTP: the clocks are not synchronised/, sign: 'timestamps that differ between devices', why: 'Each device stamps logs with its own clock; without NTP they drift apart.', fix: 'Configure NTP on every device and service timestamps log datetime' },
  { m: /^The community is read-only \(RO\)/, sign: 'reads work, sets fail', why: 'An RO community only answers Get requests; Set needs write access.', fix: 'Use an RW community (or SNMPv3 with write access)' },
  { m: /^Traps are not enabled/, sign: 'a trap destination but no snmp-server enable traps', why: 'snmp-server host says where to send traps; enable traps says which to send. With none enabled, nothing is sent.', fix: 'snmp-server enable traps' },
  { m: /^Syslog uses UDP 514 by default, so it is blocked$/, sign: 'a firewall that allows only TCP 514', why: 'Standard syslog is UDP 514.', fix: 'Allow UDP 514 through the firewall' },
  // ts-device-access
  { m: /^No RSA key/, sign: '"SSH Disabled" in show ip ssh', why: 'SSH needs an RSA key pair; generating it enables SSH.', fix: 'crypto key generate rsa modulus 2048' },
  { m: /^No local user exists/, sign: 'login local with no username lines', why: 'login local checks the local user database; an empty database lets nobody in.', fix: 'username admin secret <password>' },
  { m: /^The VTY lines only allow Telnet/, sign: 'transport input telnet', why: 'transport input lists the protocols the VTY lines accept.', fix: 'transport input ssh on the VTY lines' },
  { m: /^No local fallback/, sign: 'a method list with only group tacacs+', why: 'The next method is only used when a server does not answer; with no next method, an unreachable server means no login.', fix: 'aaa authentication login default group tacacs+ local' },
  { m: /on the VTY lines does not permit the admin subnet$/, sign: 'an access-class ACL that misses the admin subnet', why: 'access-class filters who may open a VTY session; everyone else times out.', fix: 'Permit the admin subnet in the VTY ACL' },
  { m: /^Configure ip domain-name/, sign: '"Please define a domain-name first"', why: 'The RSA key is named from hostname + domain name, so both must exist first.', fix: 'ip domain-name lab.local, then generate the key' },
  { m: /^Give the user privilege 15/, sign: 'the user landing at > with no known enable secret', why: 'Users start at privilege 1 unless their account says otherwise.', fix: 'username <name> privilege 15 secret <password>' },
  { m: /^Use enable secret \(hashed\) instead/, sign: 'enable password in clear text', why: 'enable password is stored in clear text (or weak type 7); enable secret is hashed.', fix: 'no enable password, then enable secret <password>' },
  // ts-api
  { m: /^The auth token is missing or expired/, sign: '401 Unauthorized', why: '401 means the server does not know who you are: no token, or an expired one.', fix: 'Request a new token and send it in the X-Auth-Token header' },
  { m: /^The request body is not valid JSON/, sign: '400 Bad Request with a parse error', why: '400 means the request itself is malformed; a JSON syntax error is the usual cause.', fix: 'Fix the JSON (double quotes, no trailing comma)' },
  { m: /^The ID or URL path does not exist$/, sign: '404 Not Found', why: '404 means the resource at that URL does not exist.', fix: 'Check the URL path and the ID' },
  { m: /^The account is authenticated but not authorised/, sign: '403 Forbidden with a valid token', why: '403 means the server knows who you are but you may not do this.', fix: 'Use an account with the right role' },
  { m: /^GET only reads: creating needs POST$/, sign: 'a GET with a body and nothing created', why: 'GET reads; POST creates. A body on a GET is ignored.', fix: 'Send it with POST' },
  { m: /^The Content-Type header is missing or wrong/, sign: '415 Unsupported Media Type', why: 'The server cannot read a body it does not recognise.', fix: 'Send Content-Type: application/json' },
  { m: /^A server-side error/, sign: '500 for every request from every client', why: '5xx codes are the server\'s fault, not the request\'s.', fix: 'Report it to the controller team and retry later' },
  { m: /^Rate limit hit/, sign: '429 Too Many Requests', why: 'The API limits calls per time window.', fix: 'Add a delay and back-off, then retry' },
  // ts-wireless
  { m: /^Older clients do not support WPA3/, sign: 'only older devices failing on a WPA3-only WLAN', why: 'WPA3-only WLANs need SAE support in the client; older clients have only WPA2.', fix: 'Use WPA2/WPA3 transition mode' },
  { m: /^Overlapping 2\.4 GHz channels/, sign: 'neighbouring APs on channels other than 1, 6 and 11', why: '2.4 GHz channels are 5 MHz apart but about 20 MHz wide; only 1, 6 and 11 do not overlap.', fix: 'Put neighbouring APs on 1, 6 and 11' },
  { m: /^The AP cannot discover the WLC/, sign: 'a lightweight AP in another subnet with no option 43 or DNS record', why: 'A lightweight AP must find its controller; across subnets it needs DHCP option 43 or DNS.', fix: 'Add DHCP option 43 or a CISCO-CAPWAP-CONTROLLER DNS record' },
  { m: /^The WLC cannot reach the RADIUS server/, sign: '"RADIUS server not responding" in the WLC log', why: '802.1X needs the authenticator to reach RADIUS; with no answer every login fails.', fix: 'Fix reachability, the shared secret or the UDP 1812 filter' },
  { m: /has no working DHCP or is missing on the trunk to the WLC$/, sign: 'clients associate but get no address on one WLAN only', why: 'Association is radio; the address comes from the WLAN\'s VLAN behind the WLC.', fix: 'Fix the VLAN on the trunk or its DHCP server' },
  { m: /^The WLAN is centrally switched/, sign: 'local resources lost when the branch WAN goes down', why: 'Central switching tunnels client traffic to the WLC; with the WAN down, it has nowhere to go.', fix: 'Enable FlexConnect local switching for that WLAN' },
  { m: /^5 GHz has shorter range/, sign: 'good signal near the AP, nothing behind walls', why: 'Higher frequencies lose more power through walls.', fix: 'Add an AP or allow 2.4 GHz' },
  { m: /^Web-auth session timeout is short/, sign: 'regular web login prompts on a web-auth WLAN', why: 'Web-auth WLANs re-authenticate when the session timeout expires.', fix: 'Raise the session or idle timeout' },
  { m: /^An evil-twin rogue AP/, sign: 'an unknown AP broadcasting your SSID', why: 'Clients join any AP with a known SSID unless they verify the network (802.1X with server certificate checks).', fix: 'Locate and contain the rogue; use 802.1X' },
];

const causeOf = (o: string) => CAUSES.find((c) => c.m.test(o));

/** Adds reasons, per-option notes and (for troubleshooting) a fix step to a generated item. */
export function enrich(type: string, withFix: Omit<PracticeItem, 'id'>, r: Rng): Omit<PracticeItem, 'id'> {
  // A template may attach fixCmd (the exact fix to type); it never reaches the learner as data.
  const { fixCmd, ...it } = withFix as typeof withFix & { fixCmd?: { prompt: string; answer: string[] } };
  if (it.parts?.length) return { ...it, parts: it.parts.map((p) => (p.notes ? p : predictNotes(type, p as Omit<PracticeItem, 'id'>))) };
  if (it.type !== 'mcq' || !it.options || typeof it.answer !== 'number') return predictNotes(type, it);
  const right = it.options[it.answer];
  const rc = causeOf(right);
  const infos = it.options.map(causeOf);
  if (!rc || infos.some((x) => !x)) return predictNotes(type, it);
  const notes = it.options.map((o, i) => (i === it.answer ? '' : `If it were this, you would see ${infos[i]!.sign}. Look again at the evidence.`));
  const explain = `${rc.why} The evidence: ${rc.sign}.`;
  const base = { ...it, notes, explain, shape: 'diagnose' as const, concept: type };
  // Templates that know the exact command ask for it typed: recall of the fix, not recognition.
  if (fixCmd) {
    const lines = it.prompt.trimEnd().split('\n');
    const ask = /\?$/.test(lines[lines.length - 1]) && !lines[lines.length - 1].startsWith('```') ? lines.pop()! : 'What is the most likely cause?';
    return {
      ...base,
      prompt: lines.join('\n'),
      parts: [
        { type: 'mcq', prompt: ask, options: it.options, answer: it.answer, notes, explain },
        { type: 'short', kind: 'text', prompt: fixCmd.prompt, answer: fixCmd.answer, explain: `${fixCmd.answer[0]}. ${rc.why}` },
      ],
    } as Omit<PracticeItem, 'id'>;
  }
  // Second step: the fix, chosen among the fixes of the causes on offer.
  const others = [...new Set(infos.map((x) => x!.fix).filter((f): f is string => !!f && f !== rc.fix))];
  if (!rc.fix || others.length < 2) return base;
  const fixOpts = r.shuffle([rc.fix, ...r.shuffle(others).slice(0, 3)]);
  const fixNotes = fixOpts.map((f) => (f === rc.fix ? '' : `That fixes a different fault: ${infos.find((x) => x?.fix === f)?.sign ?? 'another cause'}.`));
  // The scenario stays on top; its closing question becomes step 1.
  const lines = it.prompt.trimEnd().split('\n');
  const ask = /\?$/.test(lines[lines.length - 1]) && !lines[lines.length - 1].startsWith('```') ? lines.pop()! : 'What is the most likely cause?';
  return {
    ...base,
    prompt: lines.join('\n'),
    parts: [
      { type: 'mcq', prompt: ask, options: it.options, answer: it.answer, notes, explain },
      { type: 'mcq', prompt: 'What fixes it?', options: fixOpts, answer: fixOpts.indexOf(rc.fix), notes: fixNotes, explain: `${rc.fix}. ${rc.why}` },
    ],
  } as Omit<PracticeItem, 'id'>;
}

// Predict-style templates: notes for their fixed distractors, keyed by option text.
const PREDICT: Record<string, [RegExp, string][]> = {
  'ts-errdisable': [
    [/no errdisable/, 'There is no such interface command. An err-disabled port comes back with shutdown / no shutdown, or errdisable recovery.'],
    [/clear port-security/, 'That clears learned secure MACs; it does not re-enable an err-disabled port.'],
    [/Reload/, 'No reload needed: shutdown / no shutdown on the port, or errdisable recovery, brings it back.'],
  ],
  'dhcp-snoop-dai': [
    [/forwarded to the clients/, 'Server messages (OFFER/ACK) are dropped on untrusted ports. That is the whole point of snooping.'],
    [/port becomes trusted/, 'Trust is only ever set by an admin (ip dhcp snooping trust). An attack never promotes a port.'],
    [/real server is disabled/, 'The switch only filters frames on its own ports; it cannot disable a remote server.'],
    [/switch drops it$/, 'Client messages (DISCOVER, REQUEST) are allowed on untrusted ports; only server messages are blocked.'],
    [/err-disabled/, 'This event does not err-disable the port. Only a rate-limit violation, or storm-control action shutdown, does that.'],
    [/answered by the switch/, 'The switch is not a DHCP server here; it only filters. The DISCOVER goes on to the real server.'],
    [/update their ARP caches/, 'That is exactly the spoofing DAI stops: the ARP is checked against the binding table and dropped.'],
    [/gateway is shut down/, 'DAI drops the bad ARP; it does nothing to the real gateway.'],
    [/learns a new binding/, 'Bindings come only from real DHCP exchanges that snooping watched, never from ARP.'],
    [/dropped forever/, 'Storm control filters only the excess broadcast traffic, and only while it stays above the level.'],
    [/only logs/, 'The default action filters (drops) the excess; logging alone is not an action.'],
    [/^DHCP snooping$/, 'DHCP snooping filters IPv4 DHCP server messages, not IPv6 Router Advertisements.'],
    [/^BPDU guard$/, 'BPDU guard reacts to STP BPDUs, not to IPv6 RAs.'],
    [/^Port security$/, 'Port security limits MAC addresses; it does not look at RAs.'],
    [/no ip dhcp snooping. on the access/, 'Snooping is enabled per VLAN; the fix is to trust the port the real server sits behind.'],
    [/port-security. on Gi0\/1/, 'Port security on the uplink would limit MACs there; the OFFERs are dropped because Gi0/1 is untrusted.'],
    [/^Enable DAI$/, 'DAI checks ARP; it would not make DHCP OFFERs pass.'],
  ],
  'wlan-security': [
    [/with TKIP|TKIP only/, 'TKIP is the old WPA stopgap, deprecated. WPA2 uses AES-CCMP.'],
    [/^WEP/, 'WEP is broken and can be cracked in minutes. Never use it.'],
    [/^WPA3-Enterprise with RADIUS$|^WPA3-Enterprise$|^WPA2-Enterprise$|802.1X with RADIUS/, 'Enterprise means per-user logins through RADIUS; it fits staff, not one shared passphrase or a guest portal.'],
    [/long PSK/, 'A PSK is one shared passphrase for everyone; it cannot use each employee\'s own credentials.'],
    [/MAC filtering/, 'MAC addresses are sent in clear and easy to spoof; MAC filtering is not authentication.'],
    [/^RC4$/, 'RC4 is the WEP/TKIP cipher. WPA2 uses AES-CCMP.'],
    [/GCMP-256 only/, 'GCMP-256 comes with WPA3 (192-bit mode); WPA2 uses AES-CCMP.'],
    [/^Rogue APs$/, 'Rogue AP detection is a WLC/WIPS feature, not part of SAE.'],
    [/^Jamming$/, 'Jamming is RF interference; no encryption protects against it.'],
    [/^MAC spoofing$/, 'SAE protects the passphrase exchange, not MAC addresses.'],
    [/^Supplicant$/, 'The supplicant is the client device asking for access.'],
    [/^Authentication server$/, 'The authentication server is RADIUS (e.g. ISE), which checks the credentials.'],
    [/^Certificate authority$/, 'A CA issues certificates; it is not one of the three 802.1X roles.'],
    [/^WPA3-Personal$/, 'WPA3-Personal is strong, so it is not the weakest option here.'],
  ],
  'json-read': [
    [/^Object$/, 'An object is { ... }. This value starts with [ , so it is an array (whose elements happen to be objects).'],
    [/^String$/, 'A string is in double quotes; this value is in square brackets.'],
    [/^Number$/, 'A number has no brackets or quotes.'],
    [/^"true"$/, 'In quotes it would be a string. JSON booleans are bare lowercase true/false.'],
    [/^null$/, 'null is a separate value; the field here holds a boolean.'],
    [/^(true|false)$/, 'Read the value in the JSON again: it is the other boolean.'],
    [/trailing comma/i, 'Look at the end of the object: there is no comma before the closing brace.'],
    [/double quotes$/, 'Check the quotes: are they double quotes, and are keys quoted?'],
    [/comma is missing/, 'Count the commas: each key/value pair here is separated properly.'],
    [/key is not in double quotes/, 'Check the keys: are they all in double quotes?'],
    [/Nothing, it is valid/, 'A JSON parser would reject this. Check quotes, commas and brackets.'],
  ],
  'fhrp-standby': [
    [/^Both, they load-balance/, 'One HSRP group has exactly one active router. Load sharing needs a second group.'],
    [/^Neither, the group is down/, 'The State column shows Active or Standby, so the group is up.'],
    [/^R1 \(this router\)/, 'R1 shows "local" in the Active column only when it is the active router. Check where "local" is.'],
    [/^The router at/, 'Check the Active column: "local" means R1 itself is active.'],
    [/priority port/, 'There is no such thing. P stands for preempt.'],
    [/passive/, 'HSRP has no passive mode. P stands for preempt.'],
    [/learned from the peer/, 'Priority is set locally on each router. P stands for preempt.'],
    [/^\d+\.\d+\.\d+\.\d+$/, 'That is one router\'s own address. If that router fails, hosts lose their gateway. Hosts use the virtual IP.'],
  ],
  'ts-stp': [
    [/^Yes: "This bridge is the root"/, 'The output does not say "This bridge is the root": Root ID and Bridge ID differ and there is a root port.'],
    [/^No: the root ID differs/, 'The output says "This bridge is the root", Root ID equals Bridge ID, and there is no root port.'],
    [/lowest MAC on the network/, 'One switch\'s output cannot show every MAC on the network. Read Root ID vs Bridge ID instead.'],
    [/Cannot tell without show cdp/, 'show spanning-tree already says it: compare Root ID with Bridge ID, and look for a root port.'],
    [/^Gi0\/5$/, 'Gi0/5 is an edge port (Desg FWD, P2p Edge): it is forwarding to a host.'],
    [/^Gi0\/[12]$/, 'That port is the Root port (Root FWD): SW3\'s best path to the root. The blocking one is marked Altn BLK.'],
    [/RSTP never blocks/, 'RSTP blocks redundant paths too; it calls them alternate ports (Altn BLK).'],
    [/priority 32769|priority 28673/, 'Priorities must be multiples of 4096, and it would have to be LOWER than the root\'s to win.'],
    [/cost 1$/, 'Cost changes which path is best to the root; it does not make this switch the root.'],
    [/portfast$/, 'PortFast is for edge ports; it has nothing to do with the root election.'],
    [/priority 0$/, 'SW3 is already root, so no change is needed.'],
    [/priority \d+$/, 'Only a priority lower than the current root\'s bridge ID makes SW3 root.'],
    [/^Nothing: SW3 already is root/, 'SW3 is not root now: the output shows a root port and a different Root ID.'],
  ],
  'local-or-remote': [
    [/itself$/, 'Only a destination inside your own subnet is ARPed directly. Work out the subnet range from the mask first.'],
    [/default gateway/, 'The gateway is only used for destinations outside your own subnet. Check whether the destination falls inside your range.'],
    [/ffff\.ffff\.ffff/, 'A ping is unicast. Broadcast is only the ARP request, and the PC still has to decide whose MAC it needs.'],
    [/DNS query/, 'The destination is already an IP address, so there is nothing to look up.'],
  ],
  'trunk-pass': [
    [/^Dropped/, 'A trunk drops only VLANs missing from its allowed list. Check the list again.'],
    [/untagged/, 'Only the native VLAN crosses untagged. Compare the VLAN with the native VLAN number.'],
    [/tag, VLAN 1$/, 'A frame keeps its own VLAN ID in the tag. VLAN 1 is just the default native VLAN.'],
    [/tag, VLAN \d+$/, 'Allowed, non-native VLANs are tagged with their own ID. Check whether this VLAN is the native one or not allowed.'],
  ],
  'etherchannel-modes': [
    [/^Forms, using PAgP/, 'PAgP needs at least one side in desirable, and both sides must run PAgP.'],
    [/^Forms, using LACP/, 'LACP needs at least one side in active, and both sides must run LACP.'],
    [/^Forms, with no negotiation/, 'on only bundles with on at the other end.'],
    [/LACP and PAgP do not (mix|talk)/, 'Check which protocol each mode belongs to: active/passive are LACP, desirable/auto are PAgP.'],
    [/both sides only wait/, 'passive and auto only answer. Look for a side that actively asks.'],
    [/on only works with on/, 'This applies only when one side is set to on.'],
  ],
  'stp-guard': [
    [/err-disabled/, 'Only BPDU guard err-disables. Root guard and loop guard block the port only while the problem lasts.'],
    [/[Rr]oot-inconsistent/, 'Root guard only reacts to superior BPDUs: a better root trying to appear behind this port.'],
    [/straight to forwarding/, 'PortFast skips listening and learning, but guards still act on BPDUs.'],
    [/Nothing changes/, 'Check whether the event in the question is exactly the one this feature watches for.'],
    [/listening and learning/, 'Listening and learning happen when a port first comes up without PortFast. This port is already up, or has PortFast, and the event does not restart those states.'],
    [/BPDUs are ignored/, 'Only BPDU filter makes a port ignore BPDUs. Look at which feature is configured.'],
  ],
  'port-security': [
    [/err-disabled|shuts? down/i, 'Only violation mode shutdown (the default) err-disables the port.'],
    [/syslog|counter/, 'restrict drops, logs and counts; protect only drops silently.'],
    [/dropped silently|only dropped/, 'protect drops without logging; restrict also logs and counts.'],
    [/^Nothing/, 'Count the MACs against the maximum: a violation happens only beyond it.'],
  ],
};
const PREDICT_SHAPE: Record<string, PracticeItem['shape']> = { 'ts-errdisable': 'fix', 'dhcp-snoop-dai': 'predict', 'wlan-security': 'justify', 'json-read': 'explain', 'fhrp-standby': 'explain', 'ts-stp': 'explain' };
function predictNotes(type: string, it: Omit<PracticeItem, 'id'>): Omit<PracticeItem, 'id'> {
  const rules = PREDICT[type];
  if (!rules || it.type !== 'mcq' || !it.options) return it;
  const notes = it.options.map((o, i) => (i === it.answer ? '' : rules.find(([m]) => m.test(o))?.[1] ?? ''));
  return notes.some(Boolean) ? { ...it, notes, shape: it.shape ?? PREDICT_SHAPE[type] ?? 'predict', concept: it.concept ?? type } : it;
}

/** Attach per-option notes to an MCQ (computed from the option text) plus optional shape/concept. */
export function noted<T extends Omit<PracticeItem, 'id'>>(it: T, note: (opt: string) => string, extra: Partial<PracticeItem> = {}): T {
  if (it.type !== 'mcq' || !it.options) return { ...it, ...extra };
  return { ...it, ...extra, notes: it.options.map((o, i) => (i === it.answer ? '' : note(o))) };
}
