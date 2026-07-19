// Folds vault/memory/*.md into the system prompt — but bounded, the way an LLM manages
// its context window rather than dumping everything:
//   working set (always in prompt): pinned standing-rule notes in full, then the most
//     recently edited notes until a char budget fills;
//   recall store (out of prompt): everything else, listed as a one-line index the agent
//     reads on demand via read_file (it's already told to read memory before proposing).
// This keeps per-turn tokens flat as the vault grows, and never silently drops a note.
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';

const MEMORY_DIR = path.join(config.vaultDir, 'memory');
const CORE_BUDGET = 12000; // chars of full-text notes kept in the working set

export interface MemNote {
  file: string;
  body: string; // trimmed, without a trailing newline
  pinned: boolean; // frontmatter `pin: true` — a standing rule that must always apply
  mtimeMs: number;
  title: string; // first `# heading`, for the recall index
}

function frontmatter(body: string): string {
  const m = body.match(/^---\n([\s\S]*?)\n---/);
  return m ? m[1] : '';
}
function firstHeading(body: string): string {
  const m = body.match(/^#\s+(.+)$/m);
  return m ? m[1].trim() : '';
}

// Pure split of notes into working set vs recall index, given a char budget. Pinned notes
// are always in the working set (warn elsewhere if they alone blow the budget); remaining
// budget goes to the most-recently-edited notes; the rest fall through to the index.
export function selectNotes(notes: MemNote[], budget: number): { full: MemNote[]; index: MemNote[] } {
  const byRecency = [...notes].sort((a, b) => b.mtimeMs - a.mtimeMs);
  const full = byRecency.filter((n) => n.pinned);
  let used = full.reduce((s, n) => s + n.body.length, 0);
  const index: MemNote[] = [];
  for (const n of byRecency.filter((n) => !n.pinned)) {
    if (used + n.body.length <= budget) {
      full.push(n);
      used += n.body.length;
    } else {
      index.push(n);
    }
  }
  return { full, index };
}

export async function loadMemory(): Promise<string> {
  let files: string[];
  try {
    files = (await fs.readdir(MEMORY_DIR)).filter((f) => f.endsWith('.md'));
  } catch {
    return '';
  }

  const notes: MemNote[] = [];
  for (const f of files) {
    const full = path.join(MEMORY_DIR, f);
    const [raw, stat] = await Promise.all([
      fs.readFile(full, 'utf8').catch(() => ''),
      fs.stat(full).catch(() => null),
    ]);
    const body = raw.trim();
    if (!body) continue;
    notes.push({
      file: f,
      body,
      pinned: /^pin:\s*true\s*$/m.test(frontmatter(body)),
      mtimeMs: stat?.mtimeMs ?? 0,
      title: firstHeading(body) || f,
    });
  }
  if (!notes.length) return '';

  const { full, index } = selectNotes(notes, CORE_BUDGET);

  // Visible signal instead of a silent drop: if the pinned notes alone overflow the budget,
  // it's time to compact them (the LLM equivalent of summarizing a full context window).
  const pinnedChars = notes.filter((n) => n.pinned).reduce((s, n) => s + n.body.length, 0);
  if (pinnedChars > CORE_BUDGET) {
    console.warn(`[memory] pinned notes are ${pinnedChars} chars, over the ${CORE_BUDGET} budget — compact them.`);
  }

  const parts = full.map((n) => `### memory/${n.file}\n${n.body}`);
  if (index.length) {
    const lines = index.map((n) => `- memory/${n.file} — ${n.title}`).join('\n');
    parts.push(`### More memory notes (read_file any that are relevant before you answer)\n${lines}`);
  }
  return parts.join('\n\n');
}
