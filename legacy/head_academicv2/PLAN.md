# head_academics — Execution Plan (v1)

> AI system for automatic English course generation. Chat-driven, agent-orchestrated,
> produces lesson content and Gamma-ready slide markdown.
>
> **Status:** planned, not started. Written 2026-07-12.

---

## 1. Decisions locked

These came out of the clarification round. They are the constraints everything below is built on.

| Area | Decision |
|---|---|
| **v1 scope** | Generate path only: chat → `head_academic` → `course_planner` → `lesson_planner` → `slide_designer`. `upgrade_fetcher` is v2. |
| **AI core** | Claude Agent SDK for TypeScript (`@anthropic-ai/claude-agent-sdk`), embedded in the NestJS backend. |
| **Slide output** | Markdown, tuned for Gamma. Backend POSTs it to the Gamma Generate API and stores the returned deck URL. |
| **"Visualize"** | A course-content preview panel in the UI (not an agent-graph view). Occasionally renders one sample template slide on request. |
| **RAG** | Agentic file search over a `corpus/` directory — no vector DB, no embeddings. Agents get `Read`/`Grep`/`Glob` scoped to the corpus. |
| **Corpus content** | The user's existing course materials (dropped into a folder) + CEFR level descriptors. |
| **Course model** | Course type is a **parameter** — general English / exam prep / business ESP. The planners branch on it. |
| **Approval gate** | One gate: after the course outline. Then lessons and slides run through to completion. |
| **Deployment** | Local, single user, no auth. SQLite on disk. |
| **Frontend** | Vite + React + TypeScript + Tailwind + TanStack Query. |
| **Backend** | NestJS + Drizzle ORM + SQLite. Controller → service → repository layering. |
| **Gamma key** | User has one. Read from `.env`. |

---

## 2. Architecture

The single most important architectural choice: **the pipeline is orchestrated by the backend, not by an autonomous agent.**

`head_academic` is a *router and conversationalist*, not a manager that autonomously spawns the whole
course. When it decides the user wants a course, it hands control back to a NestJS service, which runs
each stage as its own bounded `query()` call and persists the result. Control flow (loops, the approval
gate, fan-out across lessons, retries) lives in TypeScript where it is deterministic and inspectable.
The model is only in charge *within* a stage.

This is what makes the approval gate work at all — the backend simply stops between stages. It also
means a bad outline can't silently burn tokens across thirty downstream lessons.

```
┌────────────────────── web/ (Vite + React) ──────────────────────┐
│  sessions list  │  chat (SSE stream)  │  course preview panel   │
└──────────────────────────┬──────────────────────────────────────┘
                           │  REST + SSE
┌──────────────────────────▼──────────────────────────────────────┐
│                    api/ (NestJS)                                │
│                                                                 │
│   ChatController ──► OrchestratorService                        │
│                          │                                      │
│                          ├─► AgentRunner  (wraps Agent SDK)     │
│                          │      loads agent .md from registry   │
│                          │      runs query(), streams, persists │
│                          │                                      │
│                          ├─► head_academic   (route + converse) │
│                          ├─► course_planner  (→ outline)        │
│                          │      ⏸  APPROVAL GATE                │
│                          ├─► lesson_planner  (per lesson)       │
│                          ├─► slide_designer  (per lesson → md)  │
│                          └─► GammaService    (md → deck URL)    │
└──────────────┬────────────────────────────┬─────────────────────┘
               │                            │
        ┌──────▼───────┐            ┌───────▼────────┐
        │  data.db     │            │  corpus/       │
        │  (SQLite)    │            │  agents read   │
        └──────────────┘            └────────────────┘
```

### Repo layout

