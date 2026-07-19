// The chat engine for one session: loads history, opens the SSE stream, folds every
// event into state, and exposes send/approve. All logic lives here — components just render.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CoursePlan, Message, StreamEvent } from '../lib/types';
import { subscribeToSession } from '../lib/sse';
import * as sessionsApi from '../api/sessions';
import * as coursesApi from '../api/courses';

export interface ChatState {
  messages: Message[];
  streaming: string; // in-flight assistant text
  thinking: boolean;
  thinkingStartedAt: number | null; // ms epoch when the current turn started thinking
  thoughtMs: Record<string, number>; // assistant messageId -> how long it thought (live session only)
  course: CoursePlan | null;
  progress: { done: number; total: number } | null;
  notices: string[]; // non-fatal inline notes (e.g. one lesson failed)
}

const EMPTY: ChatState = {
  messages: [],
  streaming: '',
  thinking: false,
  thinkingStartedAt: null,
  thoughtMs: {},
  course: null,
  progress: null,
  notices: [],
};

export function useChat(sessionId: string | null) {
  const [state, setState] = useState<ChatState>(EMPTY);
  const patch = useCallback((p: Partial<ChatState>) => setState((s) => ({ ...s, ...p })), []);

  // Keep a ref so the SSE closure always sees the latest course without re-subscribing.
  const courseRef = useRef<CoursePlan | null>(null);
  courseRef.current = state.course;

  useEffect(() => {
    if (!sessionId) {
      setState(EMPTY);
      return;
    }
    let cancelled = false;
    setState(EMPTY);

    // Hydrate from REST, then listen live.
    (async () => {
      const session = await sessionsApi.getSession(sessionId);
      if (cancelled) return;
      const course = session.courseSlug ? await coursesApi.getCourse(session.courseSlug).catch(() => null) : null;
      if (cancelled) return;
      setState({ ...EMPTY, messages: session.messages, course });
    })();

    const unsubscribe = subscribeToSession(sessionId, (event) => {
      if (cancelled) return;
      setState((s) => reduce(s, event));
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [sessionId]);

  const send = useCallback(
    async (content: string) => {
      if (!sessionId) return;
      await sessionsApi.sendMessage(sessionId, content);
    },
    [sessionId],
  );

  const approve = useCallback(async () => {
    const course = courseRef.current;
    if (!sessionId || !course) return;
    await coursesApi.approveCourse(course.slug, sessionId);
    patch({ course: { ...course, status: 'generating' }, progress: { done: 0, total: course.lessons.length } });
  }, [sessionId, patch]);

  return { ...state, send, approve };
}

// Pure reducer: (state, event) -> state. No side effects, easy to reason about.
function reduce(s: ChatState, e: StreamEvent): ChatState {
  switch (e.type) {
    case 'token':
      return { ...s, streaming: s.streaming + e.text };
    case 'stage':
      return e.status === 'thinking'
        ? { ...s, thinking: true, thinkingStartedAt: Date.now() }
        : { ...s, thinking: false };
    case 'message': {
      if (s.messages.some((m) => m.id === e.message.id)) return s;
      // An assistant message closes out the streaming buffer and freezes its think time.
      const isAssistant = e.message.role === 'assistant';
      const streaming = isAssistant ? '' : s.streaming;
      const thoughtMs =
        isAssistant && s.thinkingStartedAt != null
          ? { ...s.thoughtMs, [e.message.id]: Date.now() - s.thinkingStartedAt }
          : s.thoughtMs;
      const thinkingStartedAt = isAssistant ? null : s.thinkingStartedAt;
      return { ...s, messages: [...s.messages, e.message], streaming, thoughtMs, thinkingStartedAt };
    }
    case 'proposal':
      return { ...s, course: e.course };
    case 'gate':
      return s; // the proposal already carries the course; the gate just flags readiness
    case 'progress': {
      if (!s.course) return { ...s, progress: { done: e.done, total: e.total } };
      const lessons = s.course.lessons.map((l) => (l.index === e.lesson.index ? e.lesson : l));
      return { ...s, course: { ...s.course, lessons }, progress: { done: e.done, total: e.total } };
    }
    case 'deck': {
      if (!s.course) return s;
      const lessons = s.course.lessons.map((l) =>
        l.index === e.index ? { ...l, gammaUrl: e.gammaUrl } : l,
      );
      return { ...s, course: { ...s.course, lessons } };
    }
    case 'done':
      return {
        ...s,
        progress: null,
        course: s.course ? { ...s.course, status: 'done' } : s.course,
      };
    case 'error':
      return { ...s, notices: [...s.notices, e.message], thinking: e.fatal ? false : s.thinking };
    default:
      return s;
  }
}
