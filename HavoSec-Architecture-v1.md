# HavoSec v1 — Final architecture and roadmap

**Build a governed cybersecurity harness with adaptive autonomy.** HavoSec starts with GitHub repository assessment. The same harness later supports remediation and other security domains. AI proposes and analyzes; HavoSec decides what is allowed, runs the work, and verifies the result.

## How the system works

```mermaid
flowchart LR
    UI["Mission Control"] --> API["FastAPI: identity, scope, mission commands"]
    API --> DB[("MongoDB: business records and command outbox")]
    DB --> T["Temporal: schedule, pause, retry, recover"]
    T --> P["Planner: template or bounded AI proposal"]
    P --> V["Validate task dependencies and limits"]
    V --> T
    T --> G["Tool Gateway: policy and approval"]
    G --> W["Isolated workers: GitHub and scanner"]
    W --> E["Verify and store evidence"]
    E --> T
    E --> DB
    E --> S[("Object storage: evidence files")]
    API --> UI
```

| Decision | HavoSec v1 |
|---|---|
| Product and API | Reuse React + Vite and Python + FastAPI. Keep one modular control application, with separate orchestration and tool workers. |
| Planning | Start with a fixed assessment template. A bounded model can propose tasks when useful; a deterministic validator checks their dependency graph, scope and budgets. |
| Execution | Temporal owns workflow progress and recovery. The scheduler chooses eligible tasks. Deterministic work goes straight to tools; reasoning uses one agent profile with scoped context. |
| Adaptive autonomy | Users may direct actions, supervise them through approvals, or allow bounded actions under policy. The policy engine decides per action; the Tool Gateway enforces the decision before dispatch. |
| State and evidence | MongoDB owns business records, policy, approvals and findings. Temporal owns execution history. Object storage holds evidence files; workflow history keeps references. A secret store holds credentials. |
| Security boundary | Every action is organization scoped. Workers receive only the permissions, inputs and resources required for that operation. Findings link to evidence and state what was actually verified. |

## Six main phases

| Phase | Deliverable | Ready to advance when |
|---|---|---|
| **1. Mission foundation** | Organization-scoped mission API, records and basic Mission Control | A user can create and view a mission within their organization; cross-organization access is blocked. |
| **2. Durable orchestration** | Temporal mission workflow, validated task graph and recovery | A fixture mission resumes after a restart, handles duplicate commands and stops dispatching when cancelled. |
| **3. Governed execution** | Action policy, approvals, tool gateway, credentials and worker isolation | A narrowly authorized operation runs; unauthorized, expired and revoked operations are blocked. |
| **4. Repository assessment MVP** | GitHub checkout, Semgrep scan, verification, evidence and reporting | An authorized repository produces a reproducible report tied to a commit, with clear coverage and gaps. |
| **5. Verified remediation** | Patch proposals, isolated verification and separately approved PR publication | A verified patch can be published once with approval; a stale patch or approval is rejected. |
| **6. Pilot and expansion** | Operable pilot, measured outcomes and a repeatable path to new capabilities | Isolation, recovery and backup restoration are demonstrated under pilot conditions. |

**First release: Phases 1–4.** Phase 5 adds remediation; Phase 6 prepares controlled customer pilots and guides expansion. Automatic merge and production changes are outside v1.

See [HavoSec v1 — Phase implementation guide](HavoSec-Implementation-Guide-v1.md) for the build steps, failure handling and completion checks.
