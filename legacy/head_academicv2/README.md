# head_academics

An AI system that generates English courses. You describe the course you want in a chat; a pipeline of
agents produces the outline, gets your approval, then writes every lesson plan and a slide deck for
each one.

This document gets it running on a machine that has never seen it. If you want to know *how* it works
or *why* it is built this way, read [PLAN.md](PLAN.md); the API surface is in
[CONTRACT.md](CONTRACT.md).

---

## What you need

| | |
|---|---|
| **Node.js 20+** | Built and tested on Node 22. `node -v` to check. |
| **A Claude subscription** (Pro or Max) | **No API key is required.** See [Authentication](#authentication) below — this is the part people get wrong. |
| **A Gamma API key** | *Optional.* Without it, slide decks download as Markdown instead of becoming Gamma decks. Everything else works. |

There is **no root `package.json`** — `api/` and `web/` are two separate npm projects and each is
installed and run on its own. That is why every command below says which directory to run it in.

---

## Setup, once

### 1. Install

```bash
cd api && npm install
cd ../web && npm install
```

### 2. Configure the backend

```bash
cd api
cp .env.example .env
```

The defaults work as they are. `.env.example` documents every variable the backend reads; the ones
worth knowing about:

| Variable | Default | What it does |
|---|---|---|
| `PORT` | `3000` | |
| `DATABASE_URL` | `./data.db` | SQLite file, relative to `api/`. |
| `CORPUS_DIR` | `../corpus` | **The hard boundary for agent file reads.** Agents cannot read a single byte outside it. |
| `AGENTS_DIR` | `../agents` | Where the agents' guidance `.md` files live. |
| `LESSON_CONCURRENCY` | `3` | How many lessons are planned at once. |
| `MAX_CALLS_PER_COURSE` | `120` | Hard ceiling on agent calls per course, so a bad outline cannot burn your rate limit across a 30-lesson fan-out. |
| `GAMMA_API_KEY` | *unset* | Optional. See [Slides](#slides-optional). |

### 3. Create the database

```bash
cd api
npm run db:migrate   # creates data.db and its tables
npm run db:seed      # registers v1 of each agent from agents/*.md
```

`db:seed` should print five agents:

```
head_academic @ v1 — 4410 chars of guidance, tools: [Read, Grep, Glob]
course_planner @ v1 — ...
lesson_planner @ v1 — ...
slide_designer @ v1 — ... tools: [none]
upgrade_fetcher @ v1 — ... tools: [none]
```

If you see that, the database, the agent registry and the guidance files all agree with each other.

---

## Authentication

**Do not set `ANTHROPIC_API_KEY`.** This is the single most common way to get this wrong, and it does
not fail loudly — it just quietly bills an API account instead of using the subscription you already
pay for.

The Claude Agent SDK authenticates off the credentials the Claude Code CLI already wrote to
`~/.claude/.credentials.json`. So:

```bash
claude   # log in once, if you have not already
```

That is the whole of it. If `~/.claude/.credentials.json` exists, the backend can run agents.

Two consequences worth internalising:

- **There is no per-token bill.** The `cost_usd` figures the app records and displays are *notional* —
  the SDK reports them, but nothing is charged. Treat them as a proxy for pressure on your rate limit.
- **The rate limit is the real ceiling.** The app shows two gauges in the sidebar (a 5-hour window and
  a weekly one) because that, not money, is what you can actually run out of. A 24-lesson course is
  roughly 50 agent calls.

---

## Running it

Two terminals.

```bash
cd api && npm run start:dev     # http://localhost:3000
```
```bash
cd web && npm run dev           # http://localhost:5173
```

Open **http://localhost:5173**. The web app proxies `/api` to `:3000`, so you only ever visit the one
URL.

Useful extras: the API serves its own OpenAPI docs at **http://localhost:3000/docs**.

### Check it works

1. The backend logs `Registry loaded: head_academic@v1, course_planner@v1, …` on boot. If it does not,
   it could not read `agents/*.md` — check `AGENTS_DIR`.
2. In the browser, start a chat and say something like:

   > *B1 business English for adult professionals in logistics, 12 weeks, 2 hours a week.*

3. You should see the reply stream in word by word, then an outline appear in the chat with an
   **Approve** button. **The backend stops there and waits for you** — that pause is the approval
   gate, not a hang.
4. Approve, and the lesson fan-out runs. A progress bar counts the lessons off.

---

## The corpus — read this before judging the output

`corpus/` is what the agents read instead of a vector database. It has two halves:

```
corpus/
├── index.md          ← the table of contents agents read first
├── cefr/             ← A1–C2 level descriptors (shipped)
└── materials/        ← YOUR course materials. EMPTY out of the box.
```

**`corpus/materials/` is empty, and that is the single biggest lever on output quality you have.** With
only the CEFR descriptors, generated courses are competent and generic — they have a level, but no
house style. Drop your real materials in (`.md` reads best; any text format works), add a line to
`corpus/index.md` pointing at them, and the planners will lean on them.

Do that before forming a view on how good the output is. Nothing else on this page will improve the
result as much.

---

## Slides (optional)

Each lesson gets a slide deck as Markdown. If `GAMMA_API_KEY` is set in `api/.env`, the backend also
POSTs that Markdown to Gamma and stores the deck URL.

Without a key — or if the Gamma call fails — **the course still generates**. The deck is marked failed,
and `GET /api/lessons/:id/deck.md` downloads the raw Markdown instead. The fallback always works, so
Gamma is genuinely optional.

> The Gamma integration has never been exercised against the real API — no key was available when it
> was built. Expect to shake it out the first time you use a real one.

---

## The agents

The four agents that build a course are just Markdown files in `agents/`:

| File | Does |
|---|---|
| `head_academic.md` | Talks to you; decides when you are asking for a course. |
| `course_planner.md` | Brief → units and lessons. |
| `lesson_planner.md` | One outline entry → a full lesson plan. Runs once per lesson. |
| `slide_designer.md` | Lesson plan → slide deck Markdown. |
| `upgrade_fetcher.md` | Reviews the others' guidance and proposes rewrites. See below. |

**Edit them freely.** They are the system's behaviour. On the next backend restart the registry notices
the file changed, records a new version in the database, and starts using it — you never lose the old
one.

### Improving an agent without editing it yourself

Open **Agents** in the sidebar. Pick an agent, optionally say what is going wrong
(*"the activity minutes never add up"*), and click **Propose an improvement**.

`upgrade_fetcher` reads that agent's guidance *and its actual run history* — what it was asked, what it
produced, what failed — and proposes a rewrite. You get a **diff**. Nothing changes until you approve
it, and every version stays in the history with a one-click **Restore**.

Three things are worth knowing:

- **A proposal changes nothing on its own.** It is a row in a table until a human approves it.
- **"No change proposed" is a real answer.** If the evidence does not support a change, the agent says
  so and the diff comes back empty. That is the system working, not failing.
- **One review is one agent call** and a fairly heavy one (it reads a dozen past runs). It is not free
  against your rate limit — but you run it deliberately, not in a loop.

---

## Resetting

```bash
cd api && npm run db:reset      # deletes data.db, re-migrates, re-seeds
```

This throws away every session, course, and lesson, **and the whole agent version history**. Your
`agents/*.md` files are untouched — they are the source of truth, and the registry rebuilds v1 of each
from them.

---

## Troubleshooting

**`EADDRINUSE: address already in use :::3000`** — something else holds the port (often an older copy
of this backend). `ss -ltnp | grep :3000` to find it.

**The chat says "Connecting…" and never connects** — the backend is not running, or is not on `:3000`.
The web app proxies to it; it cannot start the stream on its own.

**"Cannot reach the API. Is the backend running on :3000?"** — same cause, said plainly.

**Agents run but every reply is generic** — `corpus/materials/` is empty. See
[the corpus](#the-corpus--read-this-before-judging-the-output).

**A lesson failed but the course finished** — that is by design. One bad lesson never kills a course;
it is marked failed and the rest carry on.

**Everything is slow / you hit a rate limit** — a course is ~50 agent calls. Use **Models** in the
sidebar to put `lesson_planner` and `slide_designer` (the two that run *per lesson*) on a cheaper
model. That is the biggest lever you have.
