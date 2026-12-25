// @ts-check
// Envelope check for a provider whose board is one RSS feed. An item parser
// finds no <item> in a challenge page or a blank body, so without this check a
// dead board reads as a live, empty one. Called from fetch(); the parsers stay
// tolerant. The `_` prefix keeps `_registry.mjs` from loading this file as a
// provider.

/**
 * Whether `<rss ...>`, `<channel ...>`, `</channel>` and `</rss>` occur in that
 * order. Index lookups, not one regex over all four: on a body that repeats the
 * tags without `</rss>`, the regex took 43 s for 12 KB.
 * @param {string} xml
 */
function hasEnvelope(xml) {
  const text = xml.toLowerCase();
  const channelEnd = text.lastIndexOf('</channel>', text.lastIndexOf('</rss>'));
  if (channelEnd < 0) return false;
  const head = text.slice(0, channelEnd);
  const rss = head.search(/<rss\b/);
  const rssEnd = rss < 0 ? -1 : head.indexOf('>', rss);
  if (rssEnd < 0) return false;
  const channel = head.slice(rssEnd + 1).search(/<channel\b/);
  return channel >= 0 && head.indexOf('>', rssEnd + 1 + channel) >= 0;
}

/**
 * Throw unless `xml` is a complete `<rss><channel>` document whose `<item>`
 * tags pair up. A channel with no items is an empty board and passes.
 * @param {string} id - provider id, for the message
 * @param {unknown} xml - response body
 */
export function assertRssFeed(id, xml) {
  // Text in CDATA or a comment is not structure: a posting may quote "<item>".
  const masked = typeof xml === 'string' ? xml.replace(/<!\[CDATA\[[\s\S]*?\]\]>|<!--[\s\S]*?-->/g, '#') : '';
  if (!hasEnvelope(masked)) {
    const got = typeof xml === 'string' ? `${xml.length}-char body` : typeof xml;
    throw new Error(`${id}: unexpected feed response — expected an <rss><channel> envelope, got: ${got}`);
  }
  // A complete envelope can still hold an item that was cut short.
  const opened = (masked.match(/<item[\s>]/gi) || []).length;
  const closed = (masked.match(/<\/item>/gi) || []).length;
  if (opened !== closed) {
    throw new Error(`${id}: malformed feed — ${opened} <item> open tag(s) but ${closed} </item> close tag(s) (truncated response?)`);
  }
}
