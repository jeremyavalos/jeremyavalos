const fs = require('node:fs/promises');
const path = require('node:path');
const { Router } = require('express');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const chapters = require('./publication-chapters.json');

const pageCount = 875;
const normalize = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function registerPublication(app, { origin, keyGenerator }) {
  const root = process.env.PUBLICATION_DIRECTORY;
  const reader = Router();
  const limiter = (max, windowMs) => rateLimit({ max, windowMs, keyGenerator, standardHeaders: true, legacyHeaders: false });
  let index;

  reader.use((req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  }, origin, cors({ origin: true, credentials: false }));
  reader.use(limiter(90, 10 * 60 * 1000));
  reader.use(rateLimit({ windowMs: 600000, max: 600, keyGenerator: () => 'publication', standardHeaders: false, legacyHeaders: false }));
  reader.use((req, res, next) => {
    if (!root || !path.isAbsolute(root)) return res.status(503).json({ error: 'publication unavailable' });
    next();
  });
  reader.use(async (req, res, next) => {
    try {
      await fs.access(path.join(root, 'ready'));
      next();
    } catch {
      res.status(503).json({ error: 'publication unavailable' });
    }
  });
  reader.get('/metadata', (req, res) => res.json({ pageCount, chapters }));
  reader.get('/page/:page', (req, res) => {
    const page = Number(req.params.page);
    if (!/^\d{1,3}$/.test(req.params.page) || page < 1 || page > pageCount) return res.sendStatus(404);
    res.set('Cross-Origin-Resource-Policy', 'cross-origin');
    res.sendFile(`page-${String(page).padStart(3, '0')}.jpg`, {
      root: path.join(root, 'pages'), acceptRanges: false, cacheControl: false, lastModified: false
    }, error => {
      if (error && !res.headersSent) res.sendStatus(error.status === 404 ? 404 : 503);
      else if (error) res.destroy();
    });
  });
  reader.post('/search', limiter(15, 10 * 60 * 1000), async (req, res) => {
    const raw = req.body?.query;
    const query = typeof raw === 'string' && raw.length <= 92 ? normalize(raw.trim()).replace(/\s+/g, ' ') : '';
    if (!/^[\p{L}\p{N}]{2,30}(?: [\p{L}\p{N}]{2,30}){0,2}$/u.test(query)) {
      return res.status(400).json({ error: 'invalid search' });
    }
    try {
      index ||= fs.readFile(path.join(root, 'search.json'), 'utf8').then(JSON.parse).catch(error => {
        index = undefined;
        throw error;
      });
      const text = await index;
      const pattern = new RegExp(`(?:^|[^\\p{L}\\p{N}])${query}(?=$|[^\\p{L}\\p{N}])`, 'u');
      const pages = [];
      for (let i = 0; i < text.length && pages.length < 40; i++) {
        if (pattern.test(text[i])) pages.push(i + 1);
      }
      res.json({ pages });
    } catch {
      res.status(503).json({ error: 'publication unavailable' });
    }
  });
  app.use('/publication/herencia', reader);
}

module.exports = { registerPublication };
