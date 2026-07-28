import { useEffect, useRef, useState } from 'react';
import type { Message } from '../lib/types';
import { Markdown } from './Markdown';

interface Props {
  message: Message;
  disabled?: boolean; // a turn is running — don't let her start a second one
  onEdit: (messageId: string, content: string) => void;
  onSwitchVersion: (messageId: string) => void;
}

// One message in the chat. Her own messages can be re-worded in place: saving reverts the
// conversation to that point and re-runs from there. The replies the old wording produced
// are not destroyed — they stay on a sibling branch, reachable through the ‹ 1/2 › pager.
export function MessageBubble({ message, disabled, onEdit, onSwitchVersion }: Props) {
  const [draft, setDraft] = useState<string | null>(null); // non-null = editing
  const taRef = useRef<HTMLTextAreaElement>(null);

  // Open the editor with the caret at the end, sized to the text already there.
  useEffect(() => {
    const ta = taRef.current;
    if (draft === null || !ta) return;
    ta.style.height = `${ta.scrollHeight}px`;
    ta.setSelectionRange(ta.value.length, ta.value.length);
  }, [draft !== null]);

  const save = () => {
    const text = draft?.trim();
    setDraft(null);
    // Re-sending the identical text would fork the conversation for nothing.
    if (text && text !== message.content) onEdit(message.id, text);
  };

  const versions = message.versions ?? [];
  const at = message.versionIndex ?? 0;

  if (draft !== null) {
    return (
      <div className="bubble bubble--user bubble--editing">
        <textarea
          ref={taRef}
          className="bubble__edit"
          value={draft}
          autoFocus
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setDraft(null);
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              save();
            }
          }}
        />
        <div className="bubble__edit-actions">
          <span className="muted">Esc to discard · Cmd/Ctrl+Enter to save</span>
          <button className="btn btn--ghost btn--small" onClick={() => setDraft(null)}>
            Cancel
          </button>
          <button className="btn btn--small" onClick={save} disabled={!draft.trim()}>
            Save & resend
          </button>
        </div>
      </div>
    );
  }

  // An assistant message with a single wording has no controls at all — skip the row rather
  // than pad every reply with empty space.
  const hasTools = message.role === 'user' || versions.length > 1;

  return (
    <div className={`bubble bubble--${message.role}`}>
      <Markdown text={message.content} />
      {hasTools && (
      <div className="bubble__tools">
        {/* Only shows once this message has more than one wording. */}
        {versions.length > 1 && (
          <span className="bubble__versions">
            <button
              className="bubble__arrow"
              onClick={() => onSwitchVersion(versions[at - 1])}
              disabled={at === 0}
              aria-label="Previous version of this message"
            >
              ‹
            </button>
            {at + 1}/{versions.length}
            <button
              className="bubble__arrow"
              onClick={() => onSwitchVersion(versions[at + 1])}
              disabled={at === versions.length - 1}
              aria-label="Next version of this message"
            >
              ›
            </button>
          </span>
        )}
        {message.role === 'user' && (
          <button
            className="bubble__edit-btn"
            onClick={() => setDraft(message.content)}
            disabled={disabled}
            title={disabled ? 'Wait for the current reply to finish' : 'Edit and resend from here'}
            aria-label="Edit this message"
          >
            ✎
          </button>
        )}
      </div>
      )}
    </div>
  );
}
