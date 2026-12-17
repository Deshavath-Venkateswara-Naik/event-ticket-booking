import { useId } from 'react';

/** A labelled input, or the element given in `as`, with its validation message. */
export default function Field({ as: Input = 'input', label, error, hint, ...inputProps }) {
  const id = useId();
  const messageId = `${id}-message`;
  const message = error ?? hint;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <Input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={message ? messageId : undefined}
        {...inputProps}
      />
      {message && <p id={messageId} className={error ? 'field-error' : 'field-hint'}>{message}</p>}
    </div>
  );
}
