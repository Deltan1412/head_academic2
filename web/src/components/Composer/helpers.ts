import type { Upload } from '../../api/uploads';
import type { TemplateSummary, TemplateType } from '../../lib/types';

export const MAX_LINES = 5;

// "gamma.app/docs/My-Survival-Deck-abc123" -> "My Survival Deck", so pasting a deck URL
// pre-fills a readable name. Mirrors gammaDocId() on the server (trailing token is the id).
export function nameFromGammaUrl(url: string): string {
  const seg = url.trim().replace(/[?#].*$/, '').replace(/\/+$/, '').split('/').pop() ?? '';
  const words = seg.includes('-') ? seg.slice(0, seg.lastIndexOf('-')) : seg;
  return words.replace(/[-_]+/g, ' ').trim();
}

// Grow a textarea with its content up to MAX_LINES, then cap the height and scroll.
export function autosize(ta: HTMLTextAreaElement): void {
  ta.style.height = 'auto';
  const cs = getComputedStyle(ta);
  const lineHeight = parseFloat(cs.lineHeight) || 20;
  const vPad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
  const vBorder = parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth);
  const maxH = lineHeight * MAX_LINES + vPad + vBorder;
  const needed = ta.scrollHeight + vBorder;
  ta.style.height = `${Math.min(needed, maxH)}px`;
  ta.style.overflowY = needed > maxH ? 'auto' : 'hidden';
}

// Fold a quoted selection into the draft: markdown blockquote, then a blank line to type in.
export function appendQuote(draft: string, text: string): string {
  const q = text
    .trim()
    .split('\n')
    .map((l) => `> ${l}`)
    .join('\n');
  return (draft.trim() ? `${draft.replace(/\n+$/, '')}\n\n` : '') + q + '\n\n';
}

// Attachments ride in the message text itself, one line each below what she typed — so they
// survive reload, branch switches and edit-and-rerun exactly like the rest of the message.
// The server writes the line (it knows what conversion happened); this only places it.
export function withAttachments(text: string, files: Upload[]): string {
  if (!files.length) return text;
  return [text, ...files.map((f) => f.line)].filter(Boolean).join('\n\n');
}

// Per-type copy, so the menu and the new-template form explain themselves.
export const KIND: Record<TemplateType, { label: string; none: string; hint: string; placeholder: string }> = {
  content: {
    label: 'Content',
    none: 'None (house style only)',
    hint: 'What gets built',
    placeholder: 'Lesson structure, level/CEFR, extra requirements…',
  },
  design: {
    label: 'Design',
    none: 'None (Gamma default look)',
    hint: 'How the deck looks',
    placeholder: 'Palette, layout, one item per slide, word budget…\n\nOr paste a Gamma deck URL to reuse its design.',
  },
};

export interface Props {
  onSend: (content: string) => void;
  // Cancels the running turn and resolves with the prompt to restore in the box.
  onCancel: () => Promise<string | null>;
  disabled?: boolean;
  templates: Record<TemplateType, TemplateSummary[]>;
  active: Record<TemplateType, string | null>;
  onSelectTemplate: (type: TemplateType, slug: string | null) => void;
  onSaveTemplate: (type: TemplateType, name: string, body: string) => Promise<unknown>;
  onOpenMenu?: () => void; // chance to refresh the lists before they show
  // A passage quoted out of the transcript; `n` bumps per click so the same text can be added twice.
  quote?: { text: string; n: number };
}