```
head_academics/
├── PLAN.md                 ← this file
├── .env                    ← GAMMA_API_KEY, ANTHROPIC_API_KEY
├── agents/                 ← agent guidance as .md (image #3)
│   ├── head_academic.md
│   ├── course_planner.md
│   ├── lesson_planner.md
│   └── slide_designer.md
├── corpus/                 ← the "minimal RAG"
│   ├── index.md            ← table of contents the agent reads first
│   ├── cefr/               ← A1.md … C2.md descriptors
│   └── materials/          ← user drops their own files here
├── api/                    ← NestJS
│   └── src/
│       ├── agents/         ← registry, runner, versioning
│       ├── orchestrator/   ← the pipeline + approval gate
│       ├── chat/           ← controller, SSE
│       ├── courses/        ← course/lesson/deck modules
│       ├── gamma/          ← Gamma API client
│       └── db/             ← Drizzle schema + migrations
└── web/                    ← Vite + React
    └── src/
        ├── api/            ← typed fetch wrappers
        ├── hooks/          ← TanStack Query hooks
        ├── components/     ← one component per file
        └── pages/
```

---

## 3. The agent system

### Agent anatomy (image #2)

Each agent is assembled at runtime from four parts, matching the diagram:

1. **Fixed system prompt** — hardcoded, defines the role. Not editable by the system.
2. **User custom instructions** — a `.md` file in `agents/`. This is the versioned, editable part.
   In v2, `upgrade_fetcher` rewrites *this* file and bumps the version.
3. **Context** — injected from the current chat thread (recent turns, the course being worked on).
4. **Tools** — `Read`/`Grep`/`Glob` scoped to `corpus/`, plus in-process custom tools (below).

`AgentRunner` composes these into an Agent SDK `query()` call. The `.md` content is stored in the DB
as a new `agent_versions` row every time it changes, so we have full history from day one even though
nothing writes to it automatically until v2.

### The four v1 agents

| Agent | Job | Tools | Output |
|---|---|---|---|
| `head_academic` | Converse, brainstorm, classify intent. Decides: *chat*, *generate course*, or (v2) *modify agents*. | corpus read tools + `emit_course_brief` | Either a chat reply, or a structured `CourseBrief` |
| `course_planner` | Turn a `CourseBrief` into a full course outline: units → lessons, with objectives per lesson. | corpus read tools + `emit_outline` | `CourseOutline` (structured) |
| `lesson_planner` | Expand one outline entry into a full lesson plan: objectives, vocab, grammar, skills, activities, timings. | corpus read tools + `emit_lesson_plan` | `LessonPlan` (structured) |
| `slide_designer` | Turn a `LessonPlan` into Gamma-flavored Markdown. | none (pure transform) | Markdown string |

Structured output is enforced with **in-process custom tools** (`tool()` + `createSdkMcpServer()`,
zod schemas). Each planner is given exactly one "emit" tool and told to call it. This is far more
reliable than parsing JSON out of prose, and the zod schema gives us a typed object on the other side.

Tool names are namespaced by the SDK as `mcp__<server>__<tool>` — so `emit_outline` is allowlisted as
`mcp__head_academics__emit_outline`.

### Corpus scoping — a real gap to close

The Agent SDK has **no built-in `cwd` or directory-restriction option**. `tools: ["Read","Grep","Glob"]`
controls *which* tools exist, not *where* they can reach. Left alone, an agent could read anything on disk.

Fix: a `PreToolUse` hook that canonicalizes the `path`/`pattern` argument of every file tool and rejects
anything that doesn't resolve inside `corpus/`. This is a small function but it is **load-bearing** and
must land in Phase 2, not be deferred.

**Verified in the Phase 0 spike:** the hook denied a read outside `corpus/` even with
`permissionMode: 'bypassPermissions'` set — i.e. the hook, not the permission prompt, is what stops the
escape. Resolve the path with `path.resolve(CORPUS, raw)` and require `=== CORPUS || startsWith(CORPUS + sep)`;
a bare `startsWith(CORPUS)` would wrongly admit a sibling directory like `corpus-evil/`.

**Two corrections found while implementing Phase 2 — both matter:**

