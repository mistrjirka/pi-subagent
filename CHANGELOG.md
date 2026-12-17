# Changelog

## 0.6.9

- Resume completed direct children by name with `agent_send`. The root reopens the saved transcript and waits for the new result. Explicitly stopped agents stay stopped.

## 0.6.8

- Condense subagent guidance for delegation, recovery and supervision. Tool names, parameters and defaults stay unchanged.

## 0.6.7

- Honor the full provider and model ID in subagent settings. Report an unavailable selection instead of silently choosing another variant.

## 0.6.6 — preserve background wait capability

- Keep `bash_wait` available in restricted child tool profiles so background commands can be awaited without polling.

## 0.6.5 — reuse existing implementers by default

- Keep implementers resident and recoverable by default, with explicit opt-out. Make agent_send clearly describe starting a new assignment with existing context.

## 0.6.4 — prefer reusing implementers

- Prefer persistent implementers with relevant context for new related assignments and follow-ups. Explain when fresh or parallel agents are appropriate.

## 0.6.3 — delegation accountability

- Make user-facing acceptance the main agent's responsibility and require delegating children to own their assigned outcomes.

## 0.6.2 — telemetry recovery under disk pressure

- Remove failed atomic status-write temporary files while retaining the last good status.
- Retry event stream creation and writes on quota and disk-full errors with bounded buffering. Roll back partial appends before retrying.
- Stop retrying when the bridge is disposed, and preserve the existing file permissions and permanent-error behavior.

## 0.6.1 — wait recovery and focused communication

- Reserve parent escalation for real blockers. Do not send unsolicited routine progress updates. Continue independently through implementation and verification.

- Persist direct-child wait state in the parent session. After a restart, return a known completed result or an already-delivered receipt, and report unconfirmed work as interrupted with recovery guidance. Unknown child IDs still fail.
- Reserve historical agent names to prevent stale references from targeting new workers.

## 0.6.0 — scoped context and reliable result delivery

- Separate child assignments from parent-only launch decisions. Show role-appropriate tool guidance and omit unavailable child-management tools from leaf workers.
- Add optional profile/settings `toolGroups`. Existing configurations keep ordinary tools; selected groups retain required workspace, history and parent-communication tools already enabled by Pi.
- Use one 150-second wait and supervision default. Every waiting response specifies `agent_send kind=answer`; stopping preserves existing file changes.
- Keep resident and archived recent inspection within 2,200 characters without consuming unseen results or edited-file deltas. Acknowledge actual final delivery once, including repeated waits. Preserve separate full transcript paging.
- Add explicit `agent_inspect mode=diagnostics` for persisted context metadata, including hidden custom-message types, without content bodies or reasoning. No default diagnostic payload.
- Bound parent completion previews to 8,000 characters with complete evidence available on demand. Mark task acceptance as not assessed by the runtime; no text-based success heuristic or required completion schema.

## 0.5.32 — deferred completion reporting

- Record successful edits and errors from code calls that finish after foreground steering, before the child reports completion.
- Show saved completion events in recent and full inspection without exposing Python checkpoints.
- Count deferred evidence once, including when a later wait reads the same result.
- Use the precise accepted-user-input query when available so queued background notifications do not interrupt `agent_wait` as user messages.

## 0.5.31 — compact subagent monitoring

- Return incremental tool errors and attributable edited files on wait timeouts, without copying child transcripts.
- Default inspection to compact recent evidence; retain a separate full transcript cursor.
- Keep supervision reminders compact and retain existing urgent and completion delivery behavior.
- Track successful direct and nested writes per child, not shared Git diffs. Arbitrary shell writes may be untracked.

## 0.5.30 — actionable agent communication

- Clarify that agent_send is for messages requiring recipient action before completion, not routine progress or completion summaries.
- Preserve immediate coordination, urgent risks and ask_parent decision paths.

## 0.5.29 — measure child model performance

- Measure each child's first-output latency and token throughput from raw RPC events and provider-reported token usage.
- Publish the latest valid request measurement through the existing status bridge.
- Persist each valid completed request in a bounded daily journal without storing prompts or responses.
- Reject failed, buffered, and too-short samples using the same boundaries as PiTTy.

Validation: 449 tests and TypeScript pass.

## 0.5.28 — do not block queued input

- Release new `agent_wait` calls immediately if user input is already pending. Existing children keep running.
- Regression: pending input before wait, no abort leakage, and later ordinary waits.

