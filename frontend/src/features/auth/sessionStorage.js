const KEY = 'session';

/** The session is { token, user: { id, email, role } }. */
export function loadSession() {
  try {
    const session = JSON.parse(localStorage.getItem(KEY));
    return session?.token && session.user?.role ? session : null;
  } catch {
    return null;
  }
}

export function saveSession(session) {
  if (session) localStorage.setItem(KEY, JSON.stringify(session));
  else localStorage.removeItem(KEY);
}
