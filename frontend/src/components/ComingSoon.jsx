import { Link } from 'react-router';
import Notice from './Notice.jsx';

/** Holds the place of a page that a later ticket builds. */
export default function ComingSoon({ title }) {
  return (
    <Notice tone="empty" title={title}>
      <p>This page is not ready yet.</p>
      <Link to="/">Back to events</Link>
    </Notice>
  );
}
