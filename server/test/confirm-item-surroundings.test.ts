/** Confirmed item: what the rest of the page says about the new price (issue #39). */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import supertest from 'supertest';
import { aroundDrops, aroundTraps } from './helpers/surroundingPages.js';
import { runCase } from './helpers/runCase.js';

process.env.PAGEPULSE_DB = ':memory:';
process.env.NODE_ENV = 'test';
const web = vi.hoisted(() => ({ html: '' }));
vi.mock('../src/lib/fetcher.js', () => ({
  fetchPage: async (url: string) => ({ status: 'ok', httpStatus: 200, html: web.html, finalUrl: url, details: 'Fetched.' })
}));
const { createApp } = await import('../src/app.js');
const { closeDb } = await import('../src/db.js');
const { confirmItem, findItemCandidates, readItem } = await import('../src/lib/item.js');
const run = (c: Parameters<typeof runCase>[2]) => runCase(supertest(createApp()), web, c);

beforeEach(() => closeDb());

describe('the page says the new price is for something else', () => {
  it.each(aroundTraps.filter((c) => !c.known).map((c) => [c.label, c] as const))('needs a look: %s', async (_label, c) => {
    expect(await run(c)).toBe('look');
  });
  it.each(aroundTraps.filter((c) => c.known).map((c) => [c.label, c] as const))('KNOWN LIMIT, still alerts: %s', async (_label, c) => {
    expect(await run(c)).toBe('alert');
  });
  it.each(aroundTraps.map((c) => [c.label, c] as const))('stays quiet while the price is unchanged: %s', async (_label, c) => {
    const now = c.after.replace(c.after.includes('$45.00') ? '$45.00' : '$8.00', '$80.00');
    expect(await run({ ...c, after: now })).toBe('quiet');
  });
});

describe('a real drop beside similar changes', () => {
  it.each(aroundDrops.map((c) => [c.label, c] as const))('alerts: %s', async (_label, c) => {
    expect(await run(c)).toBe('alert');
  });
});

const confirm = (html: string) => {
  const found = findItemCandidates(html);
  return confirmItem(html, { nameId: found.names.find((n) => n.text === 'Kettle')!.id, priceId: found.prices.find((p) => p.text === '$80.00')!.id });
};
const kettle = (price: string, around = '') => `<main><h1>Kettle</h1><div class="buy"><p class="price">${price}</p><button>Buy</button></div><div>${around}</div></main>`;
const sizes = (on: number) => `<ul>${['Large', 'Small'].map((x, i) => `<li class="${i === on ? 'on' : ''}">${x}</li>`).join('')}</ul>`;

it('an item confirmed before this was saved is read as before', () => {
  const item = confirm(kettle('$80.00', sizes(0)));
  const { around, ...old } = JSON.parse(item.itemPriceLocator);
  expect(around.picks).toHaveLength(1);
  expect(readItem(kettle('$45.00', sizes(1)), item).ok).toBe(false);
  expect(readItem(kettle('$45.00', sizes(1)), { ...item, itemPriceLocator: JSON.stringify(old) })).toMatchObject({ ok: true, price: { amount: 45 } });
});

describe('hostile surroundings finish quickly and save little', () => {
  // Just under the page limit of 150,000 elements, or 2 MB.
  const fill = (unit: string) => unit.repeat(Math.floor(Math.min(2_000_000 / unit.length, 140_000 / (unit.match(/<[a-z]/g)?.length ?? 1))));
  it.each([
    ['nested option lists', fill('<ul><li class="on">a</li><li>b')],
    ['many option lists in priced boxes', fill('<div class="c">$1<ul><li class="on">a</li><li>b</li></ul></div>')],
    ['one list of many options', fill('<li class="on">a</li>')],
    ['many same-named inputs', fill('<input name="sku" value="1" checked>')],
    ['many short lines', fill('<p>x is now </p>')],
    ['one long line', fill('all prices are now ')],
    ['many text runs', fill('Replaced by x<br>')],
    ['deep nesting', fill('<div>')]
  ])('%s', (_what, noise) => {
    const item = confirm(kettle('$80.00'));
    const start = Date.now();
    readItem(kettle('$45.00', noise), item);
    expect(Date.now() - start).toBeLessThan(8000);
    expect(confirm(kettle('$80.00', noise)).itemPriceLocator.length).toBeLessThan(50_000);
  }, 60_000);
});

it.each([
  ['nothing else changes', 'Large', 'Large'],
  ['another size is picked at the same time', 'Large', 'Small']
])('a stock change on a confirmed page still alerts: %s', async (_label, was, now) => {
  const request = supertest(createApp());
  const page = (size: string, price: string, stock: string) =>
    `<html><head><title>Shop</title></head><body><main><h1>Kettle</h1><div class="buy"><p class="price">${price}</p><button>Buy</button></div>` +
    `<ul>${['Large', 'Small'].map((x) => `<li${x === size ? ' class="on"' : ''}>${x}</li>`).join('')}</ul>` +
    `<h2>Availability</h2><p>The kettle is currently ${stock}.</p><h2>About</h2><p>A gooseneck kettle in brushed steel for slow and even pouring.</p></main></body></html>`;
  web.html = page(was, '$80.00', 'out of stock');
  const found = findItemCandidates(web.html);
  const item = { nameId: found.names.find((n) => n.text === 'Kettle')!.id, priceId: found.prices[0]!.id };
  const body = { name: 'Kettle', url: 'https://example.com/p', userIntent: 'Alert me when the kettle is back in stock', checkFrequency: 'manual', item };
  const preview = (await request.post('/api/preview').send(body).expect(200)).body;
  const made = await request.post('/api/monitors').send({ ...body, sectionHeading: preview.sections?.find((s: { heading: string }) => s.heading === 'Availability')?.heading }).expect(201);
  web.html = page(now, was === now ? '$80.00' : '$45.00', 'in stock');
  const out = (await request.post(`/api/monitors/${made.body.id}/check`).expect(200)).body;
  const titles: string[] = (await request.get('/api/notifications')).body.map((n: { title: string }) => n.title);
  expect(out.alertsCreated).toBe(1);
  expect(titles.some((t) => /stock|available/i.test(t))).toBe(true);
  expect(Boolean(out.monitor.item.problem)).toBe(was !== now);
});
