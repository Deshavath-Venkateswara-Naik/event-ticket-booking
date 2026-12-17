import { Link } from 'react-router';

/** hrefFor(page) returns the link target of a page. */
export default function Pagination({ page, limit, total, hrefFor }) {
  const pageCount = Math.max(1, Math.ceil(total / limit));
  if (pageCount === 1) return null;
  return (
    <nav className="pagination" aria-label="Pages">
      {page > 1
        ? <Link className="button button-secondary" to={hrefFor(page - 1)}>Previous</Link>
        : <span />}
      <span>Page {page} of {pageCount}</span>
      {page < pageCount
        ? <Link className="button button-secondary" to={hrefFor(page + 1)}>Next</Link>
        : <span />}
    </nav>
  );
}
