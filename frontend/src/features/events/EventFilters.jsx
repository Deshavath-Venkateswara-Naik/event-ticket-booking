import { Link } from 'react-router';
import Field from '../../components/Field.jsx';

/** filters holds the values in the URL. onApply receives the new ones. */
export default function EventFilters({ filters, onApply }) {
  const hasFilters = Object.values(filters).some(Boolean);

  function handleSubmit(event) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    onApply({ ...values, q: values.q.trim(), city: values.city.trim() });
  }

  return (
    <form className="card filters" role="search" onSubmit={handleSubmit}>
      <Field label="Search" name="q" type="search" maxLength={200} defaultValue={filters.q} placeholder="Name or description" />
      <Field label="City" name="city" maxLength={200} defaultValue={filters.city} placeholder="Exact name, e.g. Hyderabad" />
      <Field label="From" name="from" type="date" defaultValue={filters.from} />
      <Field label="To" name="to" type="date" defaultValue={filters.to} />
      <div className="filter-actions">
        <button type="submit" className="button">Search</button>
        {hasFilters && <Link to="/">Clear</Link>}
      </div>
    </form>
  );
}
