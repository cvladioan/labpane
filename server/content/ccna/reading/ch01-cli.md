### The idea
Cisco routers and switches are configured from a command line (the CLI). You move between **modes**, and each mode allows different commands. Everything you type goes into the **running config** at once, but it is only kept after a reboot if you **save** it.

### The modes
| Prompt | Mode | Get there with | What you do there |
|---|---|---|---|
| `R1>` | User EXEC | (log in) | A few basic show commands |
| `R1#` | Privileged EXEC | `enable` | All show commands, ping, copy, reload |
| `R1(config)#` | Global config | `configure terminal` | Device-wide settings |
| `R1(config-if)#` | Interface config | `interface g0/1` | Settings for one port |

`exit` goes up one level, `end` (or Ctrl+Z) jumps back to `R1#`. Inside a config mode, put `do` in front of a show command: `do show ip interface brief`.

### Running vs startup config
- **running-config** in RAM: what the device uses right now.
- **startup-config** in NVRAM: what it loads at boot.
- Save with `copy running-config startup-config` (or `write memory`). Forget this and a reload loses your work.

### First-day setup of a switch
```
hostname SW1
enable secret Str0ng!
line con 0
 password C0nsole!
 login
interface vlan 99
 ip address 10.1.99.11 255.255.255.0
 no shutdown
ip default-gateway 10.1.99.1
no ip domain-lookup
copy running-config startup-config
```

### Handy tricks
- **Tab** completes a keyword, **?** lists what can come next.
- Commands can be shortened while they stay unique: `sh ip int br`.
- The `^` in an error points to where IOS stopped understanding you.
- Router interfaces start **shut down** (use `no shutdown`); switch ports start **up**.

> Exam traps: `enable secret` is hashed, `enable password` is not. A layer 2 switch needs `ip default-gateway` to be managed from another subnet.
