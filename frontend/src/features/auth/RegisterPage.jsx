import { Link, useLocation } from 'react-router';
import AuthForm from './AuthForm.jsx';
import { register } from './authSlice.js';
import { MIN_PASSWORD_LENGTH } from './validation.js';

export default function RegisterPage() {
  const { state } = useLocation();
  return (
    <AuthForm
      title="Create an account"
      submitLabel="Create account"
      submit={register}
      passwordAutoComplete="new-password"
      passwordHint={`At least ${MIN_PASSWORD_LENGTH} characters`}
      footer={<>Already have an account? <Link to="/login" state={state}>Log in</Link></>}
    >
      <fieldset className="role-choice">
        <legend>I want to</legend>
        <label><input type="radio" name="role" value="customer" defaultChecked /> Book tickets</label>
        <label><input type="radio" name="role" value="organizer" /> Organize events</label>
      </fieldset>
    </AuthForm>
  );
}
