// Wraps the Claude Agent SDK query() into two operations the services use:
//   runChatTurn     — one streamed brainstorming/chat turn (may call propose_course)
//   runLessonWriter — one non-interactive turn that writes a single lesson file
// Auth is the Claude subscription via ~/.claude/.credentials.json (no API key).
import { query } from '@anthropic-ai/claude-agent-sdk';
import { buildSystemPrompt, renderTranscript } from './prompt.js';
import { buildToolServer, type ToolContext } from './tools.js';
import { resolveModel } from '../vault/settings.js';
import { findLesson } from '../vault/store.js';
import { isInVault } from '../vault/files.js';
import { config } from '../config.js';
import { log } from '../log.js';
import type { CoursePlan, Message } from '../types.js';

interface RunOptions {
  systemPrompt: string | string[];
  prompt: string;
  ctx: ToolContext;
  tag: string; // short label for the activity log, e.g. "chat" or "lesson-2"
  abortController?: AbortController; // set to let the caller cancel the turn mid-flight
  onToken?: (text: string) => void;
  onActivity?: (text: string) => void; // same play-by-play the debug log gets, for the UI
}

// A short human hint for a tool call: the file path, or a course title/slug.
function describeTool(name: string, input: any): string {
  const short = name.replace(/^mcp__[^_]+__|^mcp__.*?__/, ''); // strip mcp__server__ prefix
  const hint = input?.path ?? input?.title ?? input?.slug ?? '';
  const size = typeof input?.content === 'string' ? ` (${input.content.length} chars)` : '';
  return `${short}${hint ? ' ' + hint : ''}${size}`;
}

// Low-level single turn. Streams text deltas out via onToken, returns the full text.
// Logs a timestamped play-by-play so a slow turn is explainable: which tools it called,
// when it stopped thinking and started writing, and where the wall-clock actually went.
async function runQuery(opts: RunOptions): Promise<string> {
  const { server, serverName, allowedTools } = buildToolServer(opts.ctx);
  let text = '';

  const start = Date.now();
  const at = () => `+${((Date.now() - start) / 1000).toFixed(1)}s`;
  // trace: one JSON line to the debug log + a pretty console line for live watching.
  const trace = (phase: string, fields: Record<string, unknown>, pretty: string) => {
    log('agent', { tag: opts.tag, phase, atMs: Date.now() - start, ...fields });
    console.log(`[agent ${opts.tag}] ${pretty}`);
    opts.onActivity?.(pretty);
  };
  let wroteText = false; // flip on the first text delta, so we timestamp thinking->writing

  // Resolved per-run, so a model change from the UI takes effect on the next turn.
  const model = await resolveModel();
  trace('start', { model: model ?? null }, `start${model ? ` (${model})` : ''}`);

  const iterator = query({
    prompt: opts.prompt,
    options: {
      systemPrompt: opts.systemPrompt,
      ...(model ? { model } : {}),
      ...(opts.abortController ? { abortController: opts.abortController } : {}),
      mcpServers: { [serverName]: server },
      // Read is the one built-in tool we take: it renders PDFs and images to the model, which
      // is how an attached deck's design reaches it at all. Unlike our read_file it is NOT
      // vault-scoped by construction, so canUseTool below is what keeps it inside the vault.
      allowedTools: [...allowedTools, 'Read'],
      canUseTool: async (toolName, input) => {
        if (toolName !== 'Read') return { behavior: 'allow', updatedInput: input };
        const target = String(input?.file_path ?? '');
        if (target && isInVault(target)) return { behavior: 'allow', updatedInput: input };
        return { behavior: 'deny', message: `Read is limited to the vault; ${target} is outside it.` };
      },
      cwd: config.vaultDir, // so a vault-relative path the model guesses at still lands right
      settingSources: [], // don't sweep CLAUDE.md / project settings off disk
      includePartialMessages: true,
      permissionMode: 'bypassPermissions',
      maxTurns: 24,
    },
  });

  for await (const msg of iterator as AsyncIterable<any>) {
    if (msg.type === 'stream_event') {
      const ev = msg.event;
      if (ev?.type === 'content_block_delta' && ev.delta?.type === 'text_delta') {
        if (!wroteText) {
          wroteText = true;
          trace('writing', {}, `${at()} writing reply`);
        }
        opts.onToken?.(ev.delta.text);
      }
    } else if (msg.type === 'assistant') {
      for (const block of msg.message?.content ?? []) {
        if (block.type === 'text') text += block.text;
        else if (block.type === 'tool_use') {
          const short = block.name.replace(/^mcp__.*?__/, '');
          trace('tool', { tool: short, input: block.input }, `${at()} tool ${describeTool(block.name, block.input)}`);
        }
      }
    } else if (msg.type === 'result') {
      const inTok = msg.usage?.input_tokens ?? 0;
      const outTok = msg.usage?.output_tokens ?? 0;
      const wall = ((msg.duration_ms ?? 0) / 1000).toFixed(1);
      const api = ((msg.duration_api_ms ?? 0) / 1000).toFixed(1);
      const ttft = msg.ttft_ms != null ? `${(msg.ttft_ms / 1000).toFixed(1)}s` : 'n/a';
      trace(
        'done',
        { wallMs: msg.duration_ms, apiMs: msg.duration_api_ms, ttftMs: msg.ttft_ms ?? null, numTurns: msg.num_turns, inTok, outTok },
        `done  ${wall}s wall · ${api}s api · ttft ${ttft} · ${msg.num_turns} turns · ${inTok} in / ${outTok} out tok`,
      );
    }
  }
  return text.trim();
}

