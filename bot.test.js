import test from 'node:test';
import assert from 'node:assert/strict';
import { articles, update, post, latest } from './bot.js';

const row = id => ({ id, date: '2099-12-20', title: 'Article ' + id, url: 'https://www.warhammer-community.com/en-gb/articles/' + id + '/news/' });

test('reads split page data and ignores navigation links', () => {
  const data = JSON.stringify({ news: { news: [
    { uuid: 'abc', date_universal: '2099-12-20', title: 'Article abc', uri: '/articles/abc/news', site: 'en-gb' },
  ], paginate: {} } });
  const html = [data.slice(0, 30), data.slice(30)].map(chunk =>
    '<script>self.__next_f.push(' + JSON.stringify([1, chunk]) + ')</script>').join('');
  assert.deepEqual(articles('<a href="/articles/other/nav/">Link</a>' + html), [row('abc')]);
  assert.throws(() => articles('missing data'), /missing/);
});

test('homepage news and features outrank stale archive and exclude videos', async () => {
  const sections = ['Latest News', 'Latest Features', 'Latest on Warhammer TV'].map((heading, i) => ({
    heading, news: { news: [{ uuid: String(i), title: heading, date_universal: '2026-12-20',
      uri: i === 2 ? '/videos/2/video' : '/articles/' + i + '/news', site: 'en-gb' }], paginate: {} },
  }));
  const html = '<script>self.__next_f.push(' + JSON.stringify([1, JSON.stringify(sections)]) + ')</script>';
  const home = articles(html, true);
  const result = await latest(async url => url.endsWith('/en-gb/') ? home : [{ ...row('old'), date: '2026-12-17' }, home[0]]);
  assert.deepEqual(result.map(r => r.id), ['0', '1', 'old']);
});

test('migration skips the backlog and ignores older articles when the cache refreshes', async () => {
  let disk;
  const save = state => { disk = structuredClone(state); };
  await update({ seen: ['a'], pending: [] }, [row('b')], save, assert.fail);
  assert.deepEqual(disk.seen, ['a', 'b']);
  await update(disk, [{ ...row('c'), date: '2000-01-01' }], save, assert.fail);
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

test('uses the article image and short excerpt and only mentions News', async () => {
  const role = '123456789012345678';
  const data = { news: { news: [{ uuid: 'abc', title: 'Title', date_universal: '2026-12-20',
    site: 'en-gb', uri: '/articles/abc/news', image: { path: 'articles/photo.jpg' },
    excerpt: '<p>New releases</p> @everyone' }], paginate: {} } };
  const [item] = articles('<script>self.__next_f.push(' + JSON.stringify([1, JSON.stringify(data)]) + ')</script>');
  await post('test', '123', item, async (_, options) => {
    const body = JSON.parse(options.body);
    assert.equal(body.content, '<@&' + role + '>');
    assert.deepEqual(body.allowed_mentions, { parse: [], roles: [role] });
    assert.equal(body.embeds[0].description, 'New releases @everyone');
    assert.equal(body.embeds[0].image.url, 'https://assets.warhammer-community.com/articles/photo.jpg');
    return new Response();
  }, role);
  const image = data.news.news[0].image;
  const parseImage = () => articles('<script>self.__next_f.push(' + JSON.stringify([1, JSON.stringify(data)]) + ')</script>')[0].image;
  image.path = 'cover.jpg';
  assert.equal(parseImage(), 'https://assets.warhammer-community.com/cover.jpg');
  image.path = '//example.com/cover.jpg';
  assert.equal(parseImage(), undefined);
});

test('sends a linked title with missing metadata or role, retries rate limits', async () => {
  let attempts = 0;
  await post('test', '123', row('abc'), async (url, options) => {
    assert.equal(url, 'https://discord.com/api/v10/channels/123/messages');
    assert.equal(options.headers.Authorization, 'Bot test');
    const body = JSON.parse(options.body);
    assert.equal(body.content, undefined);
    assert.equal(body.embeds[0].title, 'Article abc');
    assert.equal(body.embeds[0].url, row('abc').url);
    assert.deepEqual(body.allowed_mentions, { parse: [], roles: [] });
    return ++attempts === 1 ? Response.json({ retry_after: 0.001 }, { status: 429 }) : new Response();
  }, '');
  assert.equal(attempts, 2);
  await assert.rejects(post('test', '123', row('abc'), async () => new Response(null, { status: 403 })), /403/);
});