1. **The matcher field is `matcher?: string` (singular, a regex), not `matchers: string[]`.** The spike
   used an array. That is an *unknown property*, so `matcher` was `undefined` — which matches **every**
   tool. The spike therefore passed by accident, not by design. Correct form:
   `hooks: { PreToolUse: [{ matcher: '^(Read|Grep|Glob)$', hooks: [scopeToCorpus] }] }`, and the hook
   should **default-deny any tool it does not recognise** rather than falling through to allow.

2. **A refusal is not a hook test.** The first "pass" during implementation was the *model* declining, on
   its own judgment, to read a file called `SECRET.txt` — the tool call never fired, so the hook was never
   exercised. To actually test the hook you must ask for a **benign** out-of-scope path (e.g. `../PLAN.md`)
   that the model has no reason to refuse, then assert the *tool* returned the denial. Any future change
   to this hook must be tested that way.

---

## 4. Data model (SQLite + Drizzle)

Covers everything in image #3: chat sessions, agent guidance in .md, each agent's data, each agent's version.

```
sessions        id, title, status, created_at, updated_at
messages        id, session_id, role, content, created_at
                  status ∈ { chatting, awaiting_approval, generating, done, failed }

agents          id, name, fixed_prompt, current_version_id
agent_versions  id, agent_id, version, instructions_md, tools_json,
                  created_at, created_by ∈ { human, upgrade_fetcher }
                  ← "agents guidance in .md" + "each agent's version"

agent_runs      id, session_id, agent_name, agent_version_id,
                  sdk_session_id, input_json, output_json,
                  cost_usd, input_tokens, output_tokens, status, error
                  ← "each agent's data" — one row per query() call, full audit trail

courses         id, session_id, type, level, title, brief_json,
                  outline_json, status, approved_at
lessons         id, course_id, unit_index, lesson_index, title,
                  plan_json, status
slide_decks     id, lesson_id, markdown, gamma_url, gamma_status
```

`agent_runs` is the sleeper feature. It gives us cost per course, which agent version produced which
lesson, and the raw material `upgrade_fetcher` will need in v2 to reason about what to improve.

---

## 5. The generate flow, end to end

```
1. User: "Make me a B1 business English course, 12 weeks, 2h/week"
       │
2. head_academic runs. Recognizes course intent. Calls emit_course_brief.
   → CourseBrief { type: business, level: B1, weeks: 12, hours_per_week: 2, ... }
   → If the brief is underspecified, it asks a follow-up in chat instead. Loop here.
       │
3. course_planner runs. Reads corpus/cefr/B1.md + relevant materials.
   Calls emit_outline. → CourseOutline { units: [ { lessons: [...] } ] }
   → Persisted. Session status = awaiting_approval.
   → Streamed to the preview panel.
       │
   ⏸  APPROVAL GATE — the backend stops here.
      User approves, or edits in chat ("drop unit 4, add negotiation") → back to step 3.
       │
4. On approve: lesson_planner runs once per lesson.
   Bounded concurrency (start at 3). Each is an independent query().
   Failures are per-lesson and retryable — one bad lesson does not kill the course.
       │
5. slide_designer runs per completed lesson → Gamma markdown.
       │
6. GammaService POSTs each deck's markdown → stores the returned URL.
   → Session status = done.
```

Every step writes an `agent_runs` row. The whole thing is resumable: if the process dies during step 4,
the completed lessons are already persisted and we pick up the incomplete ones.

---

## 6. Streaming to the UI

`includePartialMessages: true` on the `query()` call yields `stream_event` messages carrying raw
Anthropic streaming events. The backend filters for `content_block_delta` / `text_delta` and forwards
them over SSE, alongside coarser lifecycle events the UI needs:

```
event: token         { text }                    ← incremental chat text
event: stage         { agent, status }           ← "course_planner running"
event: outline       { outline }                 ← fills the preview panel
event: gate          { courseId }                ← show the Approve button
event: lesson_done   { lessonId, index, total }  ← progress bar
event: done          { courseId }
event: error         { message }
```