## 0.5.27 — release wait for follow-up messages

- Release `agent_wait` for any accepted user input from RPC or interactive mode, including queued follow-ups, without stopping child agents.
- Keep rejected input, extension-generated input, and input for other sessions from interrupting the wait.
- Add unit and real-process regressions for follow-up delivery while child agents remain running.

Validation: 445 tests and real managed-Pi subprocess checks.

## 0.5.26 — release parent waits for user input

- Release active `agent_wait` calls when accepted user steering input arrives in the same session. The tool returns the current child state and `interruptedByUser: true`, while child agents keep running and Pi delivers the queued message.
- Preserve explicit parent cancellation, child completion delivery, follow-up messages, generated input, and later waits. Register before progress callbacks and remove abort listeners on every completion path.
- Keep compatibility with Pi versions without the optional `input_queued` hook and with existing saved conversations.

Validation: 444 tests and TypeScript pass. Biome exits successfully. An offline managed-Pi RPC test confirms accepted-message delivery while the same child process keeps running, rejected/handled/duplicate input filtering, and a later normal wait. Published Pi 0.87.1 loads the updated extension.

## 0.5.25 — split the spawn entrypoint into typed modules

- Extract the `agent_spawn` tool registration, live card wiring, control bridge and completion branches to `spawn-tool.ts`, leaving `index.ts` responsible for root registry and shared extension lifecycle.
- Define explicit `SpawnToolPorts` and `TreeTelemetry` interfaces. Use schema-derived `SpawnParams` directly, with no new unsafe casts or runtime type guessing.
- Keep callbacks bound to the concrete `AgentProcess` rather than downcasting a structural `SpawnSessionAgent` in background/resident callbacks.
- Extract the exact child environment variables and inherited ancestor chain to `spawn-identity.ts`, with tests that catch mistaken variable names and lost tree identity.
- Reduce `index.ts` from 752 to 311 lines. Move source-inspection supervision tests to the new module without changing the Rona notification policy, recovery leases or agent lifecycle semantics.

Validation: 434 tests passed with bounded test concurrency, TypeScript and Biome pass. Source changes do not restart running agents.

## 0.5.24 — further split entrypoint lifecycle and recovery

- Move read-only `agent_list` and `agent_recover` registration to `discovery-tools.ts`, deriving argument types from one TypeBox schema rather than casting decoded input.
- Move parent `tool_result`, `turn_end`, and `agent_settled` delivery hooks into `parent-delivery.ts`. Preserve the v0.5.18 Rona no-duplicate completion policy, progress receipts and `ask_parent` behavior.
- Move tree telemetry and bounded supervision reminders into dedicated modules. Keep the current parent-child identity, status key, and stale reminder check.
- Reduce `index.ts` from 976 to 753 lines, without modifying spawn execution, recovery leases or running sessions.
- Add focused direct-agent discovery and nested-tree telemetry tests. Update source-level regression checks for the extracted modules.

Validation: 432 tests, TypeScript and Biome checks passed.

## 0.5.23 — extract control tools and message routing

- Move `agent_stop`, `agent_send`, and `ask_parent` registration into `control-tools.ts`, with typed ports for registry, parent status, recovery retirement and tree updates.
- Move direct-child and parent message delivery into `MessageRouter`. Keep active-parent progress queued and idle-parent messages steered at the original boundary.
- Preserve diagnostic deduplication, explicit `ask_parent` answers, supervision touches and stop-notification suppression. No runtime or wire-format changes.
- Reduce `index.ts` from 1,272 to 976 lines. Add route, stop, send, question and extension-registration regression tests.

## 0.5.22 — separate parent monitoring tool handlers

- Move `agent_wait` and `agent_inspect` registration, supervised timeout handling, unread transcript pages and completion-response formatting into `monitoring-tools.ts`.
- Keep their shared transcript cursor owned by the parent entrypoint and injected through a typed callback. Schema-derived tool argument types, exact model-facing instructions and results, parent questions, and completion deduplication remain unchanged.
- Reduce `index.ts` from 1,524 to 1,272 lines. Update source-level supervision tests to read the new module instead of assuming every instruction lives in the entrypoint.

Validation: 417 tests, TypeScript and Biome pass. No running sessions were changed.

## 0.5.21 — split child process and event-stream services

