// Server bootstrap: mount routes, enable CORS for the Vite dev origin, start listening.
import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import { sessionsRouter } from './routes/sessions.js';
import { coursesRouter } from './routes/courses.js';
import { materialsRouter } from './routes/materials.js';
import { streamRouter } from './routes/stream.js';
import { settingsRouter } from './routes/settings.js';
import { templatesRouter } from './routes/templates.js';
import { gammaConfigured } from './gamma/client.js';
import { inFlightCount } from './inflight.js';
import { log, logDir } from './log.js';

const app = express();
app.use(cors({ origin: config.webOrigin }));
app.use(express.json({ limit: '2mb' }));

// Log every API call as one JSON line: method, path, status, duration.
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () =>
    log('http', { method: req.method, path: req.originalUrl, status: res.statusCode, ms: Date.now() - start }),
  );
  next();
});

app.get('/api/health', (_req, res) =>
  res.json({ ok: true, gamma: gammaConfigured(), model: config.model ?? 'sdk-default', inFlight: inFlightCount() }),
);

app.use('/api/sessions', sessionsRouter);
app.use('/api/sessions', streamRouter); // GET /api/sessions/:id/stream
app.use('/api/courses', coursesRouter);
app.use('/api/materials', materialsRouter);
app.use('/api/templates', templatesRouter); // /api/templates/content, /api/templates/design
app.use('/api', settingsRouter); // GET /api/models, GET+PUT /api/settings/model

// The built SPA, same-origin — the desktop app (and any plain browser) loads the UI from
// here with no Vite dev server. Mounted after the API routers so /api/* always wins.
// Routing is hash-based, so no history-fallback catch-all is needed.
app.use(express.static(config.webDist));

// Loopback only: the agent runs with bypassPermissions, so this must never listen on a
// LAN-reachable interface (this machine is a laptop that joins public Wi-Fi).
app.listen(config.port, '127.0.0.1', () => {
  console.log(`head_academic v3 API on http://localhost:${config.port}`);
  console.log(`  vault:    ${config.vaultDir}`);
  console.log(`  guidance: ${config.guidancePath}`);
  console.log(`  gamma:    ${gammaConfigured() ? 'configured' : 'not set (markdown fallback)'}`);
  console.log(`  logs:     ${logDir}/<date>/<00|06|12|18>.jsonl`);
});