Note: partial-message deltas from **subagents do not stream** (the SDK reports `parent_tool_use_id`
as null for stream events). This is another reason the pipeline stages are separate top-level `query()`
calls rather than nested subagents — we get real streaming for each stage, not silence.

---

## 7. Phases

Phase 0 is non-negotiable and comes before any UI or schema work.

### Phase 0 — De-risk spike ✅ **COMPLETE 2026-07-12** (except Gamma)
A throwaway script, no framework. Ran against SDK `0.3.207` / zod `4.4.3`. Results:

1. **✅ Auth.** Works on the Claude subscription with no API key. See §8.1.
2. **✅ Token overhead — but the fix was NOT what this plan predicted.** See §8.2, which is rewritten.
   A plain system prompt + `settingSources: []` still cost **17,981** tokens. The lever is the
   **`tools`** option, not `allowedTools`. With `tools: []` a call costs **180** tokens.
3. **✅ Structured output.** `tool()` + `createSdkMcpServer()` with a zod raw shape returned a typed,
   validated `CourseOutline`. The planner never fell back to prose.
4. **✅ Streaming.** `includePartialMessages` yielded incremental `text_delta` events. SSE is viable.
5. **✅ Corpus scoping.** The `PreToolUse` hook denied a read of a file outside `corpus/` even under
   `permissionMode: 'bypassPermissions'`. The planted secret never reached the model.
6. **⏭️ Gamma — NOT VERIFIED.** No `GAMMA_API_KEY` was available. This is the one remaining external
   unknown. `GammaService` therefore ships behind an interface with a markdown-download fallback (§8.3),
   so a Gamma failure degrades slide export instead of blocking course generation.

### Phase 1 — Scaffold
Monorepo, NestJS app, Vite app, Drizzle schema + first migration, `corpus/` seeded with CEFR
descriptors and an `index.md`, `agents/*.md` written by hand. Seed the DB with v1 of each agent.

### Phase 2 — Agent core *(junior_backend)*
`AgentRegistry` (loads `.md`, resolves current version), `AgentRunner` (composes and runs `query()`,
persists `agent_runs`, emits stream events), the corpus-scoping hook, and the four emit tools with
their zod schemas. This is the heart of the system — most of the risk lives here.

### Phase 3 — Chat + router *(junior_backend, then junior_UI)*
`POST /api/sessions`, `POST /api/sessions/:id/messages`, `GET /api/sessions/:id/stream` (SSE).
`head_academic` wired end to end. At this point you can talk to the system and it talks back.

### Phase 4 — Course pipeline *(junior_backend)*
`course_planner` → outline → **approval gate** → `lesson_planner` fan-out → `slide_designer` → Gamma.
`POST /api/courses/:id/approve`. Bounded concurrency, per-lesson retry, resumability.

### Phase 5 — Frontend *(junior_UI)*
Three-pane layout: session list, chat with streaming, course preview panel with the Approve button.
TanStack Query for everything; endpoints in `config/`, typed fetch wrappers in `api/`, one component
per file.

### Phase 6 — Polish
Cost display (we have it in `agent_runs`), export deck markdown as a fallback, error recovery in the
UI, an agent-config viewer (read-only — the manual precursor to `upgrade_fetcher`).

### v2 — `upgrade_fetcher` ✅ **SHIPPED 2026-07-13**
Proposes new agent instructions → diff → human approves → new version committed. Built and verified
end to end against the live backend. CONTRACT §6 is the specification; the notes below are what
building it actually taught us.

**It is a FIFTH AGENT, not a bolt-on.** It goes in `AgentName`, runs through the same `AgentRunner`,
writes the same `agent_runs` row, is versioned in the same `agent_versions` table, and gets its own
`ModelSettings.perAgent` key. That is a wire-contract change (`perAgent` has five keys now) and it was
worth it: the alternative was a parallel copy of the agent core for one agent.

