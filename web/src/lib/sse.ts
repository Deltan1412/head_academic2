// Typed SSE subscription. Wraps EventSource and hands back parsed StreamEvents.
import type { StreamEvent } from './types';

const EVENT_NAMES: StreamEvent['type'][] = [
  'token',
  'message',
  'stage',
  'proposal',
  'gate',
  'progress',
  'deck',
  'done',
  'error',
];

export function subscribeToSession(sessionId: string, onEvent: (event: StreamEvent) => void): () => void {
  const source = new EventSource(`/api/sessions/${sessionId}/stream`);

  const handlers = EVENT_NAMES.map((name) => {
    const handler = (e: MessageEvent) => {
      try {
        onEvent(JSON.parse(e.data) as StreamEvent);
      } catch {
        /* ignore malformed frame */
      }
    };
    source.addEventListener(name, handler as EventListener);
    return { name, handler };
  });

  return () => {
    handlers.forEach(({ name, handler }) => source.removeEventListener(name, handler as EventListener));
    source.close();
  };
}
