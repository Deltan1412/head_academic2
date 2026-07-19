# API Contract v1 — head_academics

> The coordination artifact between `api/` (NestJS) and `web/` (Vite + React).
> **Both sides build against this. Neither side may unilaterally change it** — if it needs to change,
> say so explicitly in your final report so the other side can be updated.
>
> Base URL: `http://localhost:3000`. All request/response bodies are JSON. No auth (local single user).
> Backend serves CORS for `http://localhost:5173`.

---

## 1. Shared types

These are the wire shapes. Backend derives them from zod schemas; frontend re-declares them in
`web/src/api/types.ts`. Keep the names identical on both sides.

```ts
type CourseType  = 'general' | 'exam_prep' | 'business';
type CefrLevel   = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';

type SessionStatus = 'chatting' | 'awaiting_approval' | 'generating' | 'done' | 'failed';
type CourseStatus  = 'draft' | 'awaiting_approval' | 'approved' | 'generating' | 'done' | 'failed';
type LessonStatus  = 'pending' | 'planning' | 'planned' | 'designing' | 'done' | 'failed';
type DeckStatus    = 'pending' | 'sent' | 'ready' | 'failed';

interface Session {
  id: string;
  title: string;              // auto-derived from the first user message
  status: SessionStatus;
  courseId: string | null;    // set once a course exists for this session
  createdAt: string;          // ISO 8601
  updatedAt: string;
}

interface Message {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
}

// What head_academic emits when it decides the user wants a course.
interface CourseBrief {
  type: CourseType;
  level: CefrLevel;
  title: string;
  weeks: number;
  hoursPerWeek: number;
  audience: string;           // "adult professionals in logistics"
  goals: string[];
  notes?: string;
}

// What course_planner emits. This is what the preview panel renders and the user approves.
interface CourseOutline {
  title: string;
  summary: string;
  units: OutlineUnit[];
}
interface OutlineUnit {
  index: number;              // 0-based
  title: string;
  summary: string;
  lessons: OutlineLesson[];
}
interface OutlineLesson {
  index: number;              // 0-based WITHIN the unit
  title: string;
  objective: string;
}

// What lesson_planner emits, per lesson.
interface LessonPlan {
  title: string;
  durationMinutes: number;
  objectives: string[];
  vocabulary: { term: string; definition: string; example: string }[];
  grammar: { point: string; explanation: string; examples: string[] }[];
  skills: ('reading' | 'writing' | 'listening' | 'speaking')[];
  activities: { name: string; minutes: number; description: string; grouping: string }[];
  homework?: string;
}

interface Course {
  id: string;
  sessionId: string;
  type: CourseType;
  level: CefrLevel;
  title: string;
  brief: CourseBrief;
  outline: CourseOutline | null;   // null until course_planner finishes
  status: CourseStatus;
  approvedAt: string | null;
  createdAt: string;
}

interface Lesson {
  id: string;
  courseId: string;
  unitIndex: number;
  // ⚠️ 0-based WITHIN THE UNIT, not global. Mirrors OutlineLesson.index exactly.
  // A lesson is identified by the PAIR (unitIndex, lessonIndex) — lessonIndex alone is not unique.
  // Unit 0 has lessons 0,1,2; unit 1 ALSO starts at lesson 0. Do not write a running counter here:
  // the frontend joins outline entries to Lesson rows on this pair, and a global index would
  // silently mis-link every lesson past unit 0 rather than erroring.
  lessonIndex: number;
  title: string;
  plan: LessonPlan | null;         // null until lesson_planner finishes
  status: LessonStatus;
  deck: SlideDeck | null;
}

interface SlideDeck {
  id: string;
  lessonId: string;
  markdown: string;
  gammaUrl: string | null;         // null if Gamma is unconfigured or failed — fall back to markdown
  gammaStatus: DeckStatus;
}

// ---- Quota (subscription rate limits) ----------------------------------
// PLAN §8.1: the real ceiling is the rate limit, not money. This is that gauge.

interface QuotaWindow {
  utilization: number | null;   // 0-100, percentage of the window consumed
  resetsAt: string | null;      // ISO 8601
}

interface Quota {
  available: boolean;           // false for API-key/Bedrock/Vertex auth — plan limits don't apply
  subscriptionType: string | null;  // 'pro' | 'max' | 'team' | 'enterprise' | null
  fiveHour: QuotaWindow | null;     // → the 5-hour bar
  sevenDay: QuotaWindow | null;     // → the weekly bar
  status: 'allowed' | 'allowed_warning' | 'rejected' | null;
  fetchedAt: string;            // ISO 8601 — when this reading was taken
  stale: boolean;               // true ⇒ served from the event cache, not a live read
  source: 'live' | 'event_cache' | 'unavailable';
}

// ---- Model selection ---------------------------------------------------

interface ModelInfo {
  id: string;                   // what goes into query({ options: { model } })
  displayName: string;
  description?: string;
}
// ⚠️ `/api/models` returns CONCRETE models only. The SDK's supportedModels() includes a
// pseudo-entry with id "default" — the backend MUST filter it out. "Let the SDK choose" has
// exactly ONE encoding in this contract: `null`. Two encodings of the same intent (a "default"
// id AND null) would be indistinguishable to the UI and is a bug, not a feature.

// Per-agent models with a global default. This is the main lever on rate-limit
// pressure: slide_designer is a pure transform and can run cheap, while
// lesson_planner fires once per lesson (24+ calls/course) and dominates usage.
//
// ⚠️ `upgrade_fetcher` is in this union, so `perAgent` has FIVE keys, not four. It is a
// real agent — it runs through the same AgentRunner, writes the same agent_runs row, and
// is versioned in the same table — it simply is not a stage of the generate pipeline. A
// settings row written before it existed has four keys; the backend merges over defaults
// on read, so a missing key means "inherit", and the wire shape is always complete.
type AgentName =
  | 'head_academic'
  | 'course_planner'
  | 'lesson_planner'
  | 'slide_designer'
  | 'upgrade_fetcher';

interface ModelSettings {
  default: string | null;                          // null ⇒ let the SDK choose
  perAgent: Record<AgentName, string | null>;      // null ⇒ inherit `default`
}

// ---- Agent guidance + the upgrade loop (see §6) -------------------------

type VersionAuthor  = 'human' | 'upgrade_fetcher';
type ProposalStatus = 'pending' | 'applied' | 'rejected' | 'superseded';

interface AgentInfo {
  name: AgentName;
  version: number;
  instructionsMd: string;        // the LIVE guidance — the contents of agents/<name>.md
  updatedAt: string;
  tools: string[];               // `[]` is MEANINGFUL (no file access), not missing
  createdBy: VersionAuthor;      // who wrote the current version
  pendingProposals: number;      // drives the badge on the agent list
}

interface AgentVersionInfo {
  id: string;
  version: number;
  instructionsMd: string;
  createdBy: VersionAuthor;
  createdAt: string;
  isCurrent: boolean;            // the version the next run will use
}

// A proposed rewrite of one agent's guidance, awaiting a human.
interface AgentProposal {
  id: string;
  agentName: AgentName;
  // The chat head_academic raised this from. null ⇒ raised directly in the Agents console.
  // Non-null is what lets the inline diff card be re-fetched into that conversation.
  sessionId: string | null;
  baseVersion: number;           // written against THIS version. Stale ⇒ approve is a 409.
  // ⚠️ A SNAPSHOT of the guidance as it was when the proposal was written — not a pointer
  // to whatever it says now. ALWAYS diff baseInstructionsMd → proposedInstructionsMd.
  // Diffing against the agent's CURRENT text would show the user a change nobody proposed.
  baseInstructionsMd: string;
  proposedInstructionsMd: string;  // the COMPLETE new file, never a patch
  summary: string;               // the agent's one-line claim about its own change
  rationale: string;             // why, citing the run evidence
  note: string | null;           // what the human asked for. null ⇒ open-ended review
  status: ProposalStatus;
  appliedVersion: number | null; // the version it became, once applied
  createdAt: string;
  decidedAt: string | null;
}

// Cost/usage rollup, for the Phase 6 cost display. Sourced from agent_runs.
interface CourseUsage {
  courseId: string;
  totalCostUsd: number;            // notional — a rate-limit proxy, not a charge. See PLAN §8.1.
  inputTokens: number;
  outputTokens: number;
  runCount: number;
}
```

