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

### Also on the exam
- **NETCONF** uses SSH (port 830) and XML; **RESTCONF** uses HTTPS with XML or JSON. Both read and write data described by **YANG** models.
- REST verbs: GET read, POST create, PUT replace, PATCH change part, DELETE remove. Always check the status code and re-read (GET) to verify a change.
- Planes: control (builds tables), data (forwards), management (SSH, SNMP, CLI).
- REST is **stateless**: every request carries its own authentication (e.g. a token), and the server keeps no session. The `Content-Type` header says the body's format (e.g. `application/json`); `Accept` says what you want back.
- **Intent-based networking**: you state the outcome ("guests only reach the Internet"); the controller turns it into device configs and keeps checking the network still matches (assurance).
- In SD-Access, **ISE** supplies identity and policy; Catalyst Center is the controller.
