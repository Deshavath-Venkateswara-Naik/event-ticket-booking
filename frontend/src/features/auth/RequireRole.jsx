import { useSelector } from 'react-redux';
import { Navigate, Outlet, useLocation } from 'react-router';
import { selectUser } from './authSlice.js';

/** Wraps routes that only one role may open. The API enforces the same rule. */
export default function RequireRole({ role }) {
  const user = useSelector(selectUser);
  const location = useLocation();
  if (!user) return <Navigate to="/login" state={{ from: location }} replace />;
  if (user.role !== role) return <Navigate to="/" replace />;
  return <Outlet />;
}