---

## 2. REST endpoints

| Method | Path | Body | Returns | Notes |
|---|---|---|---|---|
| `GET` | `/api/sessions` | — | `Session[]` | Newest first. Powers the session list pane. |
| `POST` | `/api/sessions` | `{ title?: string }` | `Session` | Creates an empty session. |
| `GET` | `/api/sessions/:id` | — | `Session` | 404 if unknown. |
| `DELETE` | `/api/sessions/:id` | — | `204` | Cascades to messages/course/lessons. |
| `GET` | `/api/sessions/:id/messages` | — | `Message[]` | Chronological. Used to hydrate chat on load. |
| `POST` | `/api/sessions/:id/messages` | `{ content: string }` | `202 { messageId }` | **Fire-and-forget.** Persists the user turn, kicks off the pipeline, returns immediately. All output arrives on the SSE stream. |
| `GET` | `/api/sessions/:id/stream` | — | `text/event-stream` | See §3. Long-lived. |
| `GET` | `/api/sessions/:id/proposals` | — | `AgentProposal[]` | Chronological. Upgrade proposals head_academic raised **from this chat** — what re-hydrates the inline diff card after a reload. Empty for almost every session. |
| `GET` | `/api/courses/:id` | — | `Course` | |
| `POST` | `/api/courses/:id/approve` | — | `202 { courseId }` | **The approval gate.** Only valid when `status === 'awaiting_approval'`; otherwise `409`. Releases the lesson fan-out. |
| `GET` | `/api/courses/:id/lessons` | — | `Lesson[]` | Ordered by `unitIndex`, then `lessonIndex`. **Never 404.** Lesson rows are created as soon as the outline is persisted, so between the gate and approval this returns the full set with `status: 'pending'`, `plan: null`, `deck: null`. Clients must treat `plan: null` as "not generated yet" and gate interactivity on `plan`, not on the row's existence. |
| `GET` | `/api/lessons/:id` | — | `Lesson` | Includes `plan` and `deck`. |
| `GET` | `/api/lessons/:id/deck.md` | — | `text/markdown` | Raw markdown download. **The Gamma fallback** — always works even if Gamma is unconfigured. Set `Content-Disposition: attachment; filename="<slug>.md"`, or browsers render it inline instead of downloading. |
| `GET` | `/api/courses/:id/usage` | — | `CourseUsage` | For the cost display. |
| `GET` | `/api/agents` | — | `AgentInfo[]` | Every agent, its live guidance, and its pending-proposal count. |
| `GET` | `/api/agents/:name/versions` | — | `AgentVersionInfo[]` | Guidance history, oldest first. Exactly one has `isCurrent`. |
| `POST` | `/api/agents/:name/versions/:version/activate` | — | `204` | **Roll back** to an earlier version. Rewrites `agents/<name>.md` and re-points the agent at that version. Appends no new version — the text already has one. |
| `GET` | `/api/agents/:name/proposals` | — | `AgentProposal[]` | Newest first. Includes decided ones — this is the record. |
| `POST` | `/api/agents/:name/proposals` | `{ note?: string }` | `AgentProposal` | Runs `upgrade_fetcher`. **Changes nothing** — returns a `pending` proposal. **Synchronous and slow** (one real agent call, tens of seconds). `422` if the agent never called its emit tool. See §6. |
| `POST` | `/api/agents/proposals/:id/approve` | — | `AgentProposal` | **THE GATE.** Commits the proposal as a new agent version and rewrites the guidance file. `409` if already decided, or if the base version is no longer current (see §6). |
| `POST` | `/api/agents/proposals/:id/reject` | — | `AgentProposal` | Nothing changes; the record is kept. `409` if already decided. |