- Extract `ChildEventWriter` from `ExternalControlBridge`, separating the bounded JSONL event stream from direct steer/stop and status I/O. Preserve the existing `events.jsonl` wire format, file permissions, byte cap, coalescing boundaries and flush behavior.
- Extract `AgentActivityFold` for UI thinking/text/tool excerpts and `AgentSettlementLatch` for repeated persistent-child turn completions. Keep process RPC lifecycle and question delivery in `AgentProcess`.
- Move process inputs and completion/result interfaces into `agent-process-contracts.ts`, preserving existing type exports without duplicating runtime schemas or casts.
- `external-control.ts` reduced from 551 to 336 lines; `agent-process.ts` reduced from 622 to 474 lines. Add service-level tests for callback order, folding, delivery, parallel settlement and persistent-child revision semantics.

Validation: 417 tests passed; TypeScript and Biome passed. No child execution, notification or recovery semantics were changed.

## 0.5.20 — isolate child wait subscriptions

- Extract `AgentWaitCoordinator` from `AgentRegistry`. It owns explicit `agent_wait` subscriptions, parallel completion/message coalescing, timeout/abort cleanup and shutdown unblocking.
- Preserve the v0.5.18 no-duplicate-notification policy, `ask_parent` urgency, parent messages and child process lifetime. The registry now contains fewer than 500 lines.
- Add focused regression tests for concurrent waits, cross-child progress, supervision pause/resume, expiry, abort and shutdown.

Validation: 411 tests passed, TypeScript and Biome passed.

## 0.5.19 — split child-registry supervision and projections

- Extract fallback supervision timers and parent-active/idle scheduling into `SupervisionService`.
- Extract unique child-name allocation, diagnostic deduplication, shared registry contracts, and pure active-roster/error projections into separate typed modules.
- Preserve v0.5.18's parent delivery receipts and `triggerTurn` policy. No notification ordering or process lifecycle changes.
- Add focused tests for supervision pauses, unique names, diagnostic expiry and registry projections.

## 0.5.18 — prevent redundant parent turns after child progress

- A normal child completion that follows a parent-visible `agent_send` update from the same child is still displayed and saved, but uses `triggerTurn: false` so it does not start a second parent model request after the answer. This specifically addresses the late Rona progress/completion sequence in SBHG Buddy.
- Unconsumed completions without an earlier delivered update retain the existing proactive parent wake-up. A progress message merely queued, a diagnostic ping, or a report from another child does not suppress the wake-up.
- Track delivery through parent tool results, `agent_wait`, live routing, and deferred `turn_end`/`agent_settled` messages. Reset receipts on a new child task and restore them when `agent_send` fails. `ask_parent` questions remain immediate.
- Add regression tests for settlement-before-progress ordering, old queued messages, cross-child isolation, failed sends, resident re-use, urgent questions and the exact Pi `sendMessage` delivery options.


## 0.5.17 — extract spawn-result presentation

- Move background-start, completed, resident, failed/stopped, and `ask_parent` tool response formatting out of the agent spawn handler into typed `spawn-result.ts`.
- The presenter makes the optional child-tree removal decision, but the spawning handler still owns recovery leases, tree mutation, process lifecycle and notification ordering. No change to deferred parent completion delivery.
- Add regression tests for all five result branches, recovery information, resident identity, and exactly typed `SubagentDetails`.

Validation: 386 tests, TypeScript, and Biome pass locally.

## 0.5.16 — typed spawn coordinator and event-owned child telemetry

- Publish child turn count, unique started-tool count, latest context window and real activity timestamp in optional v1 status fields. The status bridge now uses `AgentTelemetryService` and does not scan Pi session history.
- Extract spawn profile, delegation, root-only background and recovery admission into `SpawnCoordinator`, keeping the existing spawn lifecycle and notification policy unchanged.
- Define tool argument types from TypeBox schemas rather than duplicate handwritten interfaces. Use inferred arguments where possible and a single cast at the runtime-dependent root/child spawn boundary.
- Add typed ports and focused tests for telemetry, error paths, explicit recovery and profile policy. No active Pi child processes are restarted by this source release.

Validation: 382 tests, TypeScript and Biome pass.

## 0.5.15 — do not show finished tools as still running

