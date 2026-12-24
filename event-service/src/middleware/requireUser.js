// Integration adapter for AUTH-03. Navod owns the canonical JWT middleware.
// Replace with the shared middleware once merged; do not bypass verification.
const jwt = require('jsonwebtoken');
const { ApiError } = require('../services/errors');
const { isId } = require('../services/ids');

function requireUser(req, res, next) {
  const secret = process.env.JWT_SECRET;
  if (!secret) return next(new ApiError(503, 'SERVICE_UNAVAILABLE', 'Authentication unavailable'));
  const match = /^Bearer ([^\s]+)$/i.exec(req.get('Authorization') || '');
  try {
    if (!match) throw new Error('Missing token');
    const claims = jwt.verify(match[1], secret, { algorithms: ['HS256'] });
    if (typeof claims !== 'object' || !isId(claims.id) ||
        !['student', 'admin'].includes(claims.role) || !Number.isFinite(claims.exp)) {
      throw new Error('Invalid claims');
    }
    req.user = { id: String(claims.id), role: claims.role };
    return next();
  } catch {
    return next(new ApiError(401, 'UNAUTHORIZED', 'Invalid or expired token'));
  }
}

module.exports = requireUser;
