/** Wrap async route handlers so rejected promises reach the error middleware. */
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/** ISO string -> 'YYYY-MM-DD HH:MM:SS' (UTC) for MySQL DATETIME. */
const toSqlDateTime = (iso) => new Date(iso).toISOString().slice(0, 19).replace('T', ' ');

module.exports = { asyncHandler, toSqlDateTime };
