import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { HttpError } from '../errors.js';

const ALGORITHM = 'HS256';

export function signToken(user) {
  return jwt.sign({ role: user.role }, config.jwtSecret, {
    algorithm: ALGORITHM,
    subject: user.id,
    expiresIn: config.jwtExpiresIn,
  });
}

/**
 * Returns { id, role }, or throws a 401. This is the only JWT check in the app:
 * both the HTTP middleware and Socket.IO use it.
 */
export function verifyToken(token) {
  try {
    const { sub, role } = jwt.verify(token, config.jwtSecret, { algorithms: [ALGORITHM] });
    return { id: sub, role };
  } catch {
    throw new HttpError(401, 'Please log in: your token is missing, invalid or expired');
  }
}
