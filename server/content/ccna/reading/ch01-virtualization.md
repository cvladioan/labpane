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

### Also on the exam
- (v1.1 only) **VRF** (virtual routing and forwarding) splits one router into several routing tables. The same IP ranges can be reused in different VRFs (common at service providers).
- Network functions also run as VMs (**NFV**): a virtual router (e.g. Catalyst 8000V, formerly CSR 1000v) or a virtual firewall (FTDv).
- A hypervisor's **virtual switch** connects VMs to each other and to the physical NIC; each VM has its own MAC address (often with the hypervisor vendor's OUI).

> Exam traps: containers do not have their own kernel. A VM's MAC is not the server's MAC. Many VLANs on one host means a trunk.
