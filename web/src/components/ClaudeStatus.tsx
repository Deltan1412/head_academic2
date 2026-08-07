// Small login indicator in the sidebar footer. A real check on every page load (and on
// reconnect); after that the server's per-day cache answers until the date rolls over,
// which matters because the window can stay open for days.
import { useEffect, useState } from 'react';
import { api } from '../api/client';

// `down` is separate from `out` on purpose: a request that never reached the server says
// nothing about the login, and telling her to run `claude login` when the backend is just
// not running sends her chasing the wrong problem.
const LABEL = {
  checking: 'Checking Claude…',
  ok: 'Claude signed in',
  out: 'Claude not signed in',
  down: 'Server not running',
} as const;

export function ClaudeStatus({ online }: { online: boolean }) {
  const [state, setState] = useState<keyof typeof LABEL>('checking');

  useEffect(() => {
    if (!online) return;
    let day = '';
    let cancelled = false;
    const check = (force = false) => {
      const today = new Date().toDateString();
      if (today === day && !force) return;
      day = today;
      api<{ ok: boolean }>(`/api/settings/claude${force ? '?force=1' : ''}`)
        .then((r) => !cancelled && setState(r.ok ? 'ok' : 'out'))
        .catch(() => {
          if (cancelled) return;
          setState('down');
          day = ''; // retry on the next tick instead of waiting for tomorrow
        });
    };
    check(true); // page load (or reconnect): always a real check, never the server's day cache
    const t = setInterval(() => check(), 60_000); // no-op until the day changes, or after a failure
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [online]);

  return (
    <div className={`claude-status claude-status--${state}`} title={LABEL[state]}>
      <span className="dot" />
      {LABEL[state]}
      {state === 'out' && <span className="muted"> — run `claude login`</span>}
      {state === 'down' && <span className="muted"> — start the backend</span>}
    </div>
  );
}
