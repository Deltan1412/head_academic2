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

// Shown only before the first token: typing dots + live timer. Once text starts
// streaming, MessageList renders the reply straight into an assistant bubble instead.
export function ThinkingBubble({ startedAt }: { startedAt: number | null }) {
  const secs = useElapsedSeconds(startedAt);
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
    </div>
  );
}