**The disk↔DB invariant is the trap, and it is silent.** `AgentRegistryService.sync()` treats
`agents/<name>.md` as the source of truth and reconciles the DB to it on every boot. So writing a new
`agent_versions` row *without* rewriting the file does not just fail to persist — on the next restart
the registry sees the mismatch and appends **another** version containing the **old** text. The upgrade
is silently reverted and the history is polluted with a version nobody wrote. The file and the row must
move together; `adoptRevision()` is the only method allowed to touch either. **Verified by cold-restart:
the adopted version survived and no bogus version appeared.**

**The proposal carries the whole file, never a patch** — a model asked for a diff emits one that does
not apply, and there is no safe way to fail when it does. Whole-file replacement means *we* compute the
diff, so what the human approves is ground truth, not the agent's account of its own change.

**Whole-file replacement forces a lost-update guard.** A proposal written against v1 and approved while
the agent sits at v2 would write v1's text back over v2. It is a 409, and approving one proposal marks
every other pending proposal for that agent `superseded` for the same reason. **Both verified live.**

**Evidence, and its cost.** `agent_runs` finally pays off: the agent reads the target's recent runs
(failures first — an error message localises a guidance failure far better than a success does) plus
whole-history aggregates, so it can state a failure *rate* against the real denominator. It is capped at
12 runs × 2.4k chars/payload, which bounds the prompt at ~28k tokens **regardless of how much history
exists**. Measured: `req1_in = 21,602` on a 53,893-char prompt, 83% of it evidence.

⚠️ **That figure is NOT the §8.2 tools bug**, and it will look like it to the next person who reads the
log. `tools: []` is set and logged (`tools=[none]`); 53,893 chars of dense markdown ≈ 21.6k tokens at
~2.5 chars/token, which accounts for the entire number. The bug adds ~18k of tool definitions *on top
of* content. Apply §8.2's own rule: **judge the floor, not a single reading.**

**Cost per review: ~$0.65 notional warm, ~$1.43 cold; 75-100s.** Notional in the PLAN §8.1 sense — the
SDK's `total_cost_usd`, which is a rate-limit proxy and not a charge. It reconciles to Opus list prices
(the model is unpinned, so the SDK chose); pinning `upgrade_fetcher` to Sonnet cuts it ~3×.

⚠️ **Do not quote the cold number as typical.** Measured across three real runs: the first cost $1.43
with 127,812 cache-WRITE tokens and zero cache reads; the next two cost $0.69 and $0.65, because ~85k
of the same context came back as cache READS at a twentieth of the write price. **Cache writes are ~90%
of the bill on a cold run and the dominant term in all of them** — output is under 10%. Reviewing the
same agent twice in a row is therefore much cheaper than the first look suggests.

Unexplained, and flagged rather than smoothed over: 127,812 cache-write tokens is far more than the
~21.6k prompt actually measured on the wire, and two turns of it should be ~48k. §8.2 already warns this
column tracks cache-write volume, not prompt size — but the gap is not accounted for, and anyone tuning
this cost should start by understanding it rather than trusting the arithmetic above to be complete.

**A `no-change` proposal is a first-class outcome.** The agent emits the current guidance back unchanged
and says so; the diff renders empty. Observed in the wild, and the rationale was better for it — it
distinguished "the evidence proves this" from "I suspect this but the runs do not show it".

### v2b — head_academic routes to upgrade_fetcher ✅ **SHIPPED 2026-07-14**
§3's third intent, *modify agents*, is now real: head_academic classifies a turn as chat / course /
**an agent keeps getting this wrong**, and routes the third to `upgrade_fetcher`. The proposal streams
into the conversation as a diff with Approve / Reject.

**The blocker was structural, not conceptual.** `AgentRunner` bound exactly ONE emit tool per agent, and
head_academic had already spent its one on `emit_course_brief`. `createEmitRouter` now puts N tools on
one MCP server and reports which fired — **first call wins**, because a turn is one intent and an agent
claiming two has not decided.

**Two intents, two tools — not one tool with an `intent` field.** A single schema covering both would be
half-irrelevant on either branch, the model would fill the dead fields in anyway, and you could no longer
tell a confident answer from a padded one.