- When Pi persists a final `toolResult` message, close the matching active command in the external status bridge even if the tool omitted `tool_execution_end` (observed with `code`).
- Match both tool-call ID and tool name. Ignore duplicate completions, so ordinary tools keep one start/end pair in the live stream.
- Add regression tests for missing execution-end events, duplicate completions, and unrelated/malformed result events.

In the observed Torch implementer, 11 `code` calls had completed results in its session but remained falsely listed as running for over an hour. This fix takes effect for newly launched agent processes after extension reload/restart.

## 0.5.14 — compact live-agent roster for checkpoint handoff

- Answer a synchronous in-process snapshot request with only direct active workers, their short names, states, labels, and bounded task descriptions. The extension does not read or duplicate child transcripts.
- Include waiting and reusable idle workers, and exclude exited or explicitly stopped workers. Prioritize waiting workers.
- Works with pi-one-round-compaction 0.4.4 to preserve active worker identities inside its post-compaction token target.
- The read-only `agent_list` tool remains available for current details after compaction.

Validation: all tests, TypeScript, and Biome pass.

## 0.5.13 — reliable large-session recovery and compaction rediscovery

- Verify a recovered child's exact Pi session path and its nonempty `get_session_stats.totalMessages` count before sending a fresh prompt. The previous `get_messages` check serialized entire tool-heavy sessions and could fail or time out on very large histories.
- Add read-only `agent_list` for running, waiting, reusable resident, and recently finished *direct* children. A parent can rediscover them after context compaction without reading huge transcripts or restarting the workers.
- Keep recovery fail-closed on incorrect session, empty/unknown message count, project, branch, model, profile, or active ownership. Only explicitly persistent workers can be recovered after a parent process restart.
- Pin Biome 2.5.5 and normalize existing formatting to make the full `npm run check` pass reproducibly.

Validation: all 370 tests, TypeScript and Biome pass. Prior parent-session logs showed three failed resume attempts using the old full-history check and four compactions with inconsistent agent identifiers in summaries. Long-session live recovery still needs post-release validation.


## 0.5.12 — eager subagent updates and deduplicated results

- Deliver child progress messages and completed child results in the next parent tool result, so the model can act without waiting for the parent's turn to settle.
- Preserve the original tool output, error state and usage while adding child updates. Keep the existing asynchronous notification path when no tool result is available.
- Deliver each update once. Avoid duplicate updates across concurrent `agent_wait` calls, completed results already included in another tool result, and follow-up notifications.
- Retain child sender timestamps. Report an unavailable parent channel as an error rather than claiming successful delivery.
- Keep existing progress messages and prompt rules unchanged.

Validation: 367 tests and TypeScript pass. Two actual Pi runs on master confirmed parent-model visibility, persisted session output, and suppression of a repeated `agent_wait` completion. Full logs: `~/.pi/agent/logs/subagent-e2e-20261113/`.

## 0.5.11 — reliable parent questions and queued completions

- Deliver `ask_parent` questions as priority steering messages, so they reach the parent model at its next safe boundary instead of waiting for the whole run to settle.
- Suppress duplicate question delivery when `agent_wait` also observes the question. Ordinary completion notifications remain deferred until the parent settles.
- Require explicit `agent_send kind=answer` to wake a child blocked on a material parent decision. Normal instructions cannot silently become answers.
- Include the pending question and context in the live control status for PiTTy.
- Includes prior unreleased v0.5.10 fixes for duplicate late completion notifications.

Validation: 354 tests and TypeScript passed on the current branch.

## 0.5.10 — restart-safe persistent worker recovery

- Save private recovery metadata for persistent root-owned workers and keep transcripts in their original Pi session files.
- Provide root-only `agent_recover` to list recoverable workers and `agent_spawn.resume_id` to continue a matching prior context with a fresh task instruction.
- Validate the loaded history before running a prompt, and reject incorrect project, Git branch, profile or model, tampered transcripts, explicit stops and live ownership conflicts. Serialize stale-lease reclamation.
- Add recovery tests and verify Pi's real RPC session loading with synthetic local history and no model inference.


## 0.5.9 — timely completion delivery and explicit usage counters

- Deliver unread child completions at the next completed parent turn boundary, after tool results, instead of holding them until the parent finishes its entire response. Idle parents still receive a wake-up.
- Acknowledge completed results returned by inspection as well as waiting; prevent a stale asynchronous inspection from acknowledging a newer child turn. Partial transcript inspection keeps unread completion notifications intact.
- Label cumulative tokens including cache separately from generated tokens and estimated context usage. Preserve unknown context after compaction instead of displaying zero.
- Add regression coverage with the real Pi agent loop and a deterministic provider fixture; no external model calls.

