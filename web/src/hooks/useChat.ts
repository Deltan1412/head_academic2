// The chat engine for one session: loads history, opens the SSE stream, folds every
// event into state, and exposes send/approve. All logic lives here — components just render.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CoursePlan, LessonPlan, Message, Session, StreamEvent } from '../lib/types';
import { allLessons } from '../lib/types';
import { subscribeToSession } from '../lib/sse';
import * as sessionsApi from '../api/sessions';
import * as coursesApi from '../api/courses';

export interface ChatState {
  messages: Message[];
  streaming: string; // in-flight assistant text
  thinking: boolean;
  thinkingStartedAt: number | null; // ms epoch when the current turn started thinking
  activity: { text: string; at: number } | null; // latest backend play-by-play line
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
  activity: null,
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

  // Which chat is on screen right now. Every adopt below re-checks it, so a slow response
  // for a chat she has already navigated away from can never overwrite the new one.
  const liveId = useRef(sessionId);
  liveId.current = sessionId;

  // Adopt a thread the server just handed us — the initial load, or after a cancel, an edit
  // or a version switch. Each of those replaces the whole conversation, so the in-flight
  // buffers (streaming text, thinking clock, activity line) must be dropped with it.
  const adopt = useCallback(async (id: string, session: Session) => {
    const course = session.courseSlug ? await coursesApi.getCourse(session.courseSlug).catch(() => null) : null;
    if (liveId.current !== id) return;
    setState((s) => ({ ...EMPTY, thoughtMs: s.thoughtMs, messages: session.messages, course }));
  }, []);

  useEffect(() => {
    if (!sessionId) {
      setState(EMPTY);
      return;
    }
    let cancelled = false;
    setState(EMPTY);

    // Hydrate from REST, then listen live.
    void sessionsApi.getSession(sessionId).then((session) => adopt(sessionId, session));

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

  // Stop the turn and roll the transcript back to just before it, returning the prompt
  // text so the composer can put it back in the box for editing.
  const cancel = useCallback(async (): Promise<string | null> => {
    if (!sessionId) return null;
    const { message, session } = await sessionsApi.cancelTurn(sessionId);
    await adopt(sessionId, session);
    return message?.content ?? null;
  }, [sessionId, adopt]);

  // Re-word a past message: the conversation reverts to it and the turn runs again. The old
  // wording and its replies stay reachable through the version pager on the bubble.
  const edit = useCallback(
    async (messageId: string, content: string) => {
      if (!sessionId) return;
      await adopt(sessionId, await sessionsApi.editMessage(sessionId, messageId, content));
    },
    [sessionId, adopt],
  );

  // Flip the conversation to another wording of a message — the "‹ 1/2 ›" arrows.
  const switchVersion = useCallback(
    async (messageId: string) => {
      if (!sessionId) return;
      await adopt(sessionId, await sessionsApi.switchBranch(sessionId, messageId));
    },
    [sessionId, adopt],
  );

  // `lessons` = the indexes she ticked; omit to generate the whole course.
  const approve = useCallback(
    async (lessons?: number[]) => {
      const course = courseRef.current;
      if (!sessionId || !course) return;
      await coursesApi.approveCourse(course.slug, sessionId, lessons);
      const total = lessons?.length ?? allLessons(course).length;
      patch({ course: { ...course, status: 'generating' }, progress: { done: 0, total } });
    },
    [sessionId, patch],
  );

  return { ...state, send, cancel, edit, switchVersion, approve };
}

// Replace one lesson (matched by its course-unique index) wherever it sits: directly
// under the course, or inside a level.
function replaceLesson(course: CoursePlan, index: number, next: (l: LessonPlan) => LessonPlan): CoursePlan {
  const patch = (list: LessonPlan[]) => list.map((l) => (l.index === index ? next(l) : l));
  return {
    ...course,
    lessons: patch(course.lessons),
    levels: course.levels.map((lv) => ({ ...lv, lessons: patch(lv.lessons) })),
  };
}

// Pure reducer: (state, event) -> state. No side effects, easy to reason about.
function reduce(s: ChatState, e: StreamEvent): ChatState {
  switch (e.type) {
    case 'token':
      return { ...s, streaming: s.streaming + e.text };
    case 'stage':
      return e.status === 'thinking'
        ? { ...s, thinking: true, thinkingStartedAt: Date.now(), activity: null }
        : { ...s, thinking: false, activity: null };
    case 'activity':
      return { ...s, activity: { text: e.text, at: Date.now() } };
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
      const course = replaceLesson(s.course, e.lesson.index, () => e.lesson);
      return { ...s, course, progress: { done: e.done, total: e.total } };
    }
    case 'deck': {
      if (!s.course) return s;
      const course = replaceLesson(s.course, e.index, (l) => ({ ...l, gammaUrl: e.gammaUrl }));
      return { ...s, course };
    }
    case 'done':
      return {
        ...s,
        progress: null,
        course: s.course ? { ...s.course, status: e.status } : s.course,
      };
    case 'error':
      return { ...s, notices: [...s.notices, e.message], thinking: e.fatal ? false : s.thinking };
    default:
      return s;
  }
}
