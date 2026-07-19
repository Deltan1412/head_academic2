import { Fragment, useEffect, useRef } from 'react';
import type { Message } from '../lib/types';
import { Markdown } from './Markdown';
import { ThinkingBubble } from './ThinkingBubble';

interface Props {
  messages: Message[];
  streaming: string;
  thinking: boolean;
  thinkingStartedAt: number | null;
  thoughtMs: Record<string, number>;
}

export function MessageList({ messages, streaming, thinking, thinkingStartedAt, thoughtMs }: Props) {
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streaming, thinking]);

  return (
    <div className="messages">
      {messages.map((m) => (
        <Fragment key={m.id}>
          {thoughtMs[m.id] != null && (
            <div className="thought">⏱ Thought for {Math.round(thoughtMs[m.id] / 1000)}s</div>
          )}
          <div className={`bubble bubble--${m.role}`}>
            <Markdown text={m.content} />
          </div>
        </Fragment>
      ))}
      {streaming ? (
        // Live reply: stream straight into an assistant bubble, markdown applied as it arrives.
        <div className="bubble bubble--assistant">
          <Markdown text={streaming} />
        </div>
      ) : (
        thinking && <ThinkingBubble startedAt={thinkingStartedAt} />
      )}
      <div ref={endRef} />
    </div>
  );
}
