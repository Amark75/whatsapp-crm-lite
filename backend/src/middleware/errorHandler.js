const { ZodError } = require('zod');
const { AppError } = require('../errors');

// Centralized error handling: every route just throws or calls next(err).
// eslint-disable-next-line no-unused-vars
function errorHandler(err, _req, res, _next) {
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: 'Validation failed',
      details: err.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
    });
  }
  if (err instanceof AppError) {
    return res.status(err.status).json({ error: err.message, details: err.details });
  }
  console.error(err);
  return res.status(500).json({ error: 'Internal server error' });
}

const notFoundHandler = (_req, res) => res.status(404).json({ error: 'Route not found' });

module.exports = { errorHandler, notFoundHandler };
