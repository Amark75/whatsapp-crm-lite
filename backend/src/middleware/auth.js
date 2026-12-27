const jwt = require('jsonwebtoken');
const config = require('../config');
const { unauthorized, forbidden } = require('../errors');

/** Verifies the Bearer token and attaches { id, role } to req.user. */
function authenticate(req, _res, next) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) return next(unauthorized());
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    req.user = { id: Number(payload.sub), role: payload.role }; // JWT "sub" is a string; DB ids are numbers
    return next();
  } catch {
    return next(unauthorized('Invalid or expired token'));
  }
}

/** Role-based access control: allow only the listed roles. */
const authorize = (...roles) => (req, _res, next) => {
  if (!req.user || !roles.includes(req.user.role)) return next(forbidden());
  return next();
};

module.exports = { authenticate, authorize };