`:name` is validated against the `AgentName` enum. It is the string the backend turns into the path of
a file it **writes**, so anything not in the enum is a `400` before it reaches any file logic.
| `GET` | `/api/quota` | — | `Quota` | Current subscription rate-limit state. **Must never throw** — on any failure return `{ available: false, source: 'unavailable' }` rather than a 5xx. See §4. |
| `GET` | `/api/models` | — | `ModelInfo[]` | Models this account can actually use, from the SDK's `supportedModels()`. Falls back to a curated list if that call fails; never 5xx, never empty. |
| `GET` | `/api/settings/models` | — | `ModelSettings` | Current per-agent model config. |
| `PUT` | `/api/settings/models` | `ModelSettings` | `ModelSettings` | Persist model config. Applies to **subsequent** `query()` calls; a generation already in flight keeps the model it started with. `400` if a model id isn't in `/api/models`. |

**Errors** are uniform: non-2xx returns `{ statusCode: number, message: string }`.

**To revise an outline** (the "drop unit 4, add negotiation" case) the user just sends another
`POST /api/sessions/:id/messages` while `status === 'awaiting_approval'`. The backend re-runs
`course_planner` and emits a fresh `outline` event. No separate endpoint.

---

## 3. SSE stream — `GET /api/sessions/:id/stream`

