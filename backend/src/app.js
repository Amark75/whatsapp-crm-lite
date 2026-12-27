const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const config = require('./config');
const { errorHandler, notFoundHandler } = require('./middleware/errorHandler');

/** App factory: the WhatsApp `sender` is injected so tests never call the real API. */
function createApp({ sender }) {
  const app = express();
  app.locals.sender = sender;
  app.use(helmet());
  app.use(cors({ origin: config.corsOrigin }));
  // Keep the raw bytes: the webhook signature must be computed over the exact body Meta sent.
  app.use(express.json({ limit: '1mb', verify: (req, _res, buf) => { req.rawBody = buf; } }));

  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
  app.use('/api/auth', require('./routes/auth'));
  app.use('/api/contacts', require('./routes/contacts'));
  app.use('/api/followups', require('./routes/followups'));
  app.use('/api/stats', require('./routes/stats'));
  app.use('/webhook/whatsapp', require('./routes/webhook'));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
