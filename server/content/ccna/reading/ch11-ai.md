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

### Also on the exam
- **RAG** (retrieval-augmented generation): index your own documents (configs, runbooks), retrieve the relevant pieces for each question and put them into the prompt, so the AI answers from your data and can cite it.
- **Hallucination**: a confident answer that is false or invented (a command that does not exist). Always verify against documentation or a lab.
- **Predictive** AI forecasts or flags anomalies from data (link saturation next week); **generative** AI writes new text or config (a change request, a summary).
- Guardrails for agents: an allow-list of read-only commands, human approval for changes, a log of every action (what, why, when, who approved), and never pasting secrets into public tools.
- ML types: **supervised** (learns from labelled examples, e.g. flows marked normal/attack), **unsupervised** (finds groups or anomalies in unlabelled data), **reinforcement** (learns by trial with rewards or penalties). **Training** learns the model from data; **inference** is using the trained model to answer.
- AI-driven monitoring learns a **baseline** of normal and flags deviations. When normal changes (new apps), the model **drifts** and must be retrained. A model trained on one site's data can be **biased** for others. **AIOps** uses AI/ML in operations: **event correlation** groups hundreds of alerts into one incident, and it predicts and finds root causes.
- LLMs read and write **tokens** (pieces of words). The **context window** limits how much text they consider at once, so filter long logs first. Training data has a **cut-off date**, so give the model current docs (RAG) and the platform/version, because commands differ between IOS, IOS XE and NX-OS.
- Good first uses: explaining show output and drafting configs a human reviews. Measure the value with outcomes (resolution time, correct fixes). An agent that is unsure should say so and ask, not guess a change. Agents work best with change-window rules and least privilege.