One long-lived connection per open session. The frontend opens it on mount and keeps it open;
the backend pushes everything the pipeline produces. **Named events** (`event:` + `data:` JSON).

```
event: token         data: { "text": "..." }
event: message       data: { "message": Message }
event: stage         data: { "agent": "course_planner", "status": "running" | "done" | "failed" }
event: outline       data: { "courseId": "...", "outline": CourseOutline }
event: gate          data: { "courseId": "..." }
event: proposal      data: { "proposal": AgentProposal }
event: lesson_done   data: { "courseId": "...", "lessonId": "...", "unitIndex": 1, "lessonIndex": 0,
                             "index": 3, "total": 24, "title": "..." }
event: deck_done     data: { "courseId": "...", "lessonId": "...", "gammaUrl": "https://..." | null }
event: done          data: { "courseId": "..." }
event: error         data: { "message": "...", "fatal": true | false }
event: quota         data: { "quota": Quota }
```

Semantics the UI depends on — these are **guarantees the backend must uphold**, not hints:

- **`token`** — incremental assistant chat text. Append to the in-flight assistant bubble.
- **`message`** — a *completed, persisted* message. On receipt, replace the streamed bubble with this
  canonical one. Every `token` run is terminated by exactly one `message`.
  **The backend emits a `message` event for the USER's turn too**, immediately on persisting it, before
  any agent runs. `POST /messages` returns only `{ messageId }`, so this echo is what gives the client
  the canonical `createdAt` and id. The client renders an optimistic bubble and dedupes on `id`.
- **`stage`** — drives the "course_planner running…" status line. **Guarantee: every `running` stage is
  eventually followed by a `done` or `failed` for the same agent.** Never leave a stage un-terminated —
  the UI spinner would spin forever. Emit `failed` in your `catch`/`finally`.
- **`outline`** — fills the course preview panel. May fire more than once if the user revises.
- **`gate`** — **show the Approve button.** Always follows the `outline` that triggered it.
- **`proposal`** — head_academic routed this turn to `upgrade_fetcher`, which has drafted a rewrite of an
  agent's guidance. **Render it in the chat as a diff with Approve / Reject.** This is the `gate` of the
  upgrade loop: nothing has changed, the backend has stopped, and it is waiting on a human. Always
  preceded by a `stage {agent: 'upgrade_fetcher'}` pair. The proposal is ALSO durable — re-fetch it from
  `GET /api/sessions/:id/proposals` on reconnect, or the card vanishes on reload.
- **`lesson_done`** — drives the progress bar. `index` is 1-based over the whole course and `total` is
  the course-wide lesson count (these two are for the progress bar only). `unitIndex`/`lessonIndex` are
  the real identity pair — see the ⚠️ on `Lesson.lessonIndex` above.