## 0.5.8 — bounded supervision and lifecycle race fixes

- Preserve a resumed `ask_parent` child's final answer when it finishes. The wake-completion path now records the real completion through the normal registry policy before tearing down a non-persistent child, instead of racing `stopAndRemove()` and returning a synthetic `Agent stopped.` to an active `agent_wait`.
- Apply the same ordering to failed resumed turns so the parent receives the real failure rather than having it replaced by an explicit-stop settlement.
- Make root-level spawns asynchronous by default: omitted or `true` `run_in_background` detaches, while explicit `false` keeps the child foreground. Nested delegation remains foreground-only.
- Page the persisted child session before requesting RPC history, avoiding oversized `get_entries` responses. Commit the shared wait/inspect cursor only after formatting; retain incomplete appends for a later read. Bounded scans report a lower bound for unread counts.
- Enforce the final transcript character limit, including reasoning and omission markers. Preserve selected tool evidence while using only spare space for reasoning expansion.
- Recover JSONL framing after an oversized response without losing later valid frames; fail pending requests immediately rather than timing out.
- Tag completion collection with a work revision. Reject late snapshots after a wake, steering message, explicit stop, or session teardown. Serialize message delivery and preserve questions/settlements arriving before the prompt acknowledgement.
- Await child shutdown on every hosting-session teardown. Keep archived completion results inspectable, surface wait/inspect failures as errors, and distinguish queued messages from accepted idle-child prompts.
- Emit live tool start/end from actual execution events, not model tool-argument generation. Publish active tool identity/start time and an explicit bash timeout for external UIs; a long command remains running until its real execution-end event.
- Support Pi 0.87.1 alongside the existing 0.84 line.

Validation: Biome and TypeScript checks pass; all 320 tests pass on both Pi 0.84.4 and 0.87.1, including long-command execution telemetry, oversized history/framing, and deterministic lifecycle races.

## 0.5.7 — fix child-to-parent message delivery at the root

- Deliver an inbound child `agent_send` addressed to `@parent` directly into the receiving parent session instead of re-routing it through that session's own parent capability.
- Fix the root-only false failure where the child first saw `delivered to @parent` and then received `[pi-subagent] agent_send to @parent failed: root session has no parent`.
- Preserve the existing outbound behavior: a real root session still gets an error if it itself tries to send to `@parent`.

Validation: focused Biome check and TypeScript typecheck; automated tests intentionally not run because testing is user-opt-in.

## 0.5.6 — tolerate slow child startup without weakening normal RPC timeouts

- Give the initial child `prompt` RPC a 60-second startup window. A child Pi process can legitimately spend several seconds loading global extensions before it can acknowledge the first prompt, and transient cold-cache or lock contention could exceed the previous 10-second limit.
- Keep every ordinary RPC command at the existing 10-second timeout. Only startup preflight gets the larger window, so a wedged resident child still fails fast during normal supervision/control.
- Add regression coverage proving the startup prompt receives 60 seconds while the immediately following `get_state` call retains the normal timeout.

Validation: typecheck and the complete test suite pass.

## 0.5.5 — stable live transcript turn identity

- Tag `events.jsonl` thinking/text/tool records with an additive 1-based `messageSeq` derived from Pi's real assistant `message_start`/`message_end` lifecycle. Repeated block ids such as `think-0` are now distinguishable across assistant turns without using content as identity.
- Flush the live-stream buffer at assistant message boundaries so adjacent turns cannot coalesce merely because they reuse the same content index.
- Keep the wire format backward compatible: `v` stays `1`, `messageSeq` is optional, and readers that ignore unknown fields continue to work.
- Add regressions for assistant lifecycle interpretation and repeated `think-0` blocks across separate messages.

## 0.5.4 — consumed completion notifications

- Prevent a late duplicate completion notification when a child settles during an active parent turn and the parent then consumes the cached result with `agent_wait`. Completion/question announcements now stay pending until the parent `agent_settled` event and are cancelled if `agent_wait` consumes that settlement first.
- Apply the same rule to `ask_parent` questions and completed persistent follow-up turns, so a parent cannot answer/read a cached child result and then receive the stale notification afterward.
- Flush deferred announcements on `agent_settled`, not `agent_end`; Pi may still retry or compact after `agent_end`.
- Re-check a child's live registry/status after asynchronous supervision transcript collection so a child that finishes during that await cannot emit a stale "still running" reminder.
- Add regressions for cached completion consumption, deferred single delivery, and cached `ask_parent` consumption.

