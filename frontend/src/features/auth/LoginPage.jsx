import { Link, useLocation } from 'react-router';
import AuthForm from './AuthForm.jsx';
import { login } from './authSlice.js';

export default function LoginPage() {
  const { state } = useLocation();
  return (
    <AuthForm
      title="Log in"
      submitLabel="Log in"
      submit={login}
      passwordAutoComplete="current-password"
      footer={<>New here? <Link to="/register" state={state}>Create an account</Link></>}
    />
  );
}
