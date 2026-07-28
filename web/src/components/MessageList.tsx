import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import type { CoursePlan, Message, TemplateSummary } from '../lib/types';
import { Markdown } from './Markdown';
import { MessageBubble } from './MessageBubble';
import { ThinkingBubble } from './ThinkingBubble';
import { CourseCard } from './CourseCard';

interface Props {
  messages: Message[];
  streaming: string;
  thinking: boolean;
  thinkingStartedAt: number | null;
  activity: { text: string; at: number } | null;
  thoughtMs: Record<string, number>;
  course: CoursePlan | null;
  progress: { done: number; total: number } | null;
  notices: string[];
  templates: TemplateSummary[];
  onApprove: () => void;
  onEdit: (messageId: string, content: string) => void;
  onSwitchVersion: (messageId: string) => void;
  onQuote: (text: string) => void;
}

// The element a selection endpoint sits in — text nodes can't answer closest() themselves.
function bubbleOf(node: Node | null): Element | null {
  const el = node?.nodeType === Node.TEXT_NODE ? node.parentElement : (node as Element | null);
  return el?.closest('.bubble--assistant') ?? null;
}

export function MessageList({
  messages,
  streaming,
  thinking,
  thinkingStartedAt,
  activity,
  thoughtMs,
  course,
  progress,
  notices,
  templates,
  onApprove,
  onEdit,
  onSwitchVersion,
  onQuote,
}: Props) {
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streaming, thinking, course]);

  // The "Add to chat" pill: its text plus where to float it, in viewport coords.
  const [quote, setQuote] = useState<{ text: string; top: number; left: number } | null>(null);

  // Anything highlighted inside one assistant bubble is quotable; user bubbles and drags that
  // span two messages are not. Runs on mouse-up rather than selectionchange so the pill only
  // shows once she has finished dragging.
  const onSelect = useCallback(() => {
    const sel = window.getSelection();
    const text = sel?.toString().trim() ?? '';
    const bubble = sel && !sel.isCollapsed ? bubbleOf(sel.anchorNode) : null;
    if (!text || !bubble || bubble !== bubbleOf(sel!.focusNode)) return setQuote(null);
    // ponytail: first range only — Firefox ctrl-drag multi-range would quote just the first.
    const r = sel!.getRangeAt(0).getBoundingClientRect();
    setQuote({ text, top: r.top - 8, left: r.left + r.width / 2 });
  }, []);

  // Kill the pill once its anchor is meaningless: the transcript scrolled (the auto-scroll above
  // does this on every token) or the selection was cleared elsewhere.
  useEffect(() => {
    if (!quote) return;
    const drop = () => setQuote(null);
    const onChange = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.toString().trim()) drop();
    };
    document.addEventListener('selectionchange', onChange);
    window.addEventListener('scroll', drop, true); // capture: .messages scrolls, not window
    return () => {
      document.removeEventListener('selectionchange', onChange);
      window.removeEventListener('scroll', drop, true);
    };
  }, [quote]);

  return (
    <div className="messages" onMouseUp={onSelect} onTouchEnd={onSelect}>
      {messages.map((m) => (
        <Fragment key={m.id}>
          {thoughtMs[m.id] != null && (
            <div className="thought">⏱ Thought for {Math.round(thoughtMs[m.id] / 1000)}s</div>
          )}
          <MessageBubble message={m} disabled={thinking} onEdit={onEdit} onSwitchVersion={onSwitchVersion} />
        </Fragment>
      ))}
      {streaming ? (
        // Live reply: stream straight into an assistant bubble, markdown applied as it arrives.
        <div className="bubble bubble--assistant">
          <Markdown text={streaming} />
        </div>
      ) : (
        thinking && <ThinkingBubble startedAt={thinkingStartedAt} activity={activity} />
      )}
      <CourseCard course={course} progress={progress} notices={notices} templates={templates} onApprove={onApprove} />
      <div ref={endRef} />

      {/* Floats over the highlighted passage. mousedown-preventDefault keeps the selection
          alive long enough for the click to fire. */}
      {quote && (
        <button
          className="quote-add"
          style={{ top: quote.top, left: quote.left }}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            onQuote(quote.text);
            setQuote(null);
            window.getSelection()?.removeAllRanges();
          }}
        >
          Add to chat
        </button>
      )}
    </div>
  );
}
