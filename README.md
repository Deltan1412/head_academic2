# head_academic v3

A local, single-user app for one English teacher. Chat with an AI to brainstorm a course, approve the
outline, and it writes every lesson in her house style and pushes each one to Gamma as a slide deck.

One agent, one folder. All state lives as plain markdown in `vault/` — no database. The agent reads
`vault/memory/` before every course and writes back what it learns, so it stops repeating mistakes.

```
head_academic_v3.md   ← the agent's house-style guidance (the "corpus")
vault/                ← everything the agent controls
  memory/             ← Obsidian-style .md notes it reads first + updates
  courses/<slug>/     ← course.md, lesson-N.md, plan.json (per course)
server/               ← thin Node API (Agent SDK + SSE + Gamma). Logic only.
web/                  ← Vite + React chat UI. Components render; hooks hold the logic.
```

## Requirements

- **Node.js 20+** (built on 22).
- **A Claude subscription** (Pro/Max). Log in once with `claude`; the Agent SDK uses
  `~/.claude/.credentials.json`. **Do not set `ANTHROPIC_API_KEY`** — it bills an API account instead.
- **A Gamma API key** — optional. Without it, decks download as markdown; everything else works.

## Setup

```bash
cd server && npm install
cd ../web && npm install
```

Add your Gamma key to `server/.env` (`GAMMA_API_KEY=...`) to enable auto-push.

## Run (two terminals)

```bash
cd server && npm run dev     # API on http://localhost:3000
cd web && npm run dev        # UI  on http://localhost:5173
```

Open **http://localhost:5173**. The UI proxies `/api` to the backend.

## How it flows

1. **Chat** to brainstorm. Replies stream instantly.
2. When she settles on an idea, the agent writes `course.md` and **proposes** the course — it appears in
   the right panel with an **Approve** button. The backend stops and waits.
3. **Approve** → lessons generate in the background (progress bar) while she keeps chatting. Each finished
   lesson is pushed to Gamma; the deck link appears on the lesson. Tick only the lessons (or levels) she
   wants first — the untouched ones stay pending and the Approve button comes back for them later.

## Switching the Claude model

The model picker at the bottom of the sidebar lists every model your subscription can use (Opus, Sonnet,
Haiku, …) plus **Default (recommended)**. The choice is saved to `vault/.settings.json` and applies to the
**next** turn — a generation already in flight keeps the model it started with. Opus gives the best writing;
Sonnet/Haiku are cheaper on your rate limit for quick brainstorming.

## The house style

`head_academic_v3.md` is the single source of her style — word-type days (noun/verb/adjective),
chunk-based vocab, light grammar, the course/lesson file shapes, and the slide aesthetic. Edit it to
change how every course is written.
