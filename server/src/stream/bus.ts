// Per-session pub/sub for SSE. Services publish events; the /stream route subscribes
// and forwards them to the browser. A live feed, not a replay log — on reconnect the
// client re-fetches session + course state (see routes/stream.ts).
import { EventEmitter } from 'node:events';
import type { CoursePlan, CourseStatus, LessonPlan, Message } from '../types.js';

export type StreamEvent =
  | { type: 'token'; text: string }
  | { type: 'message'; message: Message }
  | { type: 'stage'; status: 'thinking' | 'idle' }
  | { type: 'activity'; text: string } // the agent play-by-play, same lines as the debug log
  | { type: 'proposal'; course: CoursePlan } // a plan is ready to approve
  | { type: 'gate'; courseSlug: string }
  | { type: 'progress'; courseSlug: string; done: number; total: number; lesson: LessonPlan }
  | { type: 'deck'; courseSlug: string; index: number; gammaUrl: string | null }
  | { type: 'done'; courseSlug: string; status: CourseStatus } // status is back to awaiting_approval if lessons remain

  | { type: 'error'; message: string; fatal: boolean };

class StreamBus {
  private emitters = new Map<string, EventEmitter>();

  private for(sessionId: string): EventEmitter {
    let e = this.emitters.get(sessionId);
    if (!e) {
      e = new EventEmitter();
      e.setMaxListeners(0);
      this.emitters.set(sessionId, e);
    }
    return e;
  }

  publish(sessionId: string, event: StreamEvent): void {
    this.for(sessionId).emit('event', event);
  }

  subscribe(sessionId: string, listener: (event: StreamEvent) => void): () => void {
    const e = this.for(sessionId);
    e.on('event', listener);
    return () => e.off('event', listener);
  }
}

export const bus = new StreamBus();
