import { memo } from 'react';
import { formatMoney } from '../../lib/format.js';
import { seatLabel } from './seatsSlice.js';

const STATES = {
  available: { label: 'Available', icon: null },
  selected: { label: 'Selected', icon: 'M3 8.5l3.5 3.5L13 4.5' },
  held: { label: 'Held', icon: 'M8 4v4l3 2M8 1.5a6.5 6.5 0 100 13 6.5 6.5 0 000-13z' },
  sold: { label: 'Sold', icon: 'M4 4l8 8M12 4l-8 8' },
};

function StateIcon({ state }) {
  const { icon } = STATES[state];
  return (
    <svg className="seat-icon" viewBox="0 0 16 16" aria-hidden="true">
      {icon && <path d={icon} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
}

const Seat = memo(function Seat({ seat, isSelected, isLocked, onToggle }) {
  const state = isSelected ? 'selected' : seat.state;
  return (
    <button
      type="button"
      className={`seat seat-${state}`}
      aria-label={`Seat ${seatLabel(seat)}, ${formatMoney(seat.price)}, ${STATES[state].label.toLowerCase()}`}
      aria-pressed={isSelected}
      disabled={isLocked || seat.state !== 'available'}
      onClick={() => onToggle(seat.id)}
    >
      {seat.number}
      <StateIcon state={state} />
    </button>
  );
});

function Legend() {
  return (
    <ul className="legend" aria-label="What the seats look like">
      {Object.entries(STATES).map(([state, { label }]) => (
        <li key={state}>
          <span className={`seat seat-sample seat-${state}`} aria-hidden="true"><StateIcon state={state} /></span>
          {label}
        </li>
      ))}
    </ul>
  );
}

/** isLocked makes the whole map read-only. */
export default function SeatMap({ rows, selectedIds, isLocked, onToggle }) {
  return (
    <section aria-label="Seat map">
      <Legend />
      <div className="seat-map" tabIndex={0} role="group" aria-label="Seats, scrolls sideways">
        {rows.map(({ row, price, seats }) => (
          <div key={row} className="seat-row" role="group" aria-label={`Row ${row}, ${formatMoney(price)} each`}>
            <div className="row-label"><strong>{row}</strong><span>{formatMoney(price)}</span></div>
            {seats.map((seat) => (
              <Seat
                key={seat.id}
                seat={seat}
                isSelected={selectedIds.includes(seat.id)}
                isLocked={isLocked}
                onToggle={onToggle}
              />
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
