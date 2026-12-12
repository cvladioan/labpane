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

### Also on the exam
- **XML** wraps data in tags: `<vlan>10</vlan>`. JSON uses objects `{}` and arrays `[]`. YAML uses indentation.
- **Ansible**: agentless, pushes over SSH, YAML playbooks. **Puppet**: agent, pulls from a server, its own declarative DSL. **Chef**: agent, Ruby-based recipes.
- Ansible words: the **inventory** lists the devices and groups; a **playbook** (YAML) holds plays and tasks; a second run that reports `changed=0` shows the tasks are idempotent.
- Terraform: `terraform plan` shows what would change, `terraform apply` makes it so.
- Git for network changes: history of who changed what, review before deploy, easy rollback.
