# Labpane

A split-screen AI tutor for hands-on IT learning. Chat on the left; on the right, a pane the tutor drives: an interactive network topology with packet animation and a per-hop header inspector, diagrams, a lesson-plan strip, a pinned question card, and a progress map that carries across sessions.

v1 covers CCNA. Linux and Kubernetes tracks, and SSH terminals into lab VMs, come next.

## How it works

- **Tutor**: Claude Code, run through the Claude Agent SDK, so it uses your Claude subscription. It has no shell or file access, only the tutor tools in `server/src/tutor.ts`.
- **Teaching loop**: review, probe, plan, teach, practice, record (see `server/src/prompt.ts`). One question per message, a three-rung hint ladder before any answer, faded worked examples for procedures, quick retrieval for facts, difficulty aimed at 70-85% right.
- **Spaced review**: every graded answer schedules the concept 1, 3, 7, 21 or 60 days out (wrong resets to 1 day, `server/src/review.ts`). The tutor opens sessions with what is due; the Progress tab shows accuracy, next review and a Start review button.
- **Break-fix scenarios**: the tutor plants a fault (kept server-side, never sent to the browser), sets matching show output on the devices and pins a ticket; you troubleshoot until you name the fault or give up.
- **Map**: Physical / L2 / L3 views (VLAN and trunk colouring, STP blocked ports and root bridges, IPs, OSPF adjacencies, HSRP and DR badges), per-device CLI output on click, and each device's MAC/ARP/NAT tables filling up as you step a trace. Built-in variants of the reference lab: `ccna-hsrp`, `ccna-etherchannel`, `ccna-ipv6`, `ccna-ospf-multiarea`, `ccna-wireless`.
- **Pane tools**: `show_topology`, `edit_topology`, `highlight`, `trace_packet`, `show_diagram`, `ask_question`, `clear_question`, `set_plan`, `record_understanding`, `get_reference`, `focus_tab`, `set_view`, `set_device_output`, `start_scenario`, `end_scenario`.
- **Storage**: SQLite in the data volume (sessions, chat, pane state, concept map). Claude Code's login and session history also live there (`/data/claude`).
- **Stack**: Fastify + WebSocket (server), React + React Flow + Mermaid (web), one Docker image.

## Run with Docker

```sh
docker compose up -d --build
docker builder prune -af          # the build cache is not needed afterwards
docker exec -it labpane claude    # one time: type /login, sign in, then /exit
```

Open http://localhost:3100 (the port is bound to 127.0.0.1; use an SSH tunnel from another machine).

Settings (environment in `compose.yaml`):

| Variable | Default | |
|---|---|---|
| `LABPANE_MODEL` | Claude Code's default | e.g. `claude-opus-5-5` |
| `LABPANE_EFFORT` | Claude Code's default | `low` to `max` |
| `LABPANE_PASSWORD` | unset | enables HTTP basic auth, user `labpane` |
| `LABPANE_MOCK` | unset | `1` replays a scripted lesson without calling Claude (for UI work) |

## Develop

```sh
cd server && npm i && LABPANE_MOCK=1 npm run dev   # API on :3100
cd web && npm i && npm run dev                      # UI on :5173, proxies /api
cd server && npm test                               # review scheduling + topology integrity
```

In mock mode, a message containing "fault" starts a scripted break-fix scenario and "give up" ends it.

## Study content

Track material lives in `server/content/<track>/` (study plan, exam topics, reference lab). The reference topology as data is in `server/src/topologies.ts`.
