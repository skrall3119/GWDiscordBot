import test from 'node:test';
import assert from 'node:assert/strict';
import { articles, update, post } from './bot.js';

const row = id => ({ id, title: 'Article ' + id, url: 'https://www.warhammer-community.com/en-gb/articles/' + id + '/news/' });

test('reads split page data and ignores navigation links', () => {
  const data = JSON.stringify({ news: { news: [
    { uuid: 'abc', title: 'Article abc', uri: '/articles/abc/news', site: 'en-gb' },
  ], paginate: {} } });
  const html = [data.slice(0, 30), data.slice(30)].map(chunk =>
    '<script>self.__next_f.push(' + JSON.stringify([1, chunk]) + ')</script>').join('');
  assert.deepEqual(articles('<a href="/articles/other/nav/">Link</a>' + html), [row('abc')]);
  assert.throws(() => articles('missing data'), /missing/);
});

test('baselines silently, orders by publication, deduplicates and resumes failed delivery', async () => {
  let disk;
  const save = state => { disk = structuredClone(state); };
  const sent = [];
  const send = item => sent.push(item.id);
  await update(undefined, [row('a')], save, send);
  assert.deepEqual(sent, []);
  await assert.rejects(update(structuredClone(disk), ['c','b','b','a'].map(row), save, item => {
    if (item.id === 'c') throw new Error('offline');
    send(item);
  }), /offline/);
  assert.deepEqual(sent, ['b']);
  await update(structuredClone(disk), [row('d')], save, send);
  await update(structuredClone(disk), ['d','c','b','a'].map(row), save, send);
  assert.deepEqual(sent, ['b','c','d']);
});

test('sends a title and link without pings, retries rate limits', async () => {
  let attempts = 0;
  await post('test', '123', row('abc'), async (url, options) => {
    assert.equal(url, 'https://discord.com/api/v10/channels/123/messages');
    assert.equal(options.headers.Authorization, 'Bot test');
    const body = JSON.parse(options.body);
    assert.equal(body.content, '**Article abc**\n' + row('abc').url);
    assert.deepEqual(body.allowed_mentions.parse, []);
    return ++attempts === 1 ? Response.json({ retry_after: 0.001 }, { status: 429 }) : new Response();
  });
  assert.equal(attempts, 2);
  await assert.rejects(post('test', '123', row('abc'), async () => new Response(null, { status: 403 })), /403/);
});
