// The agent's tools — all custom MCP tools, all vault-scoped by construction.
// The agent has "full control of the folder" through read_file/write_file/list_dir,
// and signals a finished course idea with propose_course (the deterministic handoff
// to the approval gate). No built-in file tools, so every call stays cheap.
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { listVaultDir, readVaultFile, writeVaultFile, VaultScopeError } from '../vault/files.js';
import { saveTemplate } from '../vault/templates.js';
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
  // Hand a deck off to be built in the background. Absent outside the chat turn (e.g. the
  // lesson writer), where the deck fan-out in generate.ts owns Gamma instead.
  onDeckRequested?: (deck: { title: string; content: string; numCards?: number }) => void;
  // Hand one lesson file off to a background writer. Absent inside that writer itself.
  onLessonWriteRequested?: (job: { slug: string; index: number; notes?: string }) => void;
}

export function buildToolServer(ctx: ToolContext) {
  const server = createSdkMcpServer({
    name: SERVER_NAME,
    version: '3.0.0',
    // Only 7 tools, all used constantly — force them into the turn-1 prompt instead of
    // letting the SDK defer them behind a tool-search step (which cost an extra model
    // round-trip: the ~12s ToolSearch call seen at the start of every chat turn).
    alwaysLoad: true,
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
          'Use for course.md, lesson-N.md, and memory notes. Paths are relative to the vault root: ' +
          'use "memory/note.md", never "vault/memory/note.md".',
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
        'Save a reusable template the teacher can select later from the + menu. Two types: ' +
          '"content" steers WHAT gets built (lesson structure, level/CEFR, extra requirements); ' +
          '"design" steers how the DECK LOOKS (palette, layout, text budget per slide). ' +
          'Body is freeform markdown; use short labelled sections. Re-saving the same name edits it.',
        {
          type: z
            .enum(['content', 'design'])
            .describe('"content" for course structure, "design" for slide look'),
          name: z.string().describe('short human name, e.g. "Survival 4-day"'),
          body: z.string().describe('freeform markdown: the template content, no frontmatter'),
        },
        safe(async ({ type, name, body }) => {
          const t = await saveTemplate(type, name, body);
          return `Saved ${type} template "${t.name}" (${t.slug}). She can select it from the + menu to apply it.`;
        }),
      ),
      tool(
        'push_to_gamma',
        'Start building a Gamma deck from slide markdown. Use when she asks to "generate" or ' +
          '"connect to Gamma" for some content. Pass the exact markdown to push as `content`. ' +
          'The deck builds in the background and its link arrives as a separate chat message, so ' +
          'this returns immediately and you must NOT wait for or invent a link.',
        {
          title: z.string().describe('deck title'),
          content: z.string().describe('the slide markdown to turn into a deck'),
          numCards: z.number().int().positive().optional().describe('slide count; defaults to the server setting'),
        },
        safe(async ({ title, content, numCards }) => {
          if (!ctx.onDeckRequested) return 'Deck pushing is not available in this context.';
          ctx.onDeckRequested({ title, content, numCards });
          return `Deck "${title}" is building in the background (this takes a minute or two). ` +
            'Tell her it is generating and that the link will appear here on its own. ' +
            'Do not claim it is finished and do not make up a URL.';
        }),
      ),
      tool(
        'write_lesson',
        'Write (or rewrite) one lesson file, courses/<slug>/lesson-<index>.md, in the background. ' +
          'ALWAYS use this instead of write_file for lesson content: typing an 11k-character lesson into a ' +
          'tool call blocks your reply for over a minute, while this returns instantly and writes in parallel. ' +
          'The file posts itself into the chat when it is done, so after calling this just tell her it is ' +
          'being written and finish your reply. Never paste the lesson content into chat and never claim ' +
          'the file is already written.',
        {
          slug: z.string().describe('the course slug, i.e. courses/<slug>/'),
          index: z.number().int().positive().describe('lesson number, matching the plan'),
          notes: z
            .string()
            .optional()
            .describe('any steer she gave for THIS lesson, e.g. "one slide per vocabulary word"'),
        },
        safe(async ({ slug, index, notes }) => {
          if (!ctx.onLessonWriteRequested) return 'Background lesson writing is not available in this context.';
          ctx.onLessonWriteRequested({ slug, index, notes });
          return `Lesson ${index} of ${slug} is being written in the background (a minute or two). ` +
            'Tell her it is on its way and that it will appear here on its own. Do not paste the lesson.';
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
          level: z
            .string()
            .optional()
            .describe("her level label, e.g. \"Level 4\" — OMIT unless she asked for levels; without it the lessons sit directly under the course"),
          band: z.string().optional().describe('CEFR band, e.g. "A2+ to B1-"'),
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
          // A level is just an optional folder: she gets one only if she asked for it.
          const level: LevelPlan | null = args.level
            ? { index: 1, label: args.level, band: args.band ?? '', objective: '', lessons }
            : null;
          const plan: CoursePlan = {
            slug: args.slug,
            title: args.title,
            status: 'awaiting_approval',
            template: null, // stamped with the session's active profile in chat.ts
            lessons: level ? [] : lessons,
            levels: level ? [level] : [],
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
    `mcp__${SERVER_NAME}__write_lesson`,
    `mcp__${SERVER_NAME}__propose_course`,
  ];

  return { server, serverName: SERVER_NAME, allowedTools };
}