// A brainstorming/chat turn. Returns the reply text and any course the agent proposed.
export async function runChatTurn(args: {
  history: Message[];
  userMessage: string;
  profile?: string; // active output-profile template for this session, if any
  abortController?: AbortController;
  onToken: (text: string) => void;
  onActivity?: (text: string) => void;
  onDeckRequested?: ToolContext['onDeckRequested'];
  onLessonWriteRequested?: ToolContext['onLessonWriteRequested'];
}): Promise<{ text: string; proposed: CoursePlan | null }> {
  const systemPrompt = await buildSystemPrompt(args.profile);
  const transcript = renderTranscript(args.history);
  const prompt = transcript
    ? `Conversation so far:\n${transcript}\n\nTeacher: ${args.userMessage}`
    : args.userMessage;

  let proposed: CoursePlan | null = null;
  const text = await runQuery({
    systemPrompt,
    prompt,
    tag: 'chat',
    abortController: args.abortController,
    onToken: args.onToken,
    onActivity: args.onActivity,
    ctx: {
      onProposeCourse: async (plan) => {
        proposed = plan;
      },
      onDeckRequested: args.onDeckRequested,
      onLessonWriteRequested: args.onLessonWriteRequested,
    },
  });
  return { text, proposed };
}

// Restyle a deck's markdown to a slide-design template, just before it goes to Gamma.
// Deliberately NOT given the house style or the vault: it is a formatting pass over one
// file, so a small self-contained prompt keeps it fast and stops it rewriting the teaching.
export async function runDesignApply(args: {
  markdown: string;
  design: string; // the design note's body
  title: string;
}): Promise<string> {
  const text = await runQuery({
    systemPrompt:
      'You restyle slide markdown to a design specification. Keep every slide, all teaching content, ' +
      'wording and order exactly as given — only change presentation: slide layout, headings, design ' +
      'notes, per-slide text budget, colour/aesthetic instructions. Output the complete restyled ' +
      'markdown and nothing else: no preamble, no code fence, no commentary.',
    prompt:
      `Design specification:\n${args.design}\n\n` +
      `Restyle this deck ("${args.title}") to that specification:\n\n${args.markdown}`,
    tag: 'design',
    ctx: { onProposeCourse: async () => {} },
  });
  // A stray fence or an empty/refused turn must never lose the original deck.
  const cleaned = text.replace(/^```(?:markdown|md)?\n?/, '').replace(/\n?```$/, '').trim();
  return cleaned.length > 200 ? cleaned : args.markdown;
}

// Generate one lesson's markdown into courses/<slug>/lesson-<index>.md.
export async function runLessonWriter(args: {
  plan: CoursePlan;
  lessonIndex: number;
  profile?: string; // active output-profile template for this session, if any
  notes?: string; // per-lesson steer from the chat ("one slide per vocabulary word")
  abortController?: AbortController; // set to let the caller stop the write mid-flight
  onActivity?: (text: string) => void;
}): Promise<void> {
  const systemPrompt = await buildSystemPrompt(args.profile);
  // A lesson sits either directly under the course or inside a level; both are valid.
  const level = args.plan.levels.find((lv) => lv.lessons.some((l) => l.index === args.lessonIndex));
  const lesson = findLesson(args.plan, args.lessonIndex);
  if (!lesson) throw new Error(`lesson ${args.lessonIndex} not in plan`);

  const prompt =
    `Write lesson ${lesson.index} of the course at courses/${args.plan.slug}/.\n` +
    `First read courses/${args.plan.slug}/course.md for the full plan and vocabulary.\n` +
    `It belongs to ${level?.label ?? 'the course'}${level?.band ? ` (${level.band})` : ''}.\n` +
    `This is a ${lesson.wordType} day titled "${lesson.title}".\n` +
    `Objective: ${lesson.objective}\n\n` +
    (args.notes ? `She asked specifically for: ${args.notes}\n\n` : '') +
    `Produce the complete slide-by-slide lesson following the house style (Purpose / Content / ` +
    `Teacher Action / Student Output / Design Notes per slide) and save it with write_file to ` +
    `courses/${args.plan.slug}/lesson-${lesson.index}.md. Write the file; do not print it in chat.`;

  await runQuery({
    systemPrompt,
    prompt,
    tag: `lesson-${lesson.index}`,
    abortController: args.abortController,
    onActivity: args.onActivity,
    ctx: { onProposeCourse: async () => {} }, // not used during generation
  });
}
