// Prints the plan of the real search queries, to show which index each one uses.
import { pool, withTransaction } from '../src/db.js';
import { buildSearch } from '../src/events/search.js';

const CASES = {
  'q=jazz': { q: 'jazz' },
  'city=Hyderabad': { city: 'Hyderabad' },
  'from and to (7 days)': { from: new Date(), to: new Date(Date.now() + 7 * 24 * 3600 * 1000) },
};

// --natural leaves the planner alone, which is meaningful only on a large table.
const natural = process.argv.includes('--natural');

try {
  await withTransaction(async (client) => {
    if (!natural) await client.query('SET LOCAL enable_seqscan = off');
    for (const [label, filters] of Object.entries(CASES)) {
      const { text, values } = buildSearch(filters).items;
      const { rows } = await client.query(`EXPLAIN ${text}`, values);
      console.log(`-- ${label}\n${rows.map((r) => r['QUERY PLAN']).join('\n')}\n`);
    }
  });
} finally {
  await pool.end();
}
