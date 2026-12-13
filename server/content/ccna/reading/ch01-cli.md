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
- **Ctrl+Shift+6** breaks out of a running ping, traceroute or name lookup.
- `no ip domain-lookup` stops IOS treating a typo as a hostname and waiting for DNS.

### Commands to know
- `show running-config` (`show run`): the config in use. `show startup-config`: the saved one.
- `show version`: IOS version, uptime, memory and the **config register**.
- `show ip interface brief`: one line per interface with IP and up/down status.
- `erase startup-config` (or `write erase`) then `reload` = start with a blank config.
- Console password: `line con 0`, `password X`, `login`. Remote (Telnet/SSH) lines are `line vty 0 4`.


### Why it works this way
IOS splits commands into modes so one wrong keystroke cannot change the device. User EXEC lets you look. Privileged EXEC (`enable`) lets you look at everything and run disruptive commands like `reload`. Global configuration changes the device, and sub-modes (interface, line, router) scope each change to one thing. The prompt always tells you where you are, so read it before you type.

Changes go into the running config in RAM straight away; there is no "apply" button. That is powerful and dangerous: a mistake is live at once, but a `reload` without saving throws away both your mistakes and your good work. Saving to NVRAM (`copy running-config startup-config`) is a separate, deliberate step, which is also what lets you recover from a bad change by reloading.

### Worked example: first five minutes on a new switch
You console into a factory-new switch and want it named, protected and saved.

```
Switch> enable
Switch# configure terminal
Switch(config)# hostname SW1
SW1(config)# enable secret Cl@ss2027
SW1(config)# line console 0
SW1(config-line)# password C0nsole!
SW1(config-line)# login
SW1(config-line)# exit
SW1(config)# no ip domain-lookup
SW1(config)# end
SW1# copy running-config startup-config
```

Notice how the prompt changes at each step: `>` user, `#` privileged, `(config)#` global, `(config-line)#` line. The hostname changes as soon as you press Enter. `no ip domain-lookup` stops a typo like `sh0w` from freezing the session while the switch tries to resolve it as a hostname. If you skipped the last line and the power failed, the switch would come back as "Switch" with no passwords.

### Also on the exam
- More modes: `line con 0` / `line vty 0 4` give `R1(config-line)#`. `disable` goes from R1# back to R1>. Typing `interface fa0/6` while in Fa0/5 jumps straight to the new port.
- Memory: **ROM** (POST, bootstrap, ROMmon), **flash** (IOS image, `show flash:`), **NVRAM** (startup-config), **RAM** (running-config). Boot order: POST, bootstrap, IOS from flash, startup-config from NVRAM; with no startup-config you get the setup dialogue.
- Config register: **0x2102** normal boot; **0x2142** skips the startup-config (password recovery: break into ROMmon, `confreg 0x2142`, boot, `copy startup-config running-config`, set a new secret, `config-register 0x2102`, save). `copy startup-config running-config` **merges**, it does not replace. `copy running-config tftp:` backs up to a server.
- Interface basics: `ip address 192.168.10.1 255.255.255.0`, `description Link to SW1`, `speed 100`, `duplex full`, `interface range fa0/1 - 24`, `default interface g0/1` (back to defaults). Status in `show ip interface brief`: **administratively down/down** = shutdown typed; **down/down** = cable or far end; **up/down** = layer 2 problem (encapsulation, keepalives). `show interfaces g0/1` gives counters, speed and duplex; `show interfaces status` shows err-disabled ports on a switch.
- Output filters: `| include`, `| begin`, `| section`. `terminal length 0` stops --More-- paging. `show history`, `show clock`, `show users`, `show flash:`. Other everyday shows: `show ip route`, `show mac address-table`, `show vlan brief`, `show cdp neighbors`.
- Lines: `exec-timeout 5 0` (idle logout), `logging synchronous` (reprints your line after log messages). `banner motd #text#` shows a message before login.
- Shortcuts: **Ctrl+A** start of line, **Ctrl+E** end, **Ctrl+P**/Up previous command, **Ctrl+N**/Down next. Secret hash types: 5 = MD5, 8 = PBKDF2, **9 = scrypt**; type 7 is the weak `service password-encryption` scheme.

> Exam traps: `enable secret` is hashed, `enable password` is not. A layer 2 switch needs `ip default-gateway` to be managed from another subnet.
