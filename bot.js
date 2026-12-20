import { readFile, rename, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';

const source = 'https://www.warhammer-community.com/en-gb/all-news-and-features/';

export function articles(html, homepage = false) {
  // The page streams its data across multiple Next.js script tags.
  const chunks = [];
  for (const match of html.matchAll(/self\.__next_f\.push\((.*?)\)<\/script>/gs)) {
    const [type, value] = JSON.parse(match[1]);
    if (type === 1) chunks.push(value);
  }
  const pattern = homepage
    ? /"heading":"Latest (?:News|Features)"[^{}]*"news":\{"news":(\[.*?\]),"paginate":/gs
    : /"news":\{"news":(\[.*?\]),"paginate":/gs;
  const lists = [...chunks.join('').matchAll(pattern)];
  if (!lists.length) throw new Error('Warhammer news list missing. Check the site format.');
  const rows = lists.flatMap(list => JSON.parse(list[1]));
  if (!rows.length) throw new Error('Warhammer news list empty.');
  return rows.map(({ uuid, title, uri, site, date_universal: date, excerpt, image }) => {
    if (site !== 'en-gb' || !/^\/articles\/[a-z0-9]+\/[a-z0-9-]+\/?$/i.test(uri)
        || !/^\d{4}-\d{2}-\d{2}$/.test(date)
        || uri.split('/')[2] !== uuid || typeof title !== 'string' || !title.trim()) {
      throw new Error('Unexpected Warhammer article format.');
    }
    const article = { id: uuid, title, date, url: new URL('/en-gb' + uri.replace(/\/?$/, '/'), source).href };
    const summary = typeof excerpt === 'string' && excerpt.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (summary) article.description = summary.length > 300 ? summary.slice(0, 299).trimEnd() + '…' : summary;
    const assets = 'https://assets.warhammer-community.com/';
    if (typeof image?.path === 'string' && image.path.trim() && URL.canParse(image.path, assets)) {
      const url = new URL(image.path, assets);
      if (url.href.startsWith(assets)) article.image = url.href;
    }
    return article;
  });
}

async function readPage(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error('Warhammer returned HTTP ' + response.status);
  return articles(await response.text(), url !== source);
}

export async function latest(load = readPage) {
  const pages = await Promise.allSettled([load(source), load(new URL('../', source).href)]);
  const unique = new Map();
  for (const page of pages) {
    if (page.status === 'rejected') {
      console.warn('Warhammer source failed:', page.reason.message);
      continue;
    }
    for (const row of page.value) unique.set(row.id, row);
  }
  if (!unique.size) throw new Error('No articles available.');
  return [...unique.values()].sort((a, b) => b.date.localeCompare(a.date));
}

export async function post(token, channel, article, request = fetch, role = process.env.DISCORD_NEWS_ROLE_ID) {
  if (role && !/^\d{17,20}$/.test(role)) throw new Error('Invalid DISCORD_NEWS_ROLE_ID');
  const endpoint = 'https://discord.com/api/v10/channels/' + channel + '/messages';
  for (;;) {
    const response = await request(endpoint, {
      method: 'POST',
      redirect: 'error',
      headers: { Authorization: 'Bot ' + token, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(20000),
      body: JSON.stringify({
        content: role ? '<@&' + role + '>' : undefined,
        allowed_mentions: { parse: [], roles: role ? [role] : [] },
        embeds: [{
          author: { name: 'Warhammer Community' },
          title: article.title.slice(0, 256),
          url: article.url,
          description: article.description,
          image: article.image ? { url: article.image } : undefined,
          color: 0xB88A38,
        }],
        nonce: article.id,
        enforce_nonce: true,
      }),
    });
    if (response.ok) return;
    if (response.status === 429) {
      const seconds = Number((await response.json()).retry_after);
      if (Number.isFinite(seconds) && seconds > 0) {
        await sleep(Math.ceil(seconds * 1000) + 250);
        continue;
      }
    }
    throw new Error('Discord returned HTTP ' + response.status + '. Check token, channel ID and permissions.');
  }
}

export async function update(state, rows, save, send) {
  if (!state?.since) {
    const seen = new Set([...(state?.seen ?? []), ...rows.map(row => row.id)]);
    await save({ seen: [...seen], pending: state?.pending ?? [], since: new Date().toISOString().slice(0, 10) });
    console.log('Initialized with %d existing articles. No messages sent.', rows.length);
    return;
  }
  const known = new Set(state.seen);
  for (const row of rows.slice().reverse()) {
    if (known.has(row.id) || row.date < state.since) continue;
    known.add(row.id);
    state.pending.push(row);
  }
  if (!state.pending.length) return;
  // Save the whole queue before delivery so a Discord outage cannot lose posts.
  state.seen = [...known];
  await save(state);
  while (state.pending.length) {
    const row = state.pending[0];
    await send(row);
    state.pending.shift();
    await save(state);
    console.log('Posted', row.url);
  }
}

async function run() {
  if (process.argv.includes('--preview')) {
    for (const row of await latest()) console.log(row.title, '\n', row.url);
    return;
  }
  const { DISCORD_BOT_TOKEN: token, DISCORD_CHANNEL_ID: channel, POLL_MINUTES = '5' } = process.env;
  if (!token || !/^\d{17,20}$/.test(channel)) {
    throw new Error('Set DISCORD_BOT_TOKEN and a numeric DISCORD_CHANNEL_ID in .env.');
  }
  const minutes = Number(POLL_MINUTES);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) {
    throw new Error('POLL_MINUTES must be an integer from 1 to 1440.');
  }
  const file = 'state-' + channel + '.json';
  async function save(state) {
    await writeFile(file + '.tmp', JSON.stringify(state));
    await rename(file + '.tmp', file);
  }
  console.log('Watching Warhammer Community every %d minutes for channel %s.', minutes, channel);
  for (;;) {
    try {
      let state;
      try {
        state = JSON.parse(await readFile(file, 'utf8'));
        if (!Array.isArray(state?.seen) || !Array.isArray(state?.pending)) {
          throw new Error('Invalid state file ' + file);
        }
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      await update(state, await latest(), save, row => post(token, channel, row));
    } catch (error) {
      console.error(new Date().toISOString(), error.message, error.cause?.message ?? '', 'Retrying next poll.');
    }
    await sleep(minutes * 60000);
  }
}

if (import.meta.main) run().catch(error => {
  console.error(error.message, error.cause?.message ?? '');
  process.exitCode = 1;
});
