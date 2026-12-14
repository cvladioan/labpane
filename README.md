# Labpane

A split-screen AI tutor for hands-on IT learning. Chat on the left; on the right, a pane the tutor drives: an interactive network topology with packet animation and a per-hop header inspector, diagrams, a lesson-plan strip, a pinned question card, and a progress map that carries across sessions.

v1 covers CCNA. Linux and Kubernetes tracks, and SSH terminals into lab VMs, come next.

## How it works

- **Tutor**: Claude Code, run through the Claude Agent SDK, so it uses your Claude subscription. It has no shell or file access, only the tutor tools in `server/src/tutor.ts`.
- **Teaching loop**: probe, plan, teach, practice, record (see `server/src/prompt.ts`).
- **Pane tools**: `show_topology`, `edit_topology`, `highlight`, `trace_packet`, `show_diagram`, `ask_question`, `clear_question`, `set_plan`, `record_understanding`, `get_reference`, `focus_tab`.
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
| `LABPANE_MODEL` | `sonnet` (the in-app Tutor menu overrides it) | e.g. `claude-opus-5-5` |
| `LABPANE_EFFORT` | `low` (the in-app Tutor menu overrides it) | `low` to `max` |
| `LABPANE_PASSWORD` | unset | one-time bootstrap of the owner account (username `LABPANE_ADMIN`, default `admin`) if no account exists (prefer `labpane-passwd`) |
| `LABPANE_AUTH` | on | `off` disables login (local development only) |
| `LABPANE_BIND` | `127.0.0.1` | compose: address the port is published on |
| `LABPANE_MOCK` | unset | `1` replays a scripted lesson without calling Claude (for UI work) |

## Develop

```sh
cd server && npm i && LABPANE_MOCK=1 npm run dev   # API on :3100
cd web && npm i && npm run dev                      # UI on :5173, proxies /api
```

## Study content

Track material lives in `server/content/<track>/` (study plan, exam topics, reference lab). The reference topology as data is in `server/src/topologies.ts`.

## Real labs (containerlab)

The **Lab** tab gives you live terminals on real lab devices: FRRouting routers (vtysh, close to the IOS CLI) and Alpine Linux hosts, wired up by [containerlab](https://containerlab.dev) on the host. The tutor can start a lab, set a task and check your work with read-only `show`/`ping` commands; you do the configuring.

Labpane never gets the Docker socket. A small host service, `helper/labpane_helper.py`, listens on `/run/labpane/helper.sock` (group `labpane-lab`, gid 3100) and can only: list the templates in `/opt/labpane/labs`, deploy or destroy them (one lab at a time), run allow-listed read-only commands, and open each node's fixed shell. Lab nodes run unprivileged with only the network capabilities they need.

Install or update (also after changing anything under `labs/`):

```sh
sudo ~/labpane/helper/install.sh   # containerlab (apt), the helper service, lab templates, images
cd ~/labpane && docker compose up -d
```

Without the helper, the Lab tab just says labs are not set up and everything else works as before.

Add a lab: create `labs/<id>/` with `lab.clab.yml` (its `name:` must be `lp-<id>`), `meta.json` (title, nodes with kind and shell, optional pane topology) and any config files, then re-run the install script. Helper tests: `python3 -m unittest discover -s helper`.

## Login and LAN access

Labpane has accounts: each signs in with a username and password and studies in its own database (`/data/users/u<id>.db`; the first, owner account keeps `/data/labpane.db`). There is no public sign-up: an admin creates accounts under the account menu, **Manage accounts**. Users change their own password under **Your account**.

The AI tutor (chat, whiteboard, classmate) and the real router labs belong to the owner account only, because the tutor runs on the owner's Claude subscription and Anthropic does not allow apps to offer Claude subscription sign-in to other people. Other accounts get everything else: readings, practice (written answers are self-graded against the model answer), flashcards, drills, simulator labs, incidents and mock exams.

Create the owner account, or reset any account's password, inside the container (a reset signs that account out everywhere):

```sh
docker exec -it labpane labpane-passwd
```

An install from before accounts keeps working: its single password becomes the owner account `admin`. Passwords are stored as scrypt hashes. Signing in sets an HttpOnly, SameSite=Strict session cookie valid for 30 days; "Sign out" ends it on the server. Five failed sign-ins from one address lock that address out for 15 minutes. All API routes, the live-update socket and the lab terminals require the session; cross-site requests are refused.

By default the port is bound to 127.0.0.1 (SSH tunnel only). To open it on your LAN, create `.env` next to `compose.yaml` with `LABPANE_BIND=<server LAN IP>` and run `docker compose up -d`. It is plain HTTP, so use it only on a network you trust; put a TLS reverse proxy in front for anything wider.
