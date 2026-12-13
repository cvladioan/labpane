### The idea
One physical server can run many virtual servers. The network still has to reach each of them, so you need to know how their traffic gets out.

### Hypervisors
- **Type 1 (bare metal)**: runs directly on the hardware. Examples: VMware ESXi, Microsoft Hyper-V, KVM. Used in data centers.
- **Type 2 (hosted)**: runs as an app on a normal OS. Examples: VirtualBox, VMware Workstation. Used on laptops.
- Docker is **not** a hypervisor; it is a container runtime.

### VMs vs containers
| | Virtual machine | Container |
|---|---|---|
| Has its own OS kernel | Yes, a full guest OS | No, shares the host kernel |
| Size / start time | GBs, minutes | MBs, seconds |
| Example | A Windows server VM | A Docker container running nginx |

### How a VM reaches the network
Each VM has a **virtual NIC (vNIC)** with its own MAC. vNICs plug into a **virtual switch** inside the hypervisor. The virtual switch uses the server's **physical NIC** as its uplink to the real switch.
- If VMs are in several VLANs, the physical switch port facing the server must be an **802.1Q trunk** carrying those VLANs.
- The VLAN for each VM is set on the virtual switch (port group), not inside the VM.

### Why virtualize
- **Consolidation**: many VMs share one server's CPU and RAM, so fewer, better-used servers.
- **Snapshots**: a saved point you can roll back to (not a real backup).
- **Live migration** (VMware **vMotion**): move a running VM to another host. The destination host's vSwitch and uplink trunk must carry the VM's VLAN too.

### Cloud
- The provider runs the hypervisors. **IaaS**: you get VMs and manage the OS yourself. **PaaS**: a platform/runtime for your code. **SaaS**: a finished application (e.g. web mail).
- A cloud VM's traffic is filtered by **security groups** / network ACLs and virtual networks, outside the VM and not on your switches.

### Why it works this way
Physical servers usually sit mostly idle, each running one application. A hypervisor lets one machine run many isolated operating systems by sharing out CPU, memory and storage, so the hardware is used properly and a new server takes minutes instead of a purchase order. Each VM still believes it has its own NIC, so the hypervisor runs a virtual switch that connects the virtual NICs to each other and to the physical uplinks, with VLANs just like a real switch.

Containers go one step further. They share the host's kernel and package only the application and its libraries, so they start in seconds and use far less memory. The trade-off is weaker isolation and the need for the same kernel type. Cloud providers sell this same pooling as a service, which is why the NIST traits (on-demand self-service, broad network access, resource pooling, rapid elasticity, measured service) describe what a cloud is.

### Worked example: two VMs on one server
A host runs VM-WEB in VLAN 10 and VM-DB in VLAN 20. The host has one physical NIC to switch port Gi0/10.

- The hypervisor's virtual switch has two port groups: VLAN 10 and VLAN 20.
- Traffic between VM-WEB and a user PC in VLAN 10 leaves the host tagged 10, so **Gi0/10 must be a trunk** allowing VLANs 10 and 20.
- VM-WEB to VM-DB is inter-VLAN traffic. It goes up the trunk to the router or SVI and comes back down the same trunk, even though both VMs share the same hardware.
- If Gi0/10 were an access port in VLAN 10, VM-DB would be cut off: its tagged frames would be dropped.

This is why server ports for virtualization hosts are trunks, and why a VM move to another host needs the VLAN to exist on that host's switch port too.

### Also on the exam
- (v1.1 only) **VRF** (virtual routing and forwarding) splits one router into several routing tables. The same IP ranges can be reused in different VRFs (common at service providers).
- Network functions also run as VMs (**NFV**): a virtual router (e.g. Catalyst 8000V, formerly CSR 1000v) or a virtual firewall (FTDv).
- A hypervisor's **virtual switch** connects VMs to each other and to the physical NIC; each VM has its own MAC address (often with the hypervisor vendor's OUI).
- Cloud **deployments**: **public** (shared by many customers), **private** (one organisation), **community** (several organisations with common needs), **hybrid** (private + public). The five NIST traits: **on-demand self-service** (create it yourself in a portal/API), **broad network access**, **resource pooling** (shared, multi-tenant hardware), **rapid elasticity** (scale up and down fast), **measured service** (metered, pay per use).
- Who manages what: IaaS = you patch the OS and apps; PaaS = you manage only your code; SaaS = you manage users, data and settings.
- Reaching a cloud: the **Internet** (cheap, no guarantee; add a VPN for privacy), a **site-to-site VPN**, or a **private WAN / direct connection** to the provider (dedicated, steady).
- Containers start from an **image** (the app with its libraries); an orchestrator such as **Kubernetes** starts, scales and restarts them across hosts. A VM's **vCPU** is a share of the host's CPU.
- A vSwitch is layer 2: VMs on one host and one VLAN talk inside the host; traffic between VLANs needs a router or L3 switch. Two NICs on one vSwitch (**NIC teaming**) give redundancy and bandwidth. After a live migration the host sends a frame from the VM's MAC on the new port so switches update their MAC tables.
- A snapshot is not a backup: it depends on the original disk on the same storage. Hypervisors make VM MACs from their vendor OUI (VMware `0050.56`).

> Exam traps: containers do not have their own kernel. A VM's MAC is not the server's MAC. Many VLANs on one host means a trunk.
