# HavoSec v1 — Phase implementation guide

This guide implements the [final architecture and roadmap](HavoSec-Architecture-v1.md). Each phase delivers something demonstrable. Use fixture repositories and synthetic data for early development, then an authorized repository for the assessment release check.

## Phase 1 — Mission foundation

**Outcome:** An authenticated user can create and track an organization-scoped mission. Record the request durably before any work runs.

1. **Inventory the existing project.** Review React dashboard views, FastAPI services, MongoDB ownership helpers, the GitHub integration, scanner and remediation modules, and existing tests. Reuse compatible pieces. Treat legacy SecurityRun records as historical runs; preserve IDs and history and map them explicitly if the UI needs a unified view.
2. **Define the mission contract.** Record organization, project, asset, requester, objective, mission type, scope snapshot, limits and timestamps. Validate relationships server-side. Reserve contracts for plan versions, tasks, attempts, executions, approvals, evidence, findings and remediation proposals. Distinguish a logical task from a particular attempt.
3. **Define access and status.** Authenticate requests and derive organization and role from verified membership. Scope reads and mutations by organization, including report and evidence access. Model queued, running, awaiting approval, completed, partial, failed, cancelled and needs review; reject invalid transitions and stale updates.
4. **Build mission commands and a minimal UI.** Create missions with a client request key scoped to the organization and a request digest; reject reuse with different inputs. Write the mission and a start command in one MongoDB transaction. Store command IDs and use the UI to display mission scope, status, and when it was last updated.

**Completion check:** Create a mission twice with the same key and get one mission. Confirm a user from another organization cannot read or mutate it, even if they know its ID. Force a failed write and verify that neither an orphan mission nor an orphan command remains.

## Phase 2 — Durable orchestration

**Outcome:** A mission follows a validated dependency graph, survives restarts and stops cleanly when cancelled.

1. **Wire up Temporal.** An outbox dispatcher delivers commands using stable mission workflow IDs and deduplicated command IDs. Record delivery and reconcile interrupted dispatches. Keep database calls, model calls and tool operations in activities; workflow code owns task sequencing, timers and waits.
2. **Implement the task graph.** Start with a fixed assessment template. Each task declares objective, input references, expected output, dependencies, capability, deadline and retry limit. Reject cycles, missing dependencies, inconsistent inputs and scope expansion. Schedule only tasks with satisfied prerequisites; limit concurrency per mission and organization. Use fixtures for tool calls in this phase.
3. **Project workflow progress.** Temporal owns execution progress; MongoDB exposes a versioned dashboard view alongside business records. Apply events idempotently, reject stale updates and reconcile delayed projections. Keep sensitive inputs and full artifacts outside workflow history.
4. **Design failure paths.** Retry transient, safe operations with bounded backoff. Use stable logical action keys, separate attempt IDs, activity heartbeats and timeouts. Cancellation stops future dispatch and signals running work to exit. Late results cannot overwrite a terminal state; preserve any side effect that already occurred.

**Completion check:** Stop the dispatcher after sending a start command and stop a worker mid-task. Verify one workflow resumes, completed work is preserved, retry limits hold, the dashboard converges and cancellation blocks further dispatch.

## Phase 3 — Governed execution

**Outcome:** Every real tool operation passes an enforceable authorization check and runs within a narrow execution boundary.

1. **Define policy decisions.** Return allow, deny or require approval. Intersect organization policy, user role, mission grant, asset scope, integration permissions and tool limits. Human direction and approvals still operate within policy. Treat unknown policy results as a denial.
2. **Build approval and action records.** Bind approval to organization, mission, plan version, operation, target state, normalized arguments or digest, approver, expiry and consumption limit. Recheck current policy, membership, revocation, cancellation and target state before dispatch. Consume approval against the logical action so a retry cannot authorize a new action.
3. **Implement the Tool Gateway.** Register typed adapters and fixed inputs for approved operations. Make the gateway the only route from a workflow or agent to privileged tools. Record the policy decision, logical action, attempts and result. Give connectors short-lived credentials from the secret store outside model context.
4. **Isolate execution.** Give each job a temporary workspace and restricted identity. Enforce filesystem, network, time, CPU, memory and output limits; terminate process trees and clean orphan workspaces. Separate authorized checkout from offline scanning where possible. Keep repository content, tool output and retrieved text outside the policy trust boundary.
5. **Handle unknown external outcomes.** If a call could have succeeded before its response was lost, reconcile using the connector and durable action record. Retry writes only when the connector can establish safe repetition; otherwise pause for review.

