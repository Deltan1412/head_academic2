// POST /api/uploads?name=deck.pptx with the raw file bytes as the body.
// Raw, not multipart: one file per call and the name in the query is all this needs, so it
// costs a body parser instead of a multipart dependency.
import { Router, raw, type ErrorRequestHandler } from 'express';
import { saveUpload, UnsupportedUpload } from '../services/uploads.js';

export const uploadsRouter = Router();

const LIMIT = '40mb';

uploadsRouter.post('/', raw({ type: '*/*', limit: LIMIT }), async (req, res) => {
  const name = typeof req.query.name === 'string' ? req.query.name : '';
  if (!name) return res.status(400).json({ message: 'name query parameter is required' });
  if (!Buffer.isBuffer(req.body) || !req.body.length) {
    return res.status(400).json({ message: 'empty upload' });
  }
  try {
    res.status(201).json(await saveUpload(name, req.body));
  } catch (err: any) {
    if (err instanceof UnsupportedUpload) return res.status(415).json({ message: err.message });
    res.status(500).json({ message: err?.message ?? String(err) });
  }
});

// An oversized body throws inside the raw parser, before the handler runs — without this it
// reaches Express's default handler and she gets an HTML stack trace in the chip row.
const onError: ErrorRequestHandler = (err, _req, res, next) => {
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ message: `that file is over ${LIMIT} — too big to attach` });
  }
  next(err);
};
uploadsRouter.use(onError);
