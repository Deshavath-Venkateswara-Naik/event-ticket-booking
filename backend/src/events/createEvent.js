/**
 * Inserts an event and all of its seats, and returns the event id. Call it
 * inside a transaction, so an event can never exist without its seats.
 *
 * layout: [{ row: 'A', seats: 10, price: 1500 }, ...]
 * Input is expected to be validated already. The database constraints are the
 * last line of defence.
 */
export async function createEvent(client, organizerId, { name, venue, city, startsAt, description, layout }) {
  const { rows: [event] } = await client.query(
    `INSERT INTO events (organizer_id, name, venue, city, starts_at, description)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id`,
    [organizerId, name, venue, city, startsAt, description],
  );

  await client.query(
    `INSERT INTO seats (event_id, row, number, price)
     SELECT $1, layout.row, seat_number, layout.price
     FROM unnest($2::text[], $3::int[], $4::int[]) AS layout (row, seats, price)
     CROSS JOIN LATERAL generate_series(1, layout.seats) AS seat_number`,
    [
      event.id,
      layout.map((r) => r.row),
      layout.map((r) => r.seats),
      layout.map((r) => r.price),
    ],
  );

  return event.id;
}
