// tests/providers/nodesk.test.mjs — moved verbatim from test-all.mjs (#1440).
import { pass, fail, ROOT } from '../helpers.mjs';
import { join } from 'path';
import { pathToFileURL } from 'url';

console.log('\nProvider — nodesk');

try {
  const {
    default: nodesk,
    parseNodeskFeed,
  } = await import(pathToFileURL(join(ROOT, 'providers/nodesk.mjs')).href);

  if (nodesk.id === 'nodesk') {
    pass('nodesk.id is "nodesk"');
  } else {
    fail(`nodesk.id is "${nodesk.id}"`);
  }

  if (
    nodesk.detect({ provider: 'nodesk' })?.url ===
      'https://nodesk.co/remote-jobs/index.xml'
  ) {
    pass('nodesk.detect() claims explicit provider config');
  } else {
    fail('nodesk.detect() failed');
  }

  if (nodesk.detect({ provider: 'other' }) === null) {
    pass('nodesk.detect() ignores other provider ids');
  } else {
    fail('nodesk.detect() should ignore other providers');
  }

  const xml = `
<rss>
  <channel>
    <item>
      <title><![CDATA[Senior Backend Engineer at Acme]]></title>
      <link>https://nodesk.co/remote-jobs/acme-senior-backend-engineer/</link>
      <pubDate>Mon, 02 Jun 2025 12:00:00 GMT</pubDate>
    </item>

    <item>
      <title>Platform Engineer at Example Corp</title>
      <link>https://nodesk.co/remote-jobs/example-platform-engineer/</link>
      <pubDate>not-a-date</pubDate>
    </item>

    <item>
      <title>Bad Host at Evil Inc</title>
      <link>https://evil.com/job</link>
    </item>

    <item>
      <title></title>
      <link>https://nodesk.co/remote-jobs/skip-empty-title/</link>
    </item>
  </channel>
</rss>
`;

  const jobs = parseNodeskFeed(xml);

  if (jobs.length === 2) {
    pass('parseNodeskFeed keeps valid items and drops malformed ones');
  } else {
    fail(`expected 2 jobs, got ${jobs.length}`);
  }

  if (
    jobs[0]?.title === 'Senior Backend Engineer' &&
    jobs[0]?.company === 'Acme' &&
    jobs[0]?.location === '' &&
    jobs[0]?.url === 'https://nodesk.co/remote-jobs/acme-senior-backend-engineer/' &&
    typeof jobs[0]?.postedAt === 'number'
  ) {
    pass('parseNodeskFeed maps title, company, location, url and postedAt');
  } else {
    fail(`unexpected first parsed job: ${JSON.stringify(jobs[0])}`);
  }

  if (
    jobs[1]?.title === 'Platform Engineer' &&
    jobs[1]?.company === 'Example Corp' &&
    !('postedAt' in jobs[1])
  ) {
    pass('parseNodeskFeed is NaN-safe for invalid dates');
  } else {
    fail(`unexpected second parsed job: ${JSON.stringify(jobs[1])}`);
  }

  // The live feed escapes titles twice (`&amp;amp;` in the raw XML), which one
  // decode turned into a literal `&amp;` in the title and the company.
  const amp = (title, slug) =>
    `<item><title>${title}</title><link>https://nodesk.co/remote-jobs/${slug}/</link></item>`;
  const ampJobs = parseNodeskFeed(`<rss><channel>${[
    amp('Senior Product Manager, Hybrid Platform &amp;amp; Deployment Models at Temporal', 'temporal-pm'),
    amp('Finance &amp;amp; Strategy Manager (FP&amp;amp;A) at Johnson &amp;amp; Johnson', 'jnj-finance'),
    amp('R&amp;D Engineer at Acme', 'acme-rd'),
    amp('Escaping &amp;amp;amp; Engineer at Acme', 'acme-escaping'),
  ].join('')}</channel></rss>`);
  const ampSeen = ampJobs.map((j) => [j.title, j.company]);

  if (
    JSON.stringify(ampSeen.slice(0, 2)) === JSON.stringify([
      ['Senior Product Manager, Hybrid Platform & Deployment Models', 'Temporal'],
      ['Finance & Strategy Manager (FP&A)', 'Johnson & Johnson'],
    ])
  ) {
    pass('parseNodeskFeed decodes a twice-escaped & in the title and the company');
  } else {
    fail(`twice-escaped titles parsed as ${JSON.stringify(ampSeen.slice(0, 2))}`);
  }

  if (JSON.stringify(ampSeen[2]) === JSON.stringify(['R&D Engineer', 'Acme'])) {
    pass('parseNodeskFeed still reads a once-escaped title');
  } else {
    fail(`once-escaped title parsed as ${JSON.stringify(ampSeen[2])}`);
  }

  // Two passes, not decode-until-stable: a third level of escaping is text.
  if (JSON.stringify(ampSeen[3]) === JSON.stringify(['Escaping &amp; Engineer', 'Acme'])) {
    pass('parseNodeskFeed decodes a title exactly twice');
  } else {
    fail(`three-times-escaped title parsed as ${JSON.stringify(ampSeen[3])}`);
  }

  let fetchCalled = false;

  const fetched = await nodesk.fetch({}, {
    async fetchText(url, opts) {
      fetchCalled = true;

      if (
        url !== 'https://nodesk.co/remote-jobs/index.xml' ||
        opts?.redirect !== 'error'
      ) {
        throw new Error('unexpected fetch arguments');
      }

      return xml;
    },
  });

  if (fetchCalled && fetched.length === 2) {
    pass('nodesk.fetch() requests the pinned RSS feed');
  } else {
    fail('nodesk.fetch() did not fetch correctly');
  }

  if (fetchCalled) {
    pass('nodesk.fetch() passes redirect:"error" to fetchText');
  } else {
    fail('nodesk.fetch() never called fetchText');
  }

  // A 200 that is not the feed must throw, not read as a live, empty board:
  // scan.mjs records [] as reachable in portal-health.tsv (#2473).
  const fetchBody = (body) => nodesk.fetch({}, { fetchText: async () => body });
  for (const [label, body] of [
    ['an HTML challenge page', '<!DOCTYPE html><html><head><title>Just a moment...</title></head><body></body></html>'],
    ['a blank body', ''],
    ['a feed cut off mid-item', xml.slice(0, xml.indexOf('</item>'))],
  ]) {
    const err = await fetchBody(body).then(() => null, (e) => e);
    if (/^nodesk: unexpected feed response/.test(err?.message)) pass(`nodesk.fetch() throws on ${label}`);
    else fail(`nodesk.fetch() on ${label}: ${err ? err.message : 'did not throw'}`);
  }
  const emptyBoard = await fetchBody('<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Jobs</title></channel></rss>');
  if (Array.isArray(emptyBoard) && emptyBoard.length === 0) pass('nodesk.fetch() returns [] for a well-formed channel with no items');
  else fail(`nodesk.fetch() on an empty channel = ${JSON.stringify(emptyBoard)}`);

} catch (e) {
  fail(`nodesk provider tests crashed: ${e.message}`);
}

