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
  disabled?: boolean;
  templates: Record<TemplateType, TemplateSummary[]>;
  active: Record<TemplateType, string | null>;
  onSelectTemplate: (type: TemplateType, slug: string | null) => void;
  onSaveTemplate: (type: TemplateType, name: string, body: string) => Promise<unknown>;
  onOpenMenu?: () => void; // chance to refresh the lists before they show
}
