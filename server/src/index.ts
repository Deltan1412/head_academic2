// Server bootstrap: mount routes, enable CORS for the Vite dev origin, start listening.
import express from 'express';
import cors from 'cors';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { config } from './config.js';
import { sessionsRouter } from './routes/sessions.js';
import { coursesRouter } from './routes/courses.js';
import { materialsRouter } from './routes/materials.js';
import { streamRouter } from './routes/stream.js';
import { settingsRouter } from './routes/settings.js';
import { templatesRouter } from './routes/templates.js';
import { uploadsRouter } from './routes/uploads.js';
import { gammaConfigured } from './gamma/client.js';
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
  res.json({ ok: true, gamma: gammaConfigured(), model: config.model ?? 'sdk-default' }),
);

app.use('/api/sessions', sessionsRouter);
app.use('/api/sessions', streamRouter); // GET /api/sessions/:id/stream
app.use('/api/courses', coursesRouter);
app.use('/api/materials', materialsRouter);
app.use('/api/templates', templatesRouter); // /api/templates/content, /api/templates/design
app.use('/api/uploads', uploadsRouter); // POST raw file bytes, ?name=deck.pptx
app.use('/api', settingsRouter); // GET /api/models, GET+PUT /api/settings/model

// Packaged mode: if web/ has been built, serve it from this same port so there is one URL
// to open (no Vite, no CORS). In dev the folder is absent and this is a no-op.
if (existsSync(config.webDist)) {
  app.use(express.static(config.webDist));
  app.get('*', (_req, res) => res.sendFile(path.join(config.webDist, 'index.html')));
}

app.listen(config.port, () => {
  console.log(`head_academic v3 API on http://localhost:${config.port}`);
  console.log(`  vault:    ${config.vaultDir}`);
  console.log(`  guidance: ${config.guidancePath}`);
  console.log(`  gamma:    ${gammaConfigured() ? 'configured' : 'not set (markdown fallback)'}`);
  console.log(`  logs:     ${logDir}/<date>/<00|06|12|18>.jsonl`);
});