- **`done`** — generation complete; session status is now `done`.
- **`error`** — `fatal: false` is informational (e.g. one lesson failed but the course continues); render
  inline in chat and keep listening. **`fatal: true` is terminal**: the run is over, no further events
  are coming, session status is `failed`. The client stops spinners on `fatal: true`.

- **`quota`** — pushed whenever the backend learns the rate-limit state has changed (see §4). Update the
  quota bars in place. Fires opportunistically; the UI must not *depend* on it arriving.

Every event that concerns a course carries `courseId`, so the stream can be consumed statelessly —
a client should never have to remember which course an event belongs to.

A `: keepalive` comment is sent every 20s so proxies don't drop the connection.

**Reconnect:** the stream is a live feed, not a replay log. On reconnect the frontend re-fetches
`GET /api/sessions/:id/messages` and `GET /api/courses/:id` to resync, then resumes listening.
Do not attempt SSE `Last-Event-ID` replay in v1.

---

## 4. Quota — two sources, one of which is explicitly unstable

PLAN §8.1 established that the binding constraint on this system is the **subscription rate limit**, not
money. The UI shows it as **two bars: a 5-hour window and a 7-day (weekly) window.**

There are two ways to learn the rate-limit state, and neither alone is sufficient:

| Source | What it gives | Stability |
|---|---|---|
| `rate_limit_event` SDK message, pushed during any `query()` | **One** window — whichever is currently binding (`rateLimitType` is one of `five_hour`/`seven_day`/…) plus `utilization`, `resetsAt` | **Stable.** Free. But only arrives while an agent is running, and never reports both windows at once. |
| `query.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET()` | The full structured `/usage` payload: **both** `five_hour` and `seven_day`, plus `subscription_type` | **Unstable — the method name is the SDK authors warning us.** It will change or be removed. |

Two independent bars therefore *require* the experimental call. So:

- **Primary:** the experimental usage method → `source: 'live'`, `stale: false`.
- **It must be fully contained.** Wrap every call in try/catch, behind a single `QuotaService` method,
  and treat *any* throw — including `TypeError: not a function` after an SDK upgrade removes it — as a
  soft failure. **A broken quota API must never break course generation or 5xx an endpoint.**
- **Fallback:** the last `rate_limit_event` the `AgentRunner` saw, cached. Serve it with `stale: true`,
  `source: 'event_cache'`, and the original `fetchedAt` so the UI can say "as of 12 min ago".
- **Last resort:** `{ available: false, source: 'unavailable' }`. The UI hides the bars.
- `available: false` is also the correct, non-error answer for API-key/Bedrock/Vertex auth, where plan
  limits genuinely do not apply.

### The fan-out warning

The lesson fan-out is the expensive operation — one `query()` per lesson, plus one per slide deck. That
is where a 5-hour window actually gets burned.

At the **approval gate**, before `POST /approve`, the UI reads `/api/quota` and compares
`fiveHour.utilization` against a threshold (**80**). Above it, the Approve button shows a warning that
names the real cost — e.g. *"This will generate 24 lessons (~48 agent calls). You're at 85% of your
5-hour limit, which resets at 14:30."* — and asks for confirmation.

**It warns; it does not block.** The user can always proceed. Never lock someone out of their own tool.

**Only warn on a reading you can stand behind.** If `stale: true`, `available: false`, or
`source !== 'live'`, or `fiveHour.utilization` is `null` — **do not warn**; approve normally. A warning
is a claim about *current* headroom. Making that claim from an hour-old cached number would scare users
off runs they can comfortably afford, and a gauge that cries wolf gets ignored precisely when it matters.
Silence on missing data is the correct behaviour, not a gap.

---

## 5. The one flow that matters

```
POST /api/sessions                     → { id }
GET  /api/sessions/:id/stream          → (open, keep open)
POST /api/sessions/:id/messages        → "B1 business English, 12 weeks, 2h/week"
   ← event: stage    { head_academic, running }
   ← event: token    ×N          (if it just wants to chat / ask a follow-up)
   ← event: message  { ... }
   ← event: stage    { course_planner, running }
   ← event: outline  { outline }        → preview panel fills in
   ← event: gate     { courseId }       → APPROVE BUTTON APPEARS. Backend is now stopped.
POST /api/courses/:id/approve          → 202
   ← event: lesson_done { 1, 24 } … { 24, 24 }   → progress bar
   ← event: deck_done   ×24
   ← event: done        { courseId }
```


