import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Navigate, useLocation } from 'react-router';
import Field from '../../components/Field.jsx';
import Notice from '../../components/Notice.jsx';
import { errorCleared, selectUser } from './authSlice.js';
import { validateCredentials } from './validation.js';

/**
 * The email and password form shared by login and register. `children` adds more
 * fields, and `submit` is the thunk that receives all the values.
 */
export default function AuthForm({ title, submitLabel, submit, passwordAutoComplete, passwordHint, children, footer }) {
  const dispatch = useDispatch();
  const location = useLocation();
  const user = useSelector(selectUser);
  const { submitting, error: serverError, expired } = useSelector((state) => state.auth);
  const [errors, setErrors] = useState({});

  // Do not show the error of the other form.
  useEffect(() => {
    dispatch(errorCleared());
  }, [dispatch]);

  if (user) return <Navigate to={location.state?.from ?? '/'} replace />;

  function handleSubmit(event) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    values.email = values.email.trim();
    const problems = validateCredentials(values);
    setErrors(problems);
    dispatch(errorCleared());
    if (Object.keys(problems).length === 0) dispatch(submit(values));
  }

  return (
    <section className="card auth-card">
      <h1>{title}</h1>
      {expired && !serverError && <Notice>Your session has ended. Please log in again.</Notice>}
      {serverError && <Notice tone="error">{serverError}</Notice>}
      <form onSubmit={handleSubmit} noValidate>
        <Field label="Email" name="email" type="email" autoComplete="email" error={errors.email} />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete={passwordAutoComplete}
          hint={passwordHint}
          error={errors.password}
        />
        {children}
        <button type="submit" className="button" disabled={submitting}>
          {submitting ? 'Please wait…' : submitLabel}
        </button>
      </form>
      <p className="auth-footer">{footer}</p>
    </section>
  );
}
