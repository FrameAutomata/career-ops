// providers/_rss.mjs decides whether a 200 body is a complete RSS feed. A
// false alarm would mark a healthy board dead, so the accepted shapes matter
// as much as the refused ones.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertRssFeed } from '../../providers/_rss.mjs';

const ITEM = '<item><title>Engineer at Acme</title><link>https://example.com/jobs/1</link></item>';

for (const [label, xml] of [
  ['items', `<rss version="2.0"><channel>${ITEM}${ITEM}</channel></rss>`],
  ['no items', '<rss version="2.0"><channel><title>Jobs</title></channel></rss>'],
  ['no whitespace, no attributes and an empty channel', '<rss><channel></channel></rss>'],
  ['a BOM, an XML declaration and a stylesheet line', `\uFEFF<?xml version="1.0" encoding="UTF-8"?>\n<?xml-stylesheet href="/rss.xsl" type="text/xsl"?>\n<rss version="2.0"><channel>${ITEM}</channel></rss>`],
  ['leading blank lines and a trailing cache comment', `\r\n\r\n<?xml version="1.0"?><rss version="2.0"><channel>${ITEM}</channel></rss>\n<!-- Cached page -->\n`],
  ['namespaces spread over several lines', `<rss version="2.0"\n\txmlns:content="http://purl.org/rss/1.0/modules/content/"\n\txmlns:atom="http://www.w3.org/2005/Atom"\n>\n<channel>${ITEM}</channel>\n</rss>`],
  ['upper-case tags', `<RSS VERSION="2.0"><CHANNEL>${ITEM.replace(/item>/g, 'ITEM>')}</CHANNEL></RSS>`],
  ['attributes on <item>', `<rss><channel>${ITEM.replace('<item>', '<item id="1">')}</channel></rss>`],
  ['<item> text in CDATA and in a comment', `<rss><channel><!-- <item> --><item><title><![CDATA[XML <item> Engineer]]></title></item></channel></rss>`],
  ['an escaped <item> in a description', '<rss><channel><item><description>Parse &lt;item&gt; tags</description></item></channel></rss>'],
  ['other tags whose name starts with item', `<rss><channel><items>1</items>${ITEM}</channel></rss>`],
]) {
  test(`a feed with ${label} is accepted`, () => {
    assert.doesNotThrow(() => assertRssFeed('board', xml));
  });
}

for (const [label, body, got] of [
  ['an HTML page', '<!DOCTYPE html><html><body>Just a moment...</body></html>', '57-char body'],
  ['a blank body', '', '0-char body'],
  ['a whitespace body', ' \n', '2-char body'],
  ['a JSON error', '{"error":"x"}', '13-char body'],
  ['a non-string', undefined, 'undefined'],
  ['a feed cut off inside its first item', '<rss><channel><item><title>Engineer', '35-char body'],
  ['a feed cut off after a complete item', `<rss><channel>${ITEM}`, `${14 + ITEM.length}-char body`],
  ['a feed cut off before </rss>', '<rss><channel></channel>', '24-char body'],
  ['a feed cut off inside CDATA that names the closing tags', '<rss><channel><item><title><![CDATA[</channel></rss>]]>', '55-char body'],
]) {
  test(`${label} throws, naming the provider and what came back`, () => {
    assert.throws(() => assertRssFeed('board', body), {
      message: `board: unexpected feed response — expected an <rss><channel> envelope, got: ${got}`,
    });
  });
}

test('an unclosed item inside a complete envelope throws', () => {
  assert.throws(() => assertRssFeed('board', `<rss><channel>${ITEM}<item><title>Engineer</channel></rss>`), {
    message: 'board: malformed feed — 2 <item> open tag(s) but 1 </item> close tag(s) (truncated response?)',
  });
});

test('a long body that repeats the opening tags is refused quickly', () => {
  for (const tags of ['<rss><channel></channel>', '<rss><channel>', '</channel></rss>']) {
    const started = performance.now();
    assert.throws(() => assertRssFeed('board', tags.repeat(20_000)), /expected an <rss><channel> envelope/);
    const ms = performance.now() - started;
    assert.ok(ms < 2000, `${tags} took ${Math.round(ms)} ms`);
  }
});
