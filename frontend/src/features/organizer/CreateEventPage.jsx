import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import Field from '../../components/Field.jsx';
import Notice from '../../components/Notice.jsx';
import { formatDateTime } from '../../lib/format.js';
import { emptyForm, toRequest, validateEvent } from './eventForm.js';
import LayoutBuilder from './LayoutBuilder.jsx';
import { useCreateEventMutation } from './organizerApi.js';

function Created({ event, onCreateAnother }) {
  return (
    <section className="card checkout">
      <h1>Event created</h1>
      <h2>{event.name}</h2>
      <p>{event.venue}, {event.city}</p>
      <p>{formatDateTime(event.startsAt)}</p>
      <p>{event.seats.length} {event.seats.length === 1 ? 'seat is' : 'seats are'} open for booking.</p>
      <div className="checkout-actions">
        <Link className="button" to={`/events/${event.id}`}>View event</Link>
        <button type="button" className="button button-secondary" onClick={onCreateAnother}>Create another</button>
      </div>
    </section>
  );
}

export default function CreateEventPage() {
  const [form, setForm] = useState(emptyForm);
  const [errors, setErrors] = useState({});
  const [createEvent, { data: created, error: serverError, isLoading, reset }] = useCreateEventMutation();
  const formRef = useRef(null);

  // A long form: take the organizer to the first problem.
  useEffect(() => {
    formRef.current?.querySelector('[aria-invalid]')?.focus();
  }, [errors]);

  if (created) {
    return (
      <Created
        event={created}
        onCreateAnother={() => {
          setForm(emptyForm());
          reset();
        }}
      />
    );
  }

  function handleSubmit(event) {
    event.preventDefault();
    const problems = validateEvent(form);
    setErrors(problems);
    reset();
    if (Object.keys(problems).length === 0) createEvent(toRequest(form));
  }
  const bind = (name) => ({
    name,
    value: form[name],
    error: errors[name],
    onChange: (event) => setForm({ ...form, [name]: event.target.value }),
  });

  return (
    <>
      <h1>Create an event</h1>
      <form ref={formRef} className="card event-form" onSubmit={handleSubmit} noValidate>
        <Field label="Name" maxLength={200} {...bind('name')} />
        <div className="field-pair">
          <Field label="Venue" maxLength={200} {...bind('venue')} />
          <Field label="City" maxLength={100} {...bind('city')} />
        </div>
        <Field label="Start date and time" type="datetime-local" hint="In your own time zone" {...bind('startsAt')} />
        <Field label="Description (optional)" as="textarea" rows={4} maxLength={5000} {...bind('description')} />
        <LayoutBuilder rows={form.rows} errors={errors.rows} onChange={(rows) => setForm({ ...form, rows })} />
        {Object.keys(errors).length > 0 && <Notice tone="error">Please correct the marked fields.</Notice>}
        {serverError && <Notice tone="error" title="The event was not created">{serverError.message}</Notice>}
        <button type="submit" className="button" disabled={isLoading}>
          {isLoading ? 'Creating…' : 'Create event'}
        </button>
      </form>
    </>
  );
}