**Completion check:** Run an allowed fixture action and verify its audit trail. Exercise cross-organization access, revoked and expired approvals, altered arguments, denied egress, workspace escapes and a worker killed mid-job. Confirm rejected operations do not run and credentials never enter prompts, reports or traces.

## Phase 4 — Repository assessment MVP

**Outcome:** A user can assess one authorized GitHub repository and receive a report showing findings, evidence and coverage for one immutable commit.

1. **Authorize and fetch.** Verify that the repository belongs to a permitted asset and GitHub installation. Resolve the requested ref to a commit, record its SHA and fetch that snapshot with read-only credentials. Recheck scope before fetch.
2. **Scan and normalize.** Run a pinned Semgrep version with a versioned rule set in an isolated worker. Validate outputs, enforce limits and normalize rule, severity, path, location and evidence references. Store evidence files with digests, capture time, source commit and tool versions. Serve them only through organization-scoped access checks.
3. **Verify and report.** Distinguish a scanner observation from a supported finding and distinguish a confirmed rule match from proven exploitability. Report rules run, exclusions and failures. A timeout, invalid output, or incomplete scan must never appear as a clean result. Show a trace from each supported finding to its evidence in Mission Control.
4. **Add bounded reasoning where useful.** One agent profile may rank or explain findings through a model gateway using redacted, task-scoped context and structured outputs. Keep deterministic reporting available if the model is unavailable. If a mission needs AI planning, validate the model proposal as a new bounded graph version; completed evidence keeps its original version, and changed actions require a fresh authorization decision.
5. **Cut over assessment execution.** Route the new mission type to Temporal behind a controlled switch. Assign each run exactly one execution owner. Keep the legacy polling worker away from Temporal-owned runs, including during rollback.

**Completion check:** Scan a fixture with known vulnerable and clean cases, then run against an authorized repository. Verify expected evidence, commit and scanner provenance; reproduce the assessment with the same versioned inputs. Test scanner failure and malicious instructions in repository content. Confirm the mission reports gaps honestly and the repository is unchanged.

## Phase 5 — Verified remediation

**Outcome:** HavoSec can propose and verify a patch. An authorized reviewer chooses whether it is published as a pull request.

1. **Create a patch proposal.** Link a supported finding, repository, base commit, patch digest and proposed change. Constrain files and diff size. Present the patch and expected impact in Mission Control.
2. **Verify independently.** Apply the patch to the pinned base in an isolated workspace. Run relevant checks and re-scan. Record what was verified and what was skipped. Repository test scripts are untrusted; apply worker limits to them too. Changes to the patch or relevant repository state invalidate verification for publication.
3. **Approve and publish.** Require a distinct approval for publication, bound to the exact patch and repository state. Recheck policy and state immediately before publishing. Use a narrowly scoped GitHub credential and stable branch/action identity. Reconcile existing branch and PR state after an ambiguous response before retrying.
4. **Keep the reviewer in control.** Record the proposal, verification, approval, publication receipt and PR link. Report conflicts or uncertain writes for review. Closing a finding requires evidence of remediation; a proposed patch or open PR alone is insufficient.

**Completion check:** Verify a known patch, publish it in an authorized test repository and simulate response loss without creating a duplicate PR. Change the patch or base state and confirm stale verification and approval are rejected. A failing check blocks publication.

## Phase 6 — Pilot and expansion

**Outcome:** HavoSec is supportable under real pilot conditions, with evidence about where to expand next.

1. **Prepare operations.** Start in one region and set pilot resource quotas, retention, backup, access and incident procedures. Keep environment credentials separate. Correlate logs, metrics and audit records by mission and action IDs, without logging secret values or raw source.
2. **Rehearse failure and recovery.** Restore critical data and evidence in a test environment. Exercise Temporal and worker outages, delayed commands, credential revocation, artifact access failures and cancellation. Verify that operations stay bounded and partial outcomes remain visible.
3. **Measure a controlled pilot.** Track time to verified report, credible findings, false positives, reviewer effort, recoveries, queue delay and cost per mission. Use results to set operating targets and decide which bottleneck matters first.
4. **Extend through the same contracts.** Add a second mission, such as read-only cloud configuration assessment, only after the first is stable. Register its scope rules, tools, evidence and verification methods. Introduce a specialist agent only when measurements or a distinct permission/context boundary justify it.

**Completion check:** Demonstrate tenant isolation across the API, worker, evidence and model context; complete a backup restoration; and review pilot results before committing to new mission types or infrastructure.
