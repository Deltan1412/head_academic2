import { useCallback, useEffect, useRef, useState } from 'react';
import type { TemplateSummary, TemplateType } from '../lib/types';

const MAX_LINES = 5;

// Grow a textarea with its content up to MAX_LINES, then cap the height and scroll.
function autosize(ta: HTMLTextAreaElement): void {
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
const KIND: Record<TemplateType, { label: string; none: string; hint: string; placeholder: string }> = {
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

interface Props {
  onSend: (content: string) => void;
  disabled?: boolean;
  templates: Record<TemplateType, TemplateSummary[]>;
  active: Record<TemplateType, string | null>;
  onSelectTemplate: (type: TemplateType, slug: string | null) => void;
  onSaveTemplate: (type: TemplateType, name: string, body: string) => Promise<unknown>;
  onOpenMenu?: () => void; // chance to refresh the lists before they show
}

type Menu = { mode: 'closed' } | { mode: 'list' } | { mode: 'new'; type: TemplateType };

export function Composer({
  onSend,
  disabled,
  templates,
  active,
  onSelectTemplate,
  onSaveTemplate,
  onOpenMenu,
}: Props) {
  const [value, setValue] = useState('');
  const [menu, setMenu] = useState<Menu>({ mode: 'closed' });
  const [name, setName] = useState('');
  const [body, setBody] = useState('');
  const [expanded, setExpanded] = useState(false);

  const taRef = useRef<HTMLTextAreaElement>(null);
  // Re-fit the inline box whenever the text changes (typing, send-clear, collapse).
  useEffect(() => {
    if (taRef.current) autosize(taRef.current);
  }, [value, expanded]);

  const submit = useCallback(() => {
    const text = value.trim();
    if (!text) return;
    onSend(text);
    setValue('');
    setExpanded(false);
  }, [value, onSend]);

  const close = () => setMenu({ mode: 'closed' });

  const openMenu = () => {
    onOpenMenu?.();
    setMenu({ mode: 'list' });
  };

  const saveNew = async (type: TemplateType) => {
    if (!name.trim()) return;
    const t = (await onSaveTemplate(type, name.trim(), body)) as TemplateSummary;
    if (t?.slug) onSelectTemplate(type, t.slug); // apply it right away
    setName('');
    setBody('');
    close();
  };

  // One section per type — pick at most one from each.
  const section = (type: TemplateType) => {
    const k = KIND[type];
    return (
      <div key={type}>
        <div className="composer__menu-head">
          {k.label} <span className="muted">· {k.hint}</span>
        </div>
        <button
          className={`composer__menu-item${!active[type] ? ' is-active' : ''}`}
          onClick={() => {
            onSelectTemplate(type, null);
            close();
          }}
        >
          {k.none}
        </button>
        {templates[type].map((t) => (
          <button
            key={t.slug}
            className={`composer__menu-item${t.slug === active[type] ? ' is-active' : ''}`}
            onClick={() => {
              onSelectTemplate(type, t.slug);
              close();
            }}
          >
            {t.name}
          </button>
        ))}
        <button className="composer__menu-item muted" onClick={() => setMenu({ mode: 'new', type })}>
          + New {k.label.toLowerCase()} template…
        </button>
      </div>
    );
  };

  const chip = (type: TemplateType) => {
    const t = templates[type].find((x) => x.slug === active[type]);
    if (!t) return null;
    return (
      <div className="composer__chip" title={`Active ${type} template for this chat`}>
        <span>
          {KIND[type].label}: {t.name}
        </span>
        <button
          className="composer__chip-x"
          onClick={() => onSelectTemplate(type, null)}
          aria-label={`Clear ${type} template`}
        >
          ×
        </button>
      </div>
    );
  };

  return (
    <div className="composer">
      {(active.content || active.design) && (
        <div className="composer__chips">
          {chip('content')}
          {chip('design')}
        </div>
      )}

      <div className="composer__row">
        <div className="composer__plus-wrap">
          <button
            className="composer__plus"
            onClick={() => (menu.mode === 'closed' ? openMenu() : close())}
            title="Content and design templates"
            aria-label="Templates"
          >
            +
          </button>

          {menu.mode !== 'closed' && <div className="composer__backdrop" onClick={close} />}

          {menu.mode === 'list' && (
            <div className="composer__menu">
              {section('content')}
              <div className="composer__menu-sep" />
              {section('design')}
            </div>
          )}

          {menu.mode === 'new' && (
            <div className="composer__menu composer__menu--form">
              <div className="composer__menu-head">New {KIND[menu.type].label.toLowerCase()} template</div>
              <input
                className="composer__field"
                placeholder="Name, e.g. Survival 4-day"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoFocus
              />
              <textarea
                className="composer__field composer__field--area"
                placeholder={KIND[menu.type].placeholder}
                value={body}
                rows={6}
                onChange={(e) => setBody(e.target.value)}
              />
              <div className="composer__menu-actions">
                <button className="btn btn--ghost" onClick={() => setMenu({ mode: 'list' })}>
                  Back
                </button>
                <button
                  className="btn"
                  onClick={() => void saveNew((menu as { type: TemplateType }).type)}
                  disabled={!name.trim()}
                >
                  Save
                </button>
              </div>
            </div>
          )}
        </div>

        <textarea
          ref={taRef}
          className="composer__input"
          placeholder="Brainstorm a course, or ask for a change…"
          value={value}
          rows={1}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <button
          className="composer__expand"
          onClick={() => setExpanded(true)}
          title="Expand editor"
          aria-label="Expand editor"
        >
          ⤢
        </button>
        <button className="btn" onClick={submit} disabled={disabled || !value.trim()}>
          Send
        </button>
      </div>

      {expanded && (
        <div className="modal" onClick={() => setExpanded(false)}>
          <div className="modal__box" onClick={(e) => e.stopPropagation()}>
            <header className="modal__head">
              <h3>Message</h3>
              <button className="btn btn--ghost btn--small" onClick={() => setExpanded(false)}>
                Collapse
              </button>
            </header>
            <textarea
              className="modal__area"
              placeholder="Write your message…"
              value={value}
              autoFocus
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  submit();
                }
              }}
            />
            <div className="modal__actions">
              <span className="muted">Enter for a new line · Cmd/Ctrl+Enter to send</span>
              <button className="btn" onClick={submit} disabled={disabled || !value.trim()}>
                Send
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
