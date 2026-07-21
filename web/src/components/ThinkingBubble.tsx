import { useEffect, useState } from 'react';

// Ticks once a second while a turn is in flight, so the timer counts up live.
function useElapsedSeconds(startedAt: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (startedAt == null) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [startedAt]);
  return startedAt == null ? 0 : Math.max(0, Math.round((now - startedAt) / 1000));
}

// Filler shown when the backend has gone quiet — one new line every 15s so a long
// turn still looks alive. Cycles, so a very long wait keeps moving.
const TEASES = [
  'Reading the house style…',
  'Sketching the lesson arc…',
  'Picking vocabulary that earns its place…',
  'Balancing noun / verb / adjective days…',
  'Checking the objectives line up…',
  'Still going — big courses take a minute…',
];

// Shown only before the first token: typing dots, live timer, and the newest backend
// log line. Once text starts streaming, MessageList renders the reply into an
// assistant bubble instead.
export function ThinkingBubble({
  startedAt,
  activity,
}: {
  startedAt: number | null;
  activity: { text: string; at: number } | null;
}) {
  const secs = useElapsedSeconds(startedAt);
  // Fresh backend news wins for 15s; after that fall back to a tease that changes
  // every 15s, so there is always something new on screen.
  const fresh = activity && Date.now() - activity.at < 15_000;
  const note = fresh ? activity.text : TEASES[Math.floor(secs / 15) % TEASES.length];
  return (
    <div className="bubble bubble--assistant bubble--thinking">
      <div className="thinking__head">
        <span className="bubble--typing">
          <span />
          <span />
          <span />
        </span>
        <span className="thinking__timer">Thinking… {secs}s</span>
      </div>
      <div className="thinking__note">{note}</div>
    </div>
  );
}
