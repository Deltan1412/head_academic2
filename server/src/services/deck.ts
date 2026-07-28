// The one path from material markdown to a Gamma deck. Two callers reach it — the manual
// push in the Materials panel and the agent's in-chat deck request — and they must apply a
// design template the same way, so the logic lives here rather than in either of them.
import { createDeck, createDeckFromTemplate, type GammaResult } from '../gamma/client.js';
import { readTemplate } from '../vault/templates.js';
import { runDesignApply } from '../agent/runner.js';
import { trackInFlight } from '../inflight.js';
import { config } from '../config.js';

export async function pushToGamma(opts: {
  markdown: string;
  title: string;
  designSlug?: string | null;
  numCards?: number;
}): Promise<GammaResult> {
  const design = opts.designSlug ? await readTemplate('design', opts.designSlug) : null;
  if (opts.designSlug && !design) {
    return { ok: false, gammaUrl: null, error: `design template "${opts.designSlug}" not found` };
  }

  // Restyle the markdown to the design note first — same slides, same words, new presentation.
  const inputText = design
    ? await runDesignApply({ markdown: opts.markdown, design: design.body, title: opts.title })
    : opts.markdown;

  // A design note naming a Gamma deck (`gamma:` frontmatter) remixes that deck, so the
  // teacher's own layout and theme carry over. Otherwise generate from scratch.
  return trackInFlight(() =>
    design?.gamma
      ? createDeckFromTemplate({ templateRef: design.gamma, inputText, title: opts.title })
      : createDeck({
          inputText,
          title: opts.title,
          numCards: opts.numCards ?? config.gammaNumCards,
          themeName: design?.theme || undefined,
        }),
  );
}
