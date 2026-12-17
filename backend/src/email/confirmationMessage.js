import { config } from '../config.js';

// Amounts are stored in the smallest unit of this currency.
const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const formatMoney = (amount) => money.format(amount / 100);

const dateTime = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'full', timeStyle: 'short', timeZone: 'UTC',
});

const escapeHtml = (text) =>
  text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

/** Builds the email for { email, reference, total, event, seats: [{ row, number, price }] }. */
export function confirmationMessage({ email, reference, total, event, seats }) {
  const details = [
    ['Booking reference', reference],
    ['Event', event.name],
    ['Venue', `${event.venue}, ${event.city}`],
    ['Starts', `${dateTime.format(event.startsAt)} UTC`],
    ['Seats', seats.map((seat) => `${seat.row}${seat.number} (${formatMoney(seat.price)})`).join(', ')],
    ['Total paid', formatMoney(total)],
  ];
  const rows = details.map(([label, value]) =>
    `<tr><th align="left">${label}</th><td>${escapeHtml(value)}</td></tr>`);

  return {
    from: config.smtp.from,
    to: email,
    subject: `Booking confirmed: ${event.name} (${reference})`,
    text: [
      'Your booking is confirmed.',
      '',
      ...details.map(([label, value]) => `${label}: ${value}`),
    ].join('\n'),
    html: `<p>Your booking is confirmed.</p><table cellpadding="6">${rows.join('')}</table>`,
  };
}