**The router did NOT gain power.** head_academic can *request* a review; it cannot rewrite guidance and
cannot approve. `approve` is an HTTP call, reachable only by a person. The gate is untouched.

**The hard part is "fix this course" vs "fix the agent"** — and it is a guidance problem, not a code
problem. *"Drop unit 4"* is this course. *"The minutes never add up, it does this every time"* is the
agent. The tell is a complaint about a **pattern**, and the guidance says to ask when unsure, because a
wrong upgrade request costs a real ~$0.65 review and hands the user a diff they never wanted.

**Verified live, all four cases** — the negatives matter as much as the positive:

| said | routed to |
|---|---|
| "minutes never add up… every single time. Fix the planner" | ✅ upgrade_fetcher → lesson_planner |
| "Make me a B1 business English course, 12 weeks" | ✅ course_planner — no upgrade |
| "This outline has too many units. Drop unit 4" | ✅ chat — no upgrade *(it replied: "that's a change to this course, not a change to how the planner works")* |
| "What's the difference between B1 and B2?" | ✅ chat — no upgrade |

**A chat-raised proposal is session-scoped and durable.** `agent_proposals.session_id` (nullable —
console proposals have none) plus `GET /api/sessions/:id/proposals`. The SSE stream is a live feed, not a
replay log, so without the REST re-fetch the diff card would evaporate on reload. **Proven by blocking
the SSE stream entirely and confirming the card still renders.**

### Still deferred
The agent-graph visualization, and a course library.

---

## 8. Open questions and risks

**1. Auth — RESOLVED by test, 2026-07-12. Subscription works.**
Tested directly: with `ANTHROPIC_API_KEY` stripped from the environment, `query()` authenticated and
returned a result, picking up `~/.claude/.credentials.json` — the same OAuth credential the Claude Code
CLI logs in with. **The SDK draws on the Max/Pro subscription. No API key is required, and there is no
per-token bill.** (Documentation claiming otherwise is wrong.)

Consequence: the binding constraint is not *money*, it is the subscription **rate limit**. The
`total_cost_usd` the SDK reports is notional — a proxy for rate-limit pressure, not a charge. Keep
recording it in `agent_runs` for exactly that reason.

**Quota is now surfaced in the UI (two bars: 5-hour + weekly) — see CONTRACT §4.** Three things were
measured, not assumed, and all three are traps:

1. **The two sources disagree on units.** `SDKRateLimitInfo.utilization` (from the pushed
   `rate_limit_event`) is a **0–1 fraction**; `rate_limits.*.utilization` (from the experimental
   `/usage` payload) is **already 0–100**. Mixing them un-normalized would render "0.85%" when the true
   figure is 85% — a gauge that reads ~100× low exactly when you're about to blow the window.
2. **`resetsAt` disagrees too**: epoch **seconds** on the event, ISO 8601 string in the usage payload.
3. **The event usually omits `utilization` entirely.** On a plain `status: 'allowed'` event it is absent
   (observed on ~20/20 real events); it is only populated on the `allowed_warning` path. So the "stable"
   event source *cannot fill a bar most of the time* — which is why the experimental `/usage` call is the
   primary source despite its instability, and why it is wrapped so its removal degrades rather than breaks.

Verified live: Max subscription, 5-hour 4%→9% and weekly 71%→72% across two real generations — the gauge
moves. A course still generates end-to-end with the quota API deliberately broken.

**2. Rate limit, not cost, is the real ceiling — and the tool definitions, not the system prompt, are
the main threat. MEASURED 2026-07-12; this section is rewritten from what the spike actually found.**

The original theory was that the `claude_code` *preset system prompt* was the overhead, and that a plain
custom prompt would fix it. **That theory was wrong, and the spike caught it.** Measured input tokens for
a `query()` that says literally "reply PONG":

