import { useCallback, useEffect, useRef, useState } from 'react';
import type { TemplateSummary } from '../lib/types';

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

interface Props {
  onSend: (content: string) => void;
  disabled?: boolean;
  templates: TemplateSummary[];
  activeTemplate: string | null;
  onSelectTemplate: (slug: string | null) => void;
  onSaveTemplate: (name: string, body: string) => Promise<unknown>;
  onOpenMenu?: () => void; // chance to refresh the list before it shows
}

type Menu = 'closed' | 'list' | 'new';

export function Composer({
  onSend,
  disabled,
  templates,
  activeTemplate,
  onSelectTemplate,
  onSaveTemplate,
  onOpenMenu,
}: Props) {
  const [value, setValue] = useState('');
  const [menu, setMenu] = useState<Menu>('closed');
  const [name, setName] = useState('');
  const [body, setBody] = useState('');
  const [expanded, setExpanded] = useState(false);

  const taRef = useRef<HTMLTextAreaElement>(null);
  // Re-fit the inline box whenever the text changes (typing, send-clear, collapse).
  useEffect(() => {
    if (taRef.current) autosize(taRef.current);
  }, [value, expanded]);

  const active = templates.find((t) => t.slug === activeTemplate);

  const submit = useCallback(() => {
    const text = value.trim();
    if (!text) return;
    onSend(text);
    setValue('');
    setExpanded(false);
  }, [value, onSend]);

  const openMenu = () => {
    onOpenMenu?.();
    setMenu('list');
  };

  const saveNew = async () => {
    if (!name.trim()) return;
    const t = (await onSaveTemplate(name.trim(), body)) as TemplateSummary;
    if (t?.slug) onSelectTemplate(t.slug); // apply it right away
    setName('');
    setBody('');
    setMenu('closed');
  };

  return (
    <div className="composer">
      {active && (
        <div className="composer__chip" title="Active output profile for this chat">
          <span>Profile: {active.name}</span>
          <button className="composer__chip-x" onClick={() => onSelectTemplate(null)} aria-label="Clear profile">
            ×
          </button>
        </div>
      )}

      <div className="composer__row">
        <div className="composer__plus-wrap">
          <button
            className="composer__plus"
            onClick={() => (menu === 'closed' ? openMenu() : setMenu('closed'))}
            title="Output profile (template)"
            aria-label="Output profile"
          >
            +
          </button>

          {menu !== 'closed' && <div className="composer__backdrop" onClick={() => setMenu('closed')} />}

          {menu === 'list' && (
            <div className="composer__menu">
              <div className="composer__menu-head">Output profile</div>
              <button
                className={`composer__menu-item${!activeTemplate ? ' is-active' : ''}`}
                onClick={() => {
                  onSelectTemplate(null);
                  setMenu('closed');
                }}
              >
                None (house style only)
              </button>
              {templates.map((t) => (
                <button
                  key={t.slug}
                  className={`composer__menu-item${t.slug === activeTemplate ? ' is-active' : ''}`}
                  onClick={() => {
                    onSelectTemplate(t.slug);
                    setMenu('closed');
                  }}
                >
                  {t.name}
                </button>
              ))}
              <div className="composer__menu-sep" />
              <button className="composer__menu-item" onClick={() => setMenu('new')}>
                + New template…
              </button>
            </div>
          )}

          {menu === 'new' && (
            <div className="composer__menu composer__menu--form">
              <div className="composer__menu-head">New template</div>
              <input
                className="composer__field"
                placeholder="Name, e.g. Survival 4-day"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoFocus
              />
              <textarea
                className="composer__field composer__field--area"
                placeholder={'Structure, level, requirements, slide design…'}
                value={body}
                rows={6}
                onChange={(e) => setBody(e.target.value)}
              />
              <div className="composer__menu-actions">
                <button className="btn btn--ghost" onClick={() => setMenu('list')}>
                  Back
                </button>
                <button className="btn" onClick={() => void saveNew()} disabled={!name.trim()}>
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
