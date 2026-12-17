import { useId } from 'react';

/** A labelled input with its validation message. */
export default function Field({ label, error, hint, ...inputProps }) {
  const id = useId();
  const messageId = `${id}-message`;
  const message = error ?? hint;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={message ? messageId : undefined}
        {...inputProps}
      />
      {message && <p id={messageId} className={error ? 'field-error' : 'field-hint'}>{message}</p>}
    </div>
  );
}
