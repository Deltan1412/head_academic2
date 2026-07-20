// The agent's tools — all custom MCP tools, all vault-scoped by construction.
// The agent has "full control of the folder" through read_file/write_file/list_dir,
// and signals a finished course idea with propose_course (the deterministic handoff
// to the approval gate). No built-in file tools, so every call stays cheap.
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { listVaultDir, readVaultFile, writeVaultFile, VaultScopeError } from '../vault/files.js';
import { saveTemplate } from '../vault/templates.js';
import { createDeck } from '../gamma/client.js';
import { config } from '../config.js';
import type { CoursePlan, LessonPlan, LevelPlan, WordType } from '../types.js';

const SERVER_NAME = 'head_academic';

function textResult(text: string) {
  return { content: [{ type: 'text' as const, text }] };
}

// Wrap a handler so vault errors come back as tool output the agent can react to,
// rather than throwing and aborting the turn.
function safe<T>(fn: (args: T) => Promise<string>) {
  return async (args: T) => {
    try {
      return textResult(await fn(args));
    } catch (err: any) {
      const msg = err instanceof VaultScopeError ? `Blocked: ${err.message}` : `Error: ${err?.message ?? err}`;
      return textResult(msg);
    }
  };
}

export interface ToolContext {
  onProposeCourse: (plan: CoursePlan) => Promise<void>;
}

export function buildToolServer(ctx: ToolContext) {
  const server = createSdkMcpServer({
    name: SERVER_NAME,
    version: '3.0.0',
    tools: [
      tool(
        'read_file',
        'Read a UTF-8 text file from the vault. Path is relative to the vault root.',
        { path: z.string() },
        safe(async ({ path }) => await readVaultFile(path)),
      ),
      tool(
        'write_file',
        'Create or overwrite a text file in the vault (parent folders are created). ' +
          'Use for course.md, lesson-N.md, and memory notes.',
        { path: z.string(), content: z.string() },
        safe(async ({ path, content }) => {
          await writeVaultFile(path, content);
          return `Wrote ${path} (${content.length} chars).`;
        }),
      ),
      tool(
        'list_dir',
        'List the entries in a vault folder. Omit path for the vault root.',
        { path: z.string().optional() },
        safe(async ({ path }) => {
          const entries = await listVaultDir(path ?? '');
          if (!entries.length) return '(empty)';
          return entries.map((e) => `${e.type === 'dir' ? '[dir] ' : '      '}${e.name}`).join('\n');
        }),
      ),
      tool(
        'save_template',
        'Save a reusable output profile (template) the teacher can select later to steer a new course. ' +
          'Bundle whatever she wants applied: lesson structure, level/CEFR, extra requirements, slide-design ' +
          'style. Body is freeform markdown; use short labelled sections. Re-saving the same name edits it.',
        {
          name: z.string().describe('short human name, e.g. "Survival 4-day"'),
          body: z.string().describe('freeform markdown: the profile content, no frontmatter'),
        },
        safe(async ({ name, body }) => {
          const t = await saveTemplate(name, body);
          return `Saved template "${t.name}" (${t.slug}). She can select it from the + menu to apply it.`;
        }),
      ),
      tool(
        'push_to_gamma',
        'Turn slide markdown into a Gamma deck and get back a shareable link. Use when she asks to ' +
          '"generate" or "connect to Gamma" for some content. Pass the exact markdown to push as `content`. ' +
          'If Gamma is not configured it returns a clear notice (nothing is lost).',
        {
          title: z.string().describe('deck title'),
          content: z.string().describe('the slide markdown to turn into a deck'),
          numCards: z.number().int().positive().optional().describe('slide count; defaults to the server setting'),
        },
        safe(async ({ title, content, numCards }) => {
          const result = await createDeck({ inputText: content, title, numCards: numCards ?? config.gammaNumCards });
          if (result.ok && result.gammaUrl) return `Deck created: ${result.gammaUrl}`;
          return `Gamma push did not complete (${result.error ?? 'unknown error'}). ` +
            'Tell her and offer the markdown as a fallback.';
        }),
      ),
      tool(
        'propose_course',
        'Finalize a course idea for the teacher to approve. Call this ONLY after she has ' +
          'confirmed the idea and you have written courses/<slug>/course.md. Do NOT write the ' +
          'lesson files yet — the fan-out runs after she approves.',
        {
          slug: z.string().describe('kebab-case; must match the courses/<slug>/ folder you wrote course.md into'),
          title: z.string(),
          level: z.string().describe("the teacher's level label, e.g. \"Level 4\""),
          band: z.string().describe('CEFR band, e.g. "A2+ to B1-"'),
          lessons: z
            .array(
              z.object({
                wordType: z.enum(['noun', 'verb', 'adjective']),
                title: z.string(),
                objective: z.string(),
              }),
            )
            .min(1),
        },
        async (args) => {
          const nowIso = new Date().toISOString();
          const lessons: LessonPlan[] = args.lessons.map((l, i) => ({
            index: i + 1,
            wordType: l.wordType as WordType,
            title: l.title,
            objective: l.objective,
            status: 'pending',
            deckStatus: 'pending',
            gammaUrl: null,
          }));
          // The chat proposal makes a single-level course; she can split it into more
          // levels later from the management view.
          const level: LevelPlan = { index: 1, label: args.level, band: args.band, objective: '', lessons };
          const plan: CoursePlan = {
            slug: args.slug,
            title: args.title,
            status: 'awaiting_approval',
            template: null, // stamped with the session's active profile in chat.ts
            levels: [level],
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          await ctx.onProposeCourse(plan);
          return textResult(
            `Course "${args.title}" proposed with ${lessons.length} lesson(s). ` +
              'Tell the teacher it is ready and ask her to approve to generate the lessons and slide decks.',
          );
        },
      ),
    ],
  });

  const allowedTools = [
    `mcp__${SERVER_NAME}__read_file`,
    `mcp__${SERVER_NAME}__write_file`,
    `mcp__${SERVER_NAME}__list_dir`,
    `mcp__${SERVER_NAME}__save_template`,
    `mcp__${SERVER_NAME}__push_to_gamma`,
    `mcp__${SERVER_NAME}__propose_course`,
  ];

  return { server, serverName: SERVER_NAME, allowedTools };
}
