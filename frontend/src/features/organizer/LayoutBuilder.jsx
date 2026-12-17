import Field from '../../components/Field.jsx';
import { MAX_ROWS, newRow, rowLabel } from './eventForm.js';

/** rows: [{ id, seats, price }]. errors: { rowId: { seats, price } }. */
export default function LayoutBuilder({ rows, errors = {}, onChange }) {
  const updateRow = (id, changes) =>
    onChange(rows.map((row) => (row.id === id ? { ...row, ...changes } : row)));
  const seatCount = rows.reduce((sum, row) => sum + (Number.parseInt(row.seats, 10) || 0), 0);

  return (
    <fieldset className="layout-builder">
      <legend>Seat layout</legend>
      <p className="field-hint">
        Rows are named A, B, C and so on. The layout cannot be changed after the event is created.
      </p>
      {rows.map((row, index) => {
        const label = rowLabel(index);
        return (
          <div key={row.id} className="layout-row" role="group" aria-label={`Row ${label}`}>
            <strong className="layout-row-label">{label}</strong>
            <Field
              label="Seats"
              inputMode="numeric"
              value={row.seats}
              error={errors[row.id]?.seats}
              onChange={(e) => updateRow(row.id, { seats: e.target.value.trim() })}
            />
            <Field
              label="Price (₹)"
              inputMode="decimal"
              value={row.price}
              error={errors[row.id]?.price}
              onChange={(e) => updateRow(row.id, { price: e.target.value.trim() })}
            />
            <button
              type="button"
              className="button button-secondary"
              aria-label={`Remove row ${label}`}
              disabled={rows.length === 1}
              onClick={() => onChange(rows.filter((other) => other.id !== row.id))}
            >
              Remove
            </button>
          </div>
        );
      })}
      <div className="layout-footer">
        <button
          type="button"
          className="button button-secondary"
          disabled={rows.length >= MAX_ROWS}
          onClick={() => onChange([...rows, newRow(rows.at(-1))])}
        >
          Add row
        </button>
        <span aria-live="polite">
          {rows.length} {rows.length === 1 ? 'row' : 'rows'}, {seatCount} {seatCount === 1 ? 'seat' : 'seats'}
        </span>
      </div>
    </fieldset>
  );
}