| Config | Input tokens | Per 36-lesson course (~72 calls) |
|---|---|---|
| `systemPrompt: preset claude_code` | 20,769 | 1.50M |
| plain prompt + `allowedTools: []` ← **what this plan originally prescribed** | **17,981** | **1.29M** |
| plain prompt + `tools: []` ← **the actual fix** | **180** | 0.01M |
| plain prompt + `tools: ['Read','Grep','Glob']` (corpus agents) | 2,631 | 0.19M |
| plain prompt + `tools: []` + one emit tool (planners) | 629 | 0.05M |

The bulk of the overhead is **built-in tool definitions**, not prose. And the key trap:
**`allowedTools` does not remove them.** It is an allowlist filter over a base tool set that is still
serialized into every request — it saved only 2.8k of 20.8k. The option that sets the *base set* is
**`tools`**, and `tools: []` disables built-ins entirely, taking a call from 20,769 → **180 tokens
(115× cheaper)**.

**Hard rule for Phase 2 — every `query()` sets all three:**
```ts
{
  systemPrompt: '<plain string>',   // never { type: 'preset', preset: 'claude_code' }
  tools: [],                        // or ['Read','Grep','Glob'] for corpus agents. NEVER omit.
  settingSources: [],               // don't sweep CLAUDE.md / project settings off disk
}
```
Omitting `tools` silently costs ~18k tokens/call even with everything else correct. `allowedTools` is
still used — but only to allowlist the `mcp__head_academics__emit_*` tools, which is what it is for.
(MCP emit tools are *separate* from the built-in base set, so `slide_designer` keeps `tools: []` and
still gets its `emit_slide_deck` tool.)

**How to monitor this in production — read this before trusting any single number.**

Total input tokens per `agent_runs` row is useless as a tripwire: the SDK reports usage **cumulatively
across turns**, and `cache_read_input_tokens` runs to hundreds of thousands, swamping the signal. So we
record `first_request_input_tokens` ("req1") instead.

**But req1 is not prompt size either, and an earlier version of this section was wrong to imply it was.**
req1 sums `input_tokens + cache_creation_input_tokens`, so it largely measures **prompt-cache write
volume**, which varies with cache state and with how many agents are racing in the fan-out. Measured
spread on identical config:

| agent | n | min (floor) | median | max |
|---|---|---|---|---|
| head_academic | 3 | 2 | 4,928 | 5,581 |
| course_planner | 3 | 6,078 | 52,848 | 53,779 |
| lesson_planner | 9 | 1,530 | 1,718 | 34,395 |
| slide_designer | 9 | 4,699 | 5,247 | **50,203** |

The decisive observation: **`slide_designer` runs with `tools: []` — zero tool definitions — and still
spiked to 50,203.** The 18k bug *is* tool definitions; an agent that has none cannot exhibit it. So a
high req1 does **not** imply the `tools` rule was broken.

**The correct tripwire is the FLOOR, not any single reading.** Take the *minimum* req1 across several
runs of an agent. A correctly-configured agent's floor sits in the hundreds to low thousands (above:
2 / 6,078 / 1,530 / 4,699). **A floor that never drops below ~18k is the `tools`-omission bug.** A single
high reading is just a cache write — do not chase it.

If you need a true prompt-size measurement, do what Phase 0 did: an isolated A/B on a trivial prompt
("reply PONG") with a cold cache, not a sample from a live fan-out.

Also still worth doing: the outline gate (catch bad plans before the fan-out), bounded concurrency on
the lesson fan-out, and a per-course call ceiling.

**3. Gamma API shape.** The Generate API is comparatively young. The client goes behind an interface
with a markdown-download fallback so a breaking change on their side degrades gracefully instead of
blocking course generation.

**4. Corpus quality drives output quality.** With an empty `corpus/materials/`, generated courses will
be generic. The CEFR descriptors give a floor, but the house-style gain only arrives once you drop your
real materials in. Worth doing before judging v1 output.

**5. Agent-config editing is manual in v1.** Editing `agents/*.md` requires a restart (or a registry
reload endpoint). Fine for a local single-user tool; it's the thing `upgrade_fetcher` replaces.
