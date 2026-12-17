import { verifyToken } from '../auth/token.js';
import { HttpError } from '../errors.js';

/** Requires a valid JWT and sets req.user to { id, role }. */
export function authenticate(req, res, next) {
  const [, token] = /^Bearer (\S+)$/i.exec(req.get('Authorization') ?? '') ?? [];
  req.user = verifyToken(token);
  next();
}

/** Requires a role. Use it after authenticate. */
export function requireRole(role) {
  return (req, res, next) => {
    if (req.user.role !== role) {
      throw new HttpError(403, `Only ${role}s can do this`);
    }
    next();
  };
}
