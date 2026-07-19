// SSE endpoint: one long-lived connection per open session. Forwards bus events as
// named SSE events. A live feed — the client re-syncs via REST on reconnect.
import { Router } from 'express';
import { bus } from '../stream/bus.js';

export const streamRouter = Router();

streamRouter.get('/:id/stream', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
  });
  res.write(': connected\n\n');

  const unsubscribe = bus.subscribe(req.params.id, (event) => {
    res.write(`event: ${event.type}\n`);
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  });

  const keepalive = setInterval(() => res.write(': keepalive\n\n'), 20_000);

  req.on('close', () => {
    clearInterval(keepalive);
    unsubscribe();
    res.end();
  });
});
