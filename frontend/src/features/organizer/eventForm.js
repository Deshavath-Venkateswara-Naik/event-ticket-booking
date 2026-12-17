// The same limits as the API, which checks everything again.
export const MAX_ROWS = 100;
const MAX_SEATS_PER_ROW = 100;
const MAX_PRICE_RUPEES = 1_000_000;

/** 0 is A, 25 is Z, 26 is AA. */
export function rowLabel(index) {
  const letter = String.fromCharCode(65 + (index % 26));
  return index < 26 ? letter : rowLabel(Math.floor(index / 26) - 1) + letter;
}

export const emptyForm = () => ({
  name: '', venue: '', city: '', startsAt: '', description: '', rows: [newRow()],
});

/** The new row repeats the values of the one before it. Its label is its position. */
export const newRow = (previous) => ({
  id: crypto.randomUUID(), seats: previous?.seats ?? '10', price: previous?.price ?? '',
});

function validateRow({ seats, price }) {
  const errors = {};
  if (!/^\d+$/.test(seats) || Number(seats) < 1 || Number(seats) > MAX_SEATS_PER_ROW) {
    errors.seats = `Enter a whole number from 1 to ${MAX_SEATS_PER_ROW}`;
  }
  if (!/^\d+(\.\d{1,2})?$/.test(price) || Number(price) > MAX_PRICE_RUPEES) {
    errors.price = 'Enter a price such as 500 or 499.50';
    if (Number(price) > MAX_PRICE_RUPEES) errors.price = `At most ${MAX_PRICE_RUPEES.toLocaleString('en-IN')}`;
  }
  return errors;
}

/**
 * Returns { field: message }, with the problems of the layout under `rows` as
 * { rowId: { seats, price } }. An empty object means that the form is valid.
 */
export function validateEvent(form) {
  const errors = {};
  if (!form.name.trim()) errors.name = 'Enter the name of the event';
  if (!form.venue.trim()) errors.venue = 'Enter the venue';
  if (!form.city.trim()) errors.city = 'Enter the city';
  // An incomplete or impossible date also arrives here as an empty value.
  if (!form.startsAt) errors.startsAt = 'Choose the start date and time';
  else if (new Date(form.startsAt) <= new Date()) errors.startsAt = 'The start must be in the future';

  const rows = Object.fromEntries(
    form.rows
      .map((row) => [row.id, validateRow(row)])
      .filter(([, rowErrors]) => Object.keys(rowErrors).length > 0),
  );
  if (Object.keys(rows).length > 0) errors.rows = rows;
  return errors;
}

/** Converts a valid form to the body of POST /events. */
export function toRequest({ name, venue, city, startsAt, description, rows }) {
  return {
    name: name.trim(),
    venue: venue.trim(),
    city: city.trim(),
    description: description.trim(),
    // The input holds local time without a zone.
    startsAt: new Date(startsAt).toISOString(),
    layout: rows.map((row, index) => ({
      row: rowLabel(index),
      seats: Number(row.seats),
      // Rupees to paise. Rounded, because 499.99 * 100 is not exactly 49999.
      price: Math.round(Number(row.price) * 100),
    })),
  };
}
