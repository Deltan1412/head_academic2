import { useCallback, useEffect, useRef, useState } from 'react';
import type { TemplateType } from '../../lib/types';
import { autosize, KIND, type Props } from './helpers';
import { TemplateMenu } from './TemplateMenu';
import { ExpandedEditor } from './ExpandedEditor';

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

  // One pill in the chip row above the input, e.g. "Design: Cream & Rose" with an "×".
  const chip = (type: TemplateType) => {
    const t = templates[type].find((x) => x.slug === active[type]);
    if (!t) return null;
    return (
      <div className="composer__chip" title={`Active ${type} template for this chat`}>
        <span>
          {KIND[type].label}: {t.name}
        </span>
        {/* The "×" that clears this pill */}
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
    // The whole composer bar pinned at the bottom of the chat.
    <div className="composer">
      {/* Chip row ABOVE the input — the active content/design pills. Hidden when neither is set. */}
      {(active.content || active.design) && (
        <div className="composer__chips">
          {chip('content')}
          {chip('design')}
        </div>
      )}

      {/* The input row itself: [+]  [ text box ]  [⤢]  [Send] */}
      <div className="composer__row">
        {/* Left "+" button and the templates popover that hangs off it */}
        <TemplateMenu
          templates={templates}
          active={active}
          onSelectTemplate={onSelectTemplate}
          onSaveTemplate={onSaveTemplate}
          onOpenMenu={onOpenMenu}
        />

        {/* The main message box — one line that auto-grows to 5; Enter sends, Shift+Enter newline */}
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
        {/* The "⤢" icon to the right of the box — opens the big editor modal */}
        <button
          className="composer__expand"
          onClick={() => setExpanded(true)}
          title="Expand editor"
          aria-label="Expand editor"
        >
          ⤢
        </button>
        {/* The Send button at the far right */}
        <button className="btn" onClick={submit} disabled={disabled || !value.trim()}>
          Send
        </button>
      </div>

      {/* Expanded editor: a centered modal with a large textarea, over the whole app */}
      {expanded && (
        <ExpandedEditor
          value={value}
          disabled={disabled}
          onChange={setValue}
          onSubmit={submit}
          onClose={() => setExpanded(false)}
        />
      )}
    </div>
  );
}