## 0.5.3 — full thinking in supervision traces

- Show the child's actual plaintext thinking in monitoring transcripts instead of collapsing every reasoning block to `[thinking]`.
- Apply the same transcript policy to `agent_inspect`, timed/default `agent_wait` snapshots, and the 3-minute fallback supervision reminder because all three share the same formatter.
- Preserve the existing evidence selection exactly: transcript message/tool rows are budgeted against the old compact `[thinking]` form, then thinking text is expanded afterward, so long reasoning cannot evict tool calls or tool results from the selected window.
- Do the same for the live-event fallback: event count and compact character selection stay unchanged while retained thinking markers expand to their plaintext content.
- Add regressions with 10–20k-character thinking blocks proving tool/tool-result counts remain unchanged.

## 0.5.2 — visible subagent thinking text

- Preserve plaintext `thinking_delta` content in the in-memory `RenderEvent` fold instead of reducing it to a marker. Consecutive chunks accumulate into one growing thinking row.
- Foreground `agent_spawn` cards now render the actual thinking text, and background/resident widget rows show the latest accumulated thought instead of only `Thinking...`.
- Keep supervision/agent-inspect context behavior unchanged: monitoring summaries still collapse reasoning to `[thinking]` rather than copying raw reasoning into the parent model's context.
- Add regressions for thinking accumulation and widget rendering while preserving the generic marker fallback before text arrives.

## 0.5.1 — stop suppression race + whole-tree id uniqueness

- Close the stop/complete race in `stopAndRemove`: the stopped flag is now recorded synchronously before awaiting transport shutdown, so a completion landing mid-stop observes `stoppedByControl` and stays silent instead of emitting a notification for an agent the user just stopped.
- Guarantee whole-tree agent-id uniqueness: the spawner passes its ancestor id chain (`PI_SUBAGENT_ANCESTOR_IDS`) through the existing child identity env, and each child registry seeds its used-name set from it — a nested grandchild can no longer re-roll an ancestor or cousin name. Consumers rendering the whole tree keyed by bare id (PiTTy does) no longer see two different agents under one id. Absent or malformed env values keep exactly the previous behavior.
- Correct the `name-gen` header, which previously claimed cross-process collision was harmless.

## 0.5.0 — portable bundled agent profiles

- Ship nine package-owned Markdown profiles under `builtin-agents/core` and
  `builtin-agents/extended`, included in the published artifact via the
  `package.json` `files` entry so they survive packing.
- Load bundled profiles first, then global user profiles, then project user
  profiles: a custom profile at either user location overrides a same-name
  bundled profile, and a project custom profile overrides both.
- Add the `subagentProfiles.builtinAgents` setting with three exact string
  modes: omitted or `"default"` loads bundled `explore`, `implementer`, and
  `debugging-duck`; `"none"` loads no bundled profile (custom-only mode);
  `"all"` loads the default trio plus bundled `feasibility`,
  `implementation-review`, `impl-check-behavior`, `impl-check-contracts`,
  `impl-check-design`, and `impl-check-runtime`. Invalid values are ignored
  with a catalog warning naming the settings file; the default applies only
  when no valid scope supplies a mode. Project `builtinAgents` overrides
  global `builtinAgents`.
- Keep existing behavior otherwise: malformed-file warnings, exact
  `allowed_subagents` enforcement, and model/thinking precedence are
  unchanged, and the bundled prompts set no model or provider.

## 0.4.7 — plain supervision wording

- Replace the HEALTHY / STALLED / DRIFTING taxonomy in the supervision texts with a plain progress check: is the child making real progress on its task, and if it looks stuck, is repeating itself, or has wandered off the task, steer it with `agent_send`, inspect it, or stop it.
- The mechanism is unchanged: the 150-second cadence advice, the 180-second default window, `timeout_seconds: 0` snapshots, the self-contained checkpoint (recent activity plus up to ~10k characters of transcript), the `subagent-supervision` reminder after three unsupervised minutes, and `agent_inspect` for older history all behave exactly as before.
- A test pins the absence of those three words in the reader-facing strings together with the presence of the concrete signals and actions, so the taxonomy cannot creep back.

