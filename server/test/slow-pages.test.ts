/** Pages that must not stall the server (#39). No real websites are used. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import supertest from 'supertest';
import { cleanPage } from '../src/lib/cleaner.js';
import { diffSectionText } from '../src/lib/diffEngine.js';
import { extractFacts } from '../src/lib/extract.js';

process.env.PAGEPULSE_DB = ':memory:';
process.env.NODE_ENV = 'test';
const web = vi.hoisted(() => ({ html: '' }));
vi.mock('../src/lib/fetcher.js', () => ({
  fetchPage: async (url: string) => ({ status: 'ok', httpStatus: 200, html: web.html, finalUrl: url, details: 'Fetched.' })
}));
const { createApp } = await import('../src/app.js');
const { cleanPageSafely, restartCleaner } = await import('../src/lib/cleanRunner.js');
const { config } = await import('../src/config.js');
const { closeDb } = await import('../src/db.js');

beforeEach(() => closeDb());

const doc = (body: string) => `<!doctype html><html><head><title>T</title></head><body><main>${body}</main></body></html>`;
const many = (n: number, f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i)).join('');
const ok = doc('<h1>Fees</h1><p>The fee is $5.00 for each visit to the hall.</p>');
const attributes = many(20_000, (i) => `a${i} `);
const unclosed = many(1_200, (i) => `<p><b class=c${i}>x`);
/** Pages that are slow to read, including ones whose markup hides it. */
const slowPages: Array<[string, string]> = [
  ['unclosed tags in noscript', doc(`<noscript>${unclosed}</noscript>`)],
  ['unclosed tags in svg style', doc(`<svg><style>${many(6_000, (i) => `<p><b class=c${i}>x`)}</style></svg>`)],
  ['attributes hidden by CDATA', doc(`<![CDATA[><div ${attributes}>x</div>]]>`)],
  ['attributes hidden by a comment', doc(`<!--x--!><div ${attributes}>x</div><!---->`)],
  ['very many elements', doc('<i></i>'.repeat(160_000))]
];
const url = 'https://example.com/p';
const userIntent = 'Alert me if the price changes';
const MESSAGE = /cannot be monitored: (reading it took too long|reading it needed too much memory|it is nested too deeply)/;

/** The longest the event loop went without running a timer while `work` ran. */
async function longestPause(work: () => Promise<unknown>): Promise<number> {
  let last = Date.now();
  let longest = 0;
  const beat = setInterval(() => {
    longest = Math.max(longest, Date.now() - last);
    last = Date.now();
  }, 20);
  try {
    await work();
  } finally {
    clearInterval(beat);
  }
  return Math.max(longest, Date.now() - last);
}

describe('pages too slow or too big to read', () => {
  const { timeoutMs } = config.clean;
  beforeAll(() => void (config.clean.timeoutMs = 2_000));
  afterAll(() => void (config.clean.timeoutMs = timeoutMs));

  it.each(slowPages)('gives up on %s without blocking the server', async (_label, html) => {
    let failure: unknown;
    const pause = await longestPause(() => cleanPageSafely(html, url).catch((err) => (failure = err)));
    expect(String(failure)).toMatch(MESSAGE);
    expect(pause).toBeLessThan(1_000);
    expect((await cleanPageSafely(ok, url)).fullText).toContain('$5.00');
  }, 30_000);

  it('gives up on a page that needs too much memory, and carries on', async () => {
    const { maxMemoryMb } = config.clean;
    config.clean.maxMemoryMb = 64;
    config.clean.timeoutMs = 20_000;
    try {
      // A page past the time limit first, so the next worker gets the small memory limit.
      await restartCleaner();
      await expect(cleanPageSafely(doc('<i></i>'.repeat(160_000)), url)).rejects.toThrow(/too much memory/);
    } finally {
      config.clean.maxMemoryMb = maxMemoryMb;
      config.clean.timeoutMs = 2_000;
      await restartCleaner();
    }
    expect((await cleanPageSafely(ok, url)).fullText).toContain('$5.00');
  }, 60_000);

  it.each([
    ['160 unclosed divs', doc(many(160, (i) => `<div><p>Paragraph ${i}: the fee is $${i}.00.</p>`))],
    ['deeply nested but quick', doc(`${'<div>'.repeat(300)}<p>The fee is $5.00.</p>${'</div>'.repeat(300)}`)],
    ['an ordinary page', ok]
  ])('reads %s exactly as the cleaner does', async (_label, html) => {
    config.clean.timeoutMs = 20_000;
    expect(await cleanPageSafely(html, url)).toEqual(cleanPage(html, url));
    config.clean.timeoutMs = 2_000;
  }, 30_000);

  const slow = slowPages[0]![1];

  it('tells the user at preview', async () => {
    web.html = slow;
    const res = await supertest(createApp()).post('/api/preview').send({ url, userIntent });
    expect(res.status).toBe(200);
    expect(res.body.fetch).toMatchObject({ status: 'unsupported', tooComplex: true });
    expect(res.body.fetch.details).toMatch(MESSAGE);
  }, 30_000);

  it('tells the user at create', async () => {
    web.html = slow;
    const res = await supertest(createApp()).post('/api/monitors').send({ name: 'M', url, userIntent, checkFrequency: 'manual' });
    expect(res.status).toBe(422);
    expect(res.body.error.message).toMatch(MESSAGE);
  }, 30_000);

  it('tells the user at check, once, and recovers', async () => {
    const request = supertest(createApp());
    web.html = ok;
    const made = await request.post('/api/monitors').send({ name: 'M', url, userIntent, checkFrequency: 'manual' });
    expect(made.status).toBe(201);
    web.html = slow;
    const res = await request.post(`/api/monitors/${made.body.id}/check`);
    expect(res.status).toBe(200);
    expect(res.body.monitor.status).toBe('uncertain');
    expect(res.body.monitor.lastError).toMatch(MESSAGE);
    const notes = (await request.get('/api/notifications')).body as Array<{ message: string }>;
    expect(notes.filter((n) => MESSAGE.test(n.message))).toHaveLength(1);
    await request.post(`/api/monitors/${made.body.id}/check`);
    expect((await request.get('/api/notifications')).body).toHaveLength(notes.length);
    web.html = ok;
    const back = await request.post(`/api/monitors/${made.body.id}/check`);
    expect(back.body.monitor.status).toBe('healthy');
    expect(back.body.changes).toHaveLength(0);
  }, 30_000);

  it('still alerts on a confirmed item when the rest of the page is too slow to read', async () => {
    const request = supertest(createApp());
    const item = (price: string, extra = '') =>
      `<!doctype html><html><head><title>T</title></head><body><main><h1>Kettle</h1><p class="price">${price}</p></main>${extra}</body></html>`;
    web.html = item('$59.00');
    const found = (await request.post('/api/preview').send({ url, userIntent })).body.items;
    const made = await request.post('/api/monitors').send({
      name: 'K', url, userIntent, checkFrequency: 'manual', item: { nameId: found.names[0].id, priceId: found.prices[0].id }
    });
    expect(made.status).toBe(201);
    web.html = item('$49.00', `<noscript>${unclosed}</noscript>`);
    await request.post(`/api/monitors/${made.body.id}/check`);
    const notes = (await request.get('/api/notifications')).body as Array<{ title: string }>;
    expect(notes.filter((n) => n.title.startsWith('K: decreased'))).toHaveLength(1);
  }, 30_000);
});

