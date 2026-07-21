import { Fragment, useEffect, useRef } from 'react';
import type { CoursePlan, Message, TemplateSummary } from '../lib/types';
import { Markdown } from './Markdown';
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
}: Props) {
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streaming, thinking, course]);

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
        thinking && <ThinkingBubble startedAt={thinkingStartedAt} activity={activity} />
      )}
      <CourseCard course={course} progress={progress} notices={notices} templates={templates} onApprove={onApprove} />
      <div ref={endRef} />
    </div>
  );
}