---

## 6. The upgrade loop — an agent that rewrites agents

`upgrade_fetcher` reads one agent's guidance **and its actual run history** (`agent_runs`: what it was
asked, what it produced, what failed) and proposes a rewrite of that guidance. PLAN §7:
*propose → diff → human approves → new version committed.*

```
POST /api/agents/lesson_planner/proposals   { note: "activity minutes never add up" }
   → runs upgrade_fetcher (~1 min). NOTHING has changed.
   → AgentProposal { status: 'pending', baseVersion: 1, baseInstructionsMd, proposedInstructionsMd }
        │
   ⏸  THE HUMAN READS THE DIFF.  base → proposed.
        │
POST /api/agents/proposals/:id/approve
   → rewrites agents/lesson_planner.md, appends agent_versions row (created_by: 'upgrade_fetcher'),
     re-points the agent, hot-reloads the registry. Now live: v2.
        │
POST /api/agents/lesson_planner/versions/1/activate     ← the way back, always
```

### Two ways in, one gate

A review can be asked for from **either** surface, and both land in the same place:

1. **The Agents console** — the user opens it and clicks *Propose an improvement*.
2. **The chat** — `head_academic` is the system's router (PLAN §2), and a turn can be one of three
   things: ordinary chat, *build me a course*, or **an agent keeps getting something wrong**. For the
   third it calls `emit_upgrade_request { targetAgent, note, reply }`, and the backend runs
   `upgrade_fetcher` and pushes a `proposal` event into the conversation.

`head_academic` can only **request**. It cannot rewrite guidance and it cannot approve a proposal — it
has no tool that reaches either, and `approve` is an HTTP call only a person can make. Widening the
router did not widen what any agent can *do*.

**The distinction the router must get right** is "fix this course" vs "fix the agent". *"Drop unit 4"*
is this course; *"the minutes never add up, it does this every time"* is the agent. Getting it wrong
costs a real review and hands the user a diff they never asked for, so the guidance tells it to ask
when unsure.

### The rules that make this safe

1. **An agent proposes; only a human applies.** `propose` writes a row and nothing else. `approve` is
   reachable only over HTTP — no agent has a tool that can call it, including `upgrade_fetcher` itself.
2. **Approval is reversible.** Every version is kept, and `activate` restores any of them byte-for-byte.
   This is what makes saying yes to an agent-written prompt a reasonable thing to do.
3. **The proposal carries the WHOLE file, never a patch.** A model asked to emit a diff produces one
   that does not apply, and there is no safe way to fail when that happens. Whole-file replacement is
   verifiable: *we* compute the diff from the two texts, so what the human sees is ground truth rather
   than the agent's account of its own change.
4. **A stale base is a 409, not a merge.** Because the proposal is a whole file, applying one written
   against v1 while the agent sits at v2 would write the old text back over the new — a silent revert.
   The backend refuses. Approving one proposal also marks every other pending proposal for that agent
   `superseded`, for exactly the same reason.
5. **"No change proposed" is a valid outcome**, not a failure. The agent emits the current guidance
   back unchanged and says so in its rationale; the diff comes back empty. The UI must present this as
   a real answer — an agent that invents a change to look useful costs a human a careful review and
   buys them nothing.

### The invariant the backend must not break

**`agents/<name>.md` on disk is the source of truth**, and the registry reconciles the database to it on
every boot: if the file differs from the current version's stored text, it appends a new version from
the *file*.

So a version row written **without** rewriting the file does not merely fail to persist — on the next
restart the registry sees the mismatch, and appends yet another version containing the **old** text.
The upgrade is silently reverted *and* the history is polluted. The file and the row must always move
together, which is why exactly one method (`AgentRegistryService.adoptRevision`) is allowed to change
guidance at all.