describe('long text does not stall comparison', () => {
  const timed = (f: () => unknown) => {
    const start = Date.now();
    f();
    return Date.now() - start;
  };

  it.each([
    ['comma-grouped digits', `$1${',111'.repeat(50_000)}`],
    ['dotted words', 'a.'.repeat(100_000)],
    ['very many addresses', 'a@a.a '.repeat(150_000)],
    ['a run of dots', `${'.'.repeat(100_000)}a`]
  ])('reads facts from %s', (_label, text) => {
    expect(timed(() => extractFacts(text))).toBeLessThan(3000);
    expect(timed(() => diffSectionText(text, `${text} b`))).toBeLessThan(3000);
  });

  it('keeps the saved facts of one very long line in proportion to it', () => {
    const line = '$5.00 and '.repeat(20_000);
    expect(JSON.stringify(extractFacts(line)).length).toBeLessThan(line.length * 50);
  });

  it('compares 3,000 rows that all changed', () => {
    const rows = (p: number) => Array.from({ length: 3000 }, (_, i) => `name ${i} | $${p}.00`).join('\n');
    let changes: Array<{ category: string }> = [];
    expect(timed(() => (changes = diffSectionText(rows(5), rows(6))))).toBeLessThan(8000);
    expect(changes.map((c) => c.category)).toEqual(Array(3000).fill('value_increase'));
  });
});

describe('very long price lists are never mispaired', () => {
  type Row = [number, number];
  // Every price changes, so these are all above the size where every pair is compared.
  const list: Row[] = Array.from({ length: 3000 }, (_, i) => [1000 + i, 20 + ((i * 37) % 400)]);
  const text = (rows: Row[]) => rows.map(([id, price]) => `Stove model ${id} | $${price}.00`).join('\n');
  const raise = (rows: Row[]): Row[] => rows.map(([id, price]) => [id, price + 1]);
  const inserted: Row[] = Array.from({ length: 2500 }, (_, i) => [10_000 + i, 9]);

  it.each<[string, Row[], Row[]]>([
    ['re-sorted', list, raise(list).sort((a, b) => a[1] - b[1] || b[0] - a[0])],
    ['with rows inserted on top', list, [...inserted, ...raise(list)]],
    ['with the first 200 rows removed', list, raise(list.slice(200))]
  ])('%s', (_label, before, after) => {
    const changes = diffSectionText(text(before), text(after));
    const now = new Map(after);
    const real = before.filter(([id, price]) => now.has(id) && now.get(id) !== price);
    expect(changes.filter((c) => c.category === 'value_decrease')).toHaveLength(0);
    const rises = changes.filter((c) => c.category === 'value_increase');
    expect(rises).toHaveLength(real.length);
    for (const c of rises) expect(c.oldEvidence.split(' | ')[0]).toBe(c.newEvidence.split(' | ')[0]);
  });

  it('reports look-alike lines as removed and added when their number changed', () => {
    const bare = (prices: number[]) => prices.map((p) => `Price: $${p}.00`).join('\n');
    const changes = diffSectionText(bare(list.map(([, p]) => p)), bare(list.slice(200).map(([, p]) => p + 1000)));
    expect(changes.every((c) => c.category === 'removal' || c.category === 'addition')).toBe(true);
  });
});