## 0.4.6 — local transcript times

- Stamp supervision transcript lines with the system's local wall clock plus a relative age, e.g. `[17:42:03 · 12s ago] assistant: …`. Times use local date getters only, so a machine at UTC+2 shows `17:42:03` for an instant stored as `15:42:03Z`; a line from another local day shows `MM-DD HH:MM` instead. An absent or unusable time renders exactly as before, with no brackets.
- Stamp all three transcript sources: live RPC messages, the persisted child-session fallback, and the in-memory event trace. The persisted path previously discarded the record's own `timestamp`, so after an RPC failure the transcript carried no times at all.
- Add an optional `ts` to the in-memory `RenderEvent` fold so the event-trace path can be stamped too. Additive only — the card, widget, preview and tree renderers ignore it, and no wire shape changed: `status.json`, `control/*`, `events.jsonl` and the tool/notification details are untouched.

## 0.4.5 — stopped agents stop reporting

- Stop leaking a live status heartbeat when a resident agent is stopped. `agent_stop` on a persistent agent that had already completed left that agent's control bridge running, so `status.json` kept reporting `idle` with a fresh `updatedAt` for the entire life of the hosting Pi process — a dead child looked permanently live to any external reader, and the bridge kept a 200 ms timer plus two status writes per tick alive with it.
- Record an explicit stop as a terminal state: `AgentProcess.markStopped()` flags the stop as user-controlled and sets the reported status to `stopped` (idempotent, never overwrites `failed`), and `AgentRegistry.stopAndRemove()` applies it. The control bridge's existing terminal check then clears the timer, flushes the event stream and writes the final `stopped` status.
- The normal completion path is deliberately untouched: a child that completes or fails still reports `completed`/`failed` with its bridge wound down, and a resident agent that is merely left idle still heartbeats `idle` so it stays addressable.

## 0.4.4 — live child event stream

- Publish `<controlDir>/events.jsonl`, an append-only live tail carrying a running child's thinking chunks, assistant text chunks and tool rows — including for **background** spawns, which previously published no live progress at all because the live card channel only existed for foreground ones.
- Capture the reasoning chunk text, which event interpretation used to reduce to a content-less marker. It is carried additively on the interpreted event and reaches the stream, while the in-memory card and widget rows stay exactly as they were.
- Keep the writer bounded: coalesced flushes (on a kind change, every 250 ms, or past ~4 KB), a 2 MB cap that sheds text while tool rows continue, no per-token syscalls and no `fsync`.
- Additive and backwards compatible: `status.json`, `control/*`, the spawn tool details and the completion notification keep their existing shapes, so a reader that does not know the new file is unaffected.

## 0.4.3 — self-contained wait supervision

- Make timed `agent_wait` checkpoints return a compact recent activity trail plus up to ~10k characters of recent transcript.
- Keep `agent_inspect` as a deeper-history escape hatch rather than a normal step between waits.

## 0.4.2 — reliable supervision transcript

- Stop swallowing `get_messages` RPC failures as empty transcripts.
- Fall back from live RPC to the persisted child session and then to the live event trace.
- Make timed wait/reminder output require a HEALTHY / STALLED / DRIFTING supervision decision before another wait.

## 0.4.1 — default supervised wait

- Make `agent_wait` without `timeout_seconds` return after the default 180-second supervision window instead of blocking indefinitely.
- The default expiry returns the same recent transcript/activity check and never stops the child.

## 0.4.0 — live transcript inspection

- Add read-only `agent_inspect` backed by Pi RPC `get_messages` for recent live child transcript monitoring.
- Include short transcript tails in timed `agent_wait` supervision results and 3-minute fallback reminders.
- Include assistant text, tool calls, user follow-ups and tool results while omitting raw thinking text from monitoring output.

## 0.3.0 — supervised waits

- Add optional `timeout_seconds` to `agent_wait`; expiry returns latest child activity without stopping the child.
- Add a 3-minute fallback supervision reminder that starts when the root parent ends a turn with a background/resumed child still running.
- Active waits pause the reminder; a wait-window timeout restarts it, and child settlement/stop clears it.
- Keep the recommended active implementer supervision cadence at 150 seconds while preserving uncapped task lifetime.

## 0.2.0 — explicit wait and execution defaults

