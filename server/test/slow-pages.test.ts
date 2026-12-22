/** Pages that must not stall the server (#39). No real websites are used. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
const { closeDb } = await import('../src/db.js');

beforeEach(() => closeDb());

const doc = (body: string) => `<!doctype html><html><head><title>T</title></head><body>${body}</body></html>`;
const nest = (n: number, inner: string) => `${'<div>'.repeat(n)}${inner}${'</div>'.repeat(n)}`;
const ok = doc('<main><h1>Fees</h1><p>The fee is $5.00 for each visit to the hall.</p></main>');
const deep = doc(nest(400, '<p>The fee is $5.00.</p>'));
const manyElements = doc('<i></i>'.repeat(160_000));
const manyChains = doc(nest(140, '<p>x</p>').repeat(200));
const manyAttributes = doc(`<div ${Array.from({ length: 50_000 }, (_, i) => `a${i}`).join(' ')}>x</div>`);
const unclosed = doc(Array.from({ length: 5_000 }, (_, i) => `<p><b class=c${i}>x`).join(''));
const MESSAGE = /nested too deeply|too many elements|too many attributes/i;
const url = 'https://example.com/p';
const userIntent = 'Alert me if the price changes';

describe('pages too complex to clean', () => {
  it.each([['deeply nested', deep], ['made of too many elements', manyElements], ['made of many deep chains', manyChains],
    ['one tag with very many attributes', manyAttributes], ['full of unclosed formatting tags', unclosed]])(
    'refuses a page that is %s, quickly',
    (_label, html) => {
      const start = Date.now();
      expect(() => cleanPage(html, url)).toThrow(MESSAGE);
      expect(Date.now() - start).toBeLessThan(5000);
    }
  );

  it('still reads a page nested 100 deep', () => {
    expect(cleanPage(doc(nest(100, '<p>The fee is $5.00.</p>')), url).fullText).toContain('$5.00');
  });

  it('tells the user at preview', async () => {
    web.html = deep;
    const res = await supertest(createApp()).post('/api/preview').send({ url, userIntent });
    expect(res.status).toBe(200);
    expect(res.body.fetch.status).toBe('unsupported');
    expect(res.body.fetch.details).toMatch(MESSAGE);
  });

  it('tells the user at create', async () => {
    web.html = deep;
    const res = await supertest(createApp()).post('/api/monitors').send({ name: 'M', url, userIntent, checkFrequency: 'manual' });
    expect(res.status).toBe(422);
    expect(res.body.error.message).toMatch(MESSAGE);
  });

  it('tells the user at check', async () => {
    const request = supertest(createApp());
    web.html = ok;
    const made = await request.post('/api/monitors').send({ name: 'M', url, userIntent, checkFrequency: 'manual' });
    expect(made.status).toBe(201);
    web.html = deep;
    const res = await request.post(`/api/monitors/${made.body.id}/check`);
    expect(res.status).toBe(200);
    expect(res.body.monitor.status).toBe('uncertain');
    expect(res.body.monitor.lastError).toMatch(MESSAGE);
    const notes = (await request.get('/api/notifications')).body as Array<{ message: string }>;
    expect(notes.filter((n) => MESSAGE.test(n.message))).toHaveLength(1);
    await request.post(`/api/monitors/${made.body.id}/check`);
    expect((await request.get('/api/notifications')).body).toHaveLength(notes.length);
    // Once the page is readable again it is compared with the last good version.
    web.html = ok;
    const back = await request.post(`/api/monitors/${made.body.id}/check`);
    expect(back.body.monitor.status).toBe('healthy');
    expect(back.body.changes).toHaveLength(0);
  });

  it('still alerts on a confirmed item when the rest of the page is too complex to clean', async () => {
    const request = supertest(createApp());
    const item = (price: string, extra = '') => doc(`<main><h1>Kettle</h1><p class="price">${price}</p></main>${extra}`);
    web.html = item('$59.00');
    const found = (await request.post('/api/preview').send({ url, userIntent })).body.items;
    const made = await request.post('/api/monitors').send({
      name: 'K', url, userIntent, checkFrequency: 'manual', item: { nameId: found.names[0].id, priceId: found.prices[0].id }
    });
    expect(made.status).toBe(201);
    web.html = item('$49.00', nest(400, '<p>x</p>'));
    await request.post(`/api/monitors/${made.body.id}/check`);
    const notes = (await request.get('/api/notifications')).body as Array<{ title: string }>;
    expect(notes.filter((n) => n.title.startsWith('K: decreased'))).toHaveLength(1);
  });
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
    let changes: unknown[] = [];
    expect(timed(() => (changes = diffSectionText(rows(5), rows(6))))).toBeLessThan(8000);
    expect(changes).toHaveLength(3000);
  });
});
