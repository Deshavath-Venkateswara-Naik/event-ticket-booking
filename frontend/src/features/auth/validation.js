export const MIN_PASSWORD_LENGTH = 8;

/** Returns { field: message } for each problem. The server checks again. */
export function validateCredentials({ email, password }) {
  const errors = {};
  if (!email) errors.email = 'Enter your email address';
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = 'Enter a valid email address';
  if (!password) errors.password = 'Enter your password';
  else if (password.length < MIN_PASSWORD_LENGTH) {
    errors.password = `Password must be at least ${MIN_PASSWORD_LENGTH} characters`;
  }
  return errors;
}
