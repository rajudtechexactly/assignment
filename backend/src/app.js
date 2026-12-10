const express = require('express');
const cors = require('cors');
const config = require('./config');
const logger = require('./utils/logger');
const { ValidationError } = require('./services/posts');

const authRoutes = require('./routes/auth');
const accountRoutes = require('./routes/accounts');
const postRoutes = require('./routes/posts');

const app = express();

app.use(cors({ origin: config.clientUrl }));
app.use(express.json({ limit: '100kb' }));

app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    logger.info(`${req.method} ${req.originalUrl}`, { status: res.statusCode, ms: Date.now() - start });
  });
  next();
});

app.get('/api/health', (req, res) => res.json({ ok: true }));

app.use('/api/auth', authRoutes);
app.use('/api/accounts', accountRoutes);
app.use('/api/posts', postRoutes);

app.use((req, res) => res.status(404).json({ error: 'Not found' }));

// express 5 forwards rejected promises from async handlers here
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err instanceof ValidationError) {
    return res.status(err.status).json({ error: err.message });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON body' });
  }
  // invalid integer id etc. from postgres
  if (err.code === '22P02') {
    return res.status(400).json({ error: 'Invalid id' });
  }

  logger.error('Unhandled error', { error: err.message, stack: err.stack, path: req.originalUrl });
  res.status(500).json({ error: 'Something went wrong' });
});

module.exports = app;
