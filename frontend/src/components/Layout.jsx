import { useEffect, useRef } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { loggedOut, selectUser } from '../features/auth/authSlice.js';

const LINKS_BY_ROLE = {
  customer: [{ to: '/bookings', label: 'My bookings' }],
  organizer: [{ to: '/organizer', label: 'Create event' }],
};

/** Sends the user to the login page when the API rejects their token. */
function useLoginWhenExpired() {
  const expired = useSelector((state) => state.auth.expired);
  const navigate = useNavigate();
  const location = useLocation();
  const latestLocation = useRef(location);
  useEffect(() => {
    latestLocation.current = location;
  });
  useEffect(() => {
    if (expired) navigate('/login', { replace: true, state: { from: latestLocation.current } });
  }, [expired, navigate]);
}

export default function Layout() {
  const dispatch = useDispatch();
  const user = useSelector(selectUser);
  useLoginWhenExpired();

  return (
    <>
      <header className="site-header">
        <div className="container header-row">
          <Link to="/" className="brand">Event Tickets</Link>
          <nav aria-label="Main">
            <NavLink to="/" end>Events</NavLink>
            {(LINKS_BY_ROLE[user?.role] ?? []).map(({ to, label }) => (
              <NavLink key={to} to={to}>{label}</NavLink>
            ))}
            {user ? (
              <button type="button" className="link-button" onClick={() => dispatch(loggedOut())} title={user.email}>
                Log out
              </button>
            ) : (
              <>
                <NavLink to="/login">Log in</NavLink>
                <NavLink to="/register">Register</NavLink>
              </>
            )}
          </nav>
        </div>
      </header>
      <main className="container">
        <Outlet />
      </main>
    </>
  );
}