- Add `agent_wait` for blocking on a direct background/resumed child without a framework timeout.
- Suppress duplicate completion notifications when an active `agent_wait` consumes the settlement.
- Keep explicit stop/cancel behavior deterministic and remove any need for shell sleep/poll loops.

## 0.1.1 — symlink profile discovery

- Discover Markdown profiles installed as symlinks, including the wiki `just link pi` layout.
- Ignore broken profile symlinks without hiding other valid profiles in the same directory.

## 0.1.0 — profiled fork

- Add Markdown agent profiles with project-over-global overrides and exact `allowed_subagents` delegation.
- Remove model/thinking/tool/time/budget controls from `agent_spawn`; model/thinking resolve from settings or profiles.
- Add `ask_parent` with same-context resume through `agent_send`.
- Remove task-level tool/token/turn/time/concurrency/depth caps.
- Add direct PiTTy status/steer/stop integration while preserving ordinary Pi sessions.

### Upstream history

## [1.3.7](https://github.com/everyx/pi-extensions/compare/pi-subagent-v1.3.6...pi-subagent-v1.3.7) (2026-09-11)


### Bug Fixes

* **pi-subagent:** cascade widget-row removal down the spawn subtree ([ebe4f59](https://github.com/everyx/pi-extensions/commit/ebe4f59b4123d44788c22c09ba122cd7216fa476))
* **pi-subagent:** route a woken agent's output to the widget ([092f793](https://github.com/everyx/pi-extensions/commit/092f793a97d139d51eff7f1de91692ceebc2e362))
* **pi-subagent:** stop the completion card reading as a spawn ([a6cf5c4](https://github.com/everyx/pi-extensions/commit/a6cf5c40eb8bf9c9362c7fe549a773c59ee4a5a1))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @everyx/pi-ui bumped to 1.2.0

## [1.3.6](https://github.com/everyx/pi-extensions/compare/pi-subagent-v1.3.5...pi-subagent-v1.3.6) (2026-09-01)


### Bug Fixes

* **pi-subagent:** agent_spawn title → required label — short, single name end-to-end ([963d04f](https://github.com/everyx/pi-extensions/commit/963d04f483003a31cb07702272a0f679456c56df))
* **pi-subagent:** persistent foreground widget row registers as idle, not done ([8499866](https://github.com/everyx/pi-extensions/commit/849986608ea3e380d1e2e8bbb492f0c3a361f47f))
* **pi-subagent:** rot sweep — dead PI_SUBAGENT_PARENT + steer leftovers, stale docs/SPEC, files += README.zh.md ([f2ef35f](https://github.com/everyx/pi-extensions/commit/f2ef35fecfc6af9b5feae653766d72ceb7c71cc1))
* single-source the display surface — counterParts, agentTitle, iconForStatus ([d698d29](https://github.com/everyx/pi-extensions/commit/d698d29b42d6af27fb445cd39353ed749fb45c7c))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @everyx/pi-ui bumped to 1.1.2

## [1.3.5](https://github.com/everyx/pi-extensions/compare/pi-subagent-v1.3.4...pi-subagent-v1.3.5) (2026-08-31)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @everyx/pi-ui bumped to 1.1.1

## [1.3.4](https://github.com/everyx/pi-extensions/compare/pi-subagent-v1.3.3...pi-subagent-v1.3.4) (2026-08-31)


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @everyx/pi-ui bumped to 1.1.0

## [1.3.3](https://github.com/everyx/pi-extensions/compare/pi-subagent-v1.3.2...pi-subagent-v1.3.3) (2026-08-30)


### Bug Fixes

* correct display bugs an LLM reader would trust ([3ee8501](https://github.com/everyx/pi-extensions/commit/3ee8501e304468864f359e017d9008643530ffa9))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @everyx/pi-ui bumped to 1.0.3

## [1.3.2](https://github.com/everyx/pi-extensions/compare/pi-subagent-v1.3.1...pi-subagent-v1.3.2) (2026-08-29)


### Bug Fixes

* **release:** migrate to release-please for correct workspace/catalog resolution ([e3b51e4](https://github.com/everyx/pi-extensions/commit/e3b51e421d7679f7c00739646f97d770dd0ff2aa))


### Dependencies

* The following workspace dependencies were updated
  * dependencies
    * @everyx/pi-ui bumped to 1.0.2
