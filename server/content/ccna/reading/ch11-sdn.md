### The idea
Instead of configuring each device by hand, a **controller** holds the policy and programs the devices. You talk to the controller through **APIs**.

### The three planes
| Plane | Job | Example |
|---|---|---|
| **Management** | How you manage the device | SSH, SNMP, APIs |
| **Control** | Decides where traffic should go | OSPF, STP, ARP |
| **Data (forwarding)** | Actually moves the packets | Switching frames, routing packets |

SDN centralises (part of) the control and management planes in a controller.

### Traditional vs controller-based
| Traditional | Controller-based |
|---|---|
| Box by box, CLI | Policy defined once, pushed to many devices |
| Config drift, slow changes | Consistent, automated, API-driven |

Cisco examples: **Catalyst Center** (formerly DNA Center) for campus, **SD-Access** fabric, SD-WAN Manager (vManage) for WAN.
- **Underlay**: the physical IP network (routing).
- **Overlay**: virtual tunnels/networks built on top (e.g. VXLAN in SD-Access).
- **Fabric**: the whole thing working as one system.

### APIs
- **Northbound**: apps/scripts → controller (usually **REST**).
- **Southbound**: controller → devices (NETCONF, RESTCONF, OpenFlow, CLI/SSH).

### REST basics
| Verb | CRUD |
|---|---|
| GET | Read |
| POST | Create |
| PUT / PATCH | Update (replace / modify) |
| DELETE | Delete |

Status codes: **200** OK, **201** Created, **202** Accepted (queued), **204** No content, **400** Bad request, **401** Unauthorized, **403** Forbidden, **404** Not found, **500** Server error.

> Exam trap: northbound goes up to the apps, southbound goes down to the devices.

### Why it works this way
In a traditional network every device runs its own control plane: each router builds its own table and is configured one box at a time over the CLI. That does not scale, and it makes consistent policy hard. Controller-based networking centralises the control and management logic. The controller holds the view of the whole network, and administrators state what they want (intent) instead of typing per-device commands. The controller turns that into device configuration through southbound interfaces such as NETCONF, RESTCONF or the CLI, while apps and scripts talk to the controller through a northbound REST API.

REST works over HTTP because every language and tool already speaks it. A URL names the resource, the verb says what to do with it, the status code says what happened, and JSON carries the data.

### Worked example: read a REST call and its reply
A script asks a controller for its devices:

```
GET https://controller.lab.local/api/v1/network-device
Accept: application/json
X-Auth-Token: eyJhbGciOi...

HTTP/1.1 200 OK
Content-Type: application/json
{"response": [
  {"hostname": "SW1", "managementIpAddress": "10.1.99.11", "reachabilityStatus": "Reachable"},
  {"hostname": "R1",  "managementIpAddress": "10.1.99.1",  "reachabilityStatus": "Unreachable"}
]}
```

1. GET = read. The token in the header proves the script logged in earlier (usually with a POST to an auth URL).
2. 200 means success. A 401 would mean a missing or expired token, a 404 a wrong URL.
3. The body is a JSON object with one key, "response", whose value is an array of two objects.
4. To change something the script would use POST (create), PUT or PATCH (update) or DELETE.

### Also on the exam
- **NETCONF** uses SSH (port 830) and XML; **RESTCONF** uses HTTPS with XML or JSON. Both read and write data described by **YANG** models.
- REST verbs: GET read, POST create, PUT replace, PATCH change part, DELETE remove. Always check the status code and re-read (GET) to verify a change.
- Planes: control (builds tables), data (forwards), management (SSH, SNMP, CLI).
- REST is **stateless**: every request carries its own authentication (e.g. a token), and the server keeps no session. The `Content-Type` header says the body's format (e.g. `application/json`); `Accept` says what you want back.
- **Intent-based networking**: you state the outcome ("guests only reach the Internet"); the controller turns it into device configs and keeps checking the network still matches (assurance).
- In SD-Access, **ISE** supplies identity and policy; Catalyst Center is the controller.
