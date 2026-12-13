### The idea
Automation tools and APIs exchange structured data, mostly **JSON**. Configuration management tools use that to keep many devices consistent.

### JSON rules
```json
{
  "hostname": "SW1",
  "vlans": [10, 20],
  "mgmt": { "ip": "10.1.99.11", "enabled": true },
  "location": null
}
```
- **Objects** `{ }` hold `"key": value` pairs; **arrays** `[ ]` hold lists.
- Keys and strings use **double quotes**.
- Values: string, number, `true`/`false`, `null`, object, array.
- Commas **between** items, **no** trailing comma.

Common errors: single quotes, unquoted keys, a trailing comma, a missing comma or bracket.
**YAML** is the same data written with indentation (used by Ansible). **XML** uses tags `<vlan>10</vlan>`.

### Configuration management tools
| Tool | Agent? | Language | Model |
|---|---|---|---|
| **Ansible** | **Agentless** (SSH) | YAML playbooks | Push |
| **Terraform** | Agentless (APIs) | HCL | Declarative infrastructure as code, keeps a **state file** |
| Puppet | Agent | Manifests | Pull |
| Chef | Agent | Ruby recipes | Pull |

Ideas to know: **infrastructure as code** (config in version-controlled files), **idempotent** (running twice changes nothing more), **configuration drift** (devices slowly differ from the standard).

### AI in network operations
- **Predictive AI**: forecasts from telemetry ("this link will saturate next week", anomaly detection).
- **Generative AI**: creates content (draft configs, summarise logs, explain output).
Always verify AI output before applying it.

### Why it works this way
Automation needs data that both humans and programs can read without guessing. CLI output is made for people: its layout changes between versions and is hard to parse reliably. JSON, XML and YAML describe the same thing in a structured way, as keys with values, lists, and nesting, so a script can ask for `interfaces[0].name` instead of cutting text. JSON is the default for REST APIs; YAML is easier for people to write, which is why Ansible playbooks use it.

Configuration management tools apply the same idea to configs. You describe the desired state in files kept in Git, and the tool makes devices match. Running it twice changes nothing the second time (idempotence), and any difference between the file and the device (drift) is visible and fixable.

### Worked example: the same interface in JSON and YAML
```json
{
  "interface": {
    "name": "GigabitEthernet0/1",
    "enabled": true,
    "ipv4": {"address": "10.0.12.1", "prefix": 30},
    "vlans": [10, 20, 30],
    "description": null
  }
}
```

```yaml
interface:
  name: GigabitEthernet0/1
  enabled: true
  ipv4:
    address: 10.0.12.1
    prefix: 30
  vlans:
    - 10
    - 20
    - 30
  description: null
```

1. Value types in the JSON: string (name), boolean (enabled, no quotes), object (ipv4), number (prefix), array (vlans), null.
2. In JSON all keys are in double quotes and there is no comma after the last item.
3. In YAML, indentation with spaces shows nesting and a dash starts each list item.
4. In Python, `json.loads(text)["interface"]["vlans"][1]` gives 20.

### Also on the exam
- **XML** wraps data in tags: `<vlan>10</vlan>`. JSON uses objects `{}` and arrays `[]`. YAML uses indentation.
- **Ansible**: agentless, pushes over SSH, YAML playbooks. **Puppet**: agent, pulls from a server, its own declarative DSL. **Chef**: agent, Ruby-based recipes.
- Ansible words: the **inventory** lists the devices and groups; a **playbook** (YAML) holds plays and tasks; a second run that reports `changed=0` shows the tasks are idempotent.
- Terraform: `terraform plan` shows what would change, `terraform apply` makes it so.
- Git for network changes: history of who changed what, review before deploy, easy rollback.
