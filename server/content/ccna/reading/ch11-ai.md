### The idea
A **chatbot** answers questions. An **AI agent** works toward a **goal**: it plans steps, calls **tools** (run a show command, query an API), looks at the results, and loops until done.

### Parts of an agent
| Part | Meaning |
|---|---|
| **Goal** | What it is trying to achieve ("find why R2 has no OSPF neighbour") |
| **Model** | The LLM that reasons and decides the next step |
| **Tools** | Functions it can call: show commands, APIs, ticket system |
| **Loop** | Act → observe → decide → act again |
| **Memory/context** | What it has seen so far, plus instructions (system prompt) |

### Where agents fit in network ops
Good: gathering data, correlating logs, drafting changes, summarising incidents.
A **human must approve** anything that changes production. Safe pattern: agent investigates and **proposes**, a human **reviews and approves**, then the change is pushed and **verified**.

Guardrails: allow-list of **read-only** commands, approval for changes, **logging** of what it did, why, and who approved, least privilege.

### Writing good prompts
Include:
1. **Context**: platform/version, what you see, the **exact output**.
2. **Task**: one clear ask.
3. **Constraints**: "read-only", "say if unsure".
4. **Output format**: "a numbered list of likely causes, most likely first".

Bad: "Fix my network." Good: "R1 (IOS XE) shows neighbour R2 stuck in EXSTART on Gi0/1. Here is `show ip ospf interface` from both. List likely causes, most likely first."

### Check the output
AI can be confidently wrong. Reject dangerous suggestions (e.g. disabling STP), test in a lab, and verify the result before closing a ticket. Never paste secrets into a public AI service.

### Why it works this way
A large language model predicts likely text from patterns it learned. That makes it very good at drafting configs, summarising logs and explaining output, and also able to state wrong things confidently (hallucination), because it has no built-in way to check facts. An agent adds tools: the model decides to call a function (run a show command, query a controller), reads the result and continues. That grounds its answers in real data, but also gives it real power over the network.

So the rules for using AI in network operations follow from that. Give it the context it needs (the real output, the topology, the goal). Start agents with read-only tools. Keep a human approval step before any change. Log every action. And verify generated configs in a lab or with a dry run, exactly as you would check a colleague's change.

### Worked example: a safe agent workflow for an OSPF problem
Ticket: "Branch 3 lost its route to the data centre."

| Step | Who | Action |
|---|---|---|
| 1 | Agent (read-only) | Runs `show ip ospf neighbor` and `show ip route 10.0.0.0` on BR3-R1 |
| 2 | Agent | Finds no neighbour on G0/1; reads `show ip ospf interface g0/1`: hello 30, dead 120. The hub side uses 10/40 |
| 3 | Agent | Proposes: `interface g0/1`, `no ip ospf hello-interval`, `no ip ospf dead-interval`, with the reason and a rollback |
| 4 | Engineer | Reviews the evidence and the change, approves it in the change window |
| 5 | Automation | Applies the change, re-runs step 1, attaches before and after output to the ticket |

A bad prompt would be "fix branch 3". A good one names the device, the symptom, the data to collect, the limits ("read-only, propose changes, do not apply") and the format of the answer.

### Also on the exam
- **RAG** (retrieval-augmented generation): index your own documents (configs, runbooks), retrieve the relevant pieces for each question and put them into the prompt, so the AI answers from your data and can cite it.
- **Hallucination**: a confident answer that is false or invented (a command that does not exist). Always verify against documentation or a lab.
- **Predictive** AI forecasts or flags anomalies from data (link saturation next week); **generative** AI writes new text or config (a change request, a summary).
- Guardrails for agents: an allow-list of read-only commands, human approval for changes, a log of every action (what, why, when, who approved), and never pasting secrets into public tools.
- ML types: **supervised** (learns from labelled examples, e.g. flows marked normal/attack), **unsupervised** (finds groups or anomalies in unlabelled data), **reinforcement** (learns by trial with rewards or penalties). **Training** learns the model from data; **inference** is using the trained model to answer.
- AI-driven monitoring learns a **baseline** of normal and flags deviations. When normal changes (new apps), the model **drifts** and must be retrained. A model trained on one site's data can be **biased** for others. **AIOps** uses AI/ML in operations: **event correlation** groups hundreds of alerts into one incident, and it predicts and finds root causes.
- LLMs read and write **tokens** (pieces of words). The **context window** limits how much text they consider at once, so filter long logs first. Training data has a **cut-off date**, so give the model current docs (RAG) and the platform/version, because commands differ between IOS, IOS XE and NX-OS.
- Good first uses: explaining show output and drafting configs a human reviews. Measure the value with outcomes (resolution time, correct fixes). An agent that is unsure should say so and ask, not guess a change. Agents work best with change-window rules and least privilege.
