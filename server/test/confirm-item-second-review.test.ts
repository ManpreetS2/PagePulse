/** Three findings from a second review: speed on huge pages, listing cards, and alert titles. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import supertest from 'supertest';
import { runCase } from './helpers/runCase.js';

process.env.PAGEPULSE_DB = ':memory:';
process.env.NODE_ENV = 'test';
const web = vi.hoisted(() => ({ html: '' }));
vi.mock('../src/lib/fetcher.js', () => ({
  fetchPage: async (url: string) => ({ status: 'ok', httpStatus: 200, html: web.html, finalUrl: url, details: 'Fetched.' })
}));
const { createApp } = await import('../src/app.js');
const { closeDb, getDb } = await import('../src/db.js');
const { confirmItem, findItemCandidates, readItem } = await import('../src/lib/item.js');

beforeEach(() => closeDb());

const doc = (body: string) => `<!doctype html><html><head><title>Northfield</title></head><body><main>${body}</main></body></html>`;

describe('huge pages', () => {
  it('confirms and reads among 80,000 sibling elements without blocking', () => {
    const html = `<div><h3>Kettle</h3>${'<p>word</p>'.repeat(80_000)}</div><p>$5.00</p>`;
    const small = '<div><h3>Kettle</h3></div><p>$5.00</p>';
    const pick = (page: string) => {
      const found = findItemCandidates(page);
      return { nameId: found.names.find((n) => n.text === 'Kettle')!.id, priceId: found.prices[0]!.id };
    };
    const saved = confirmItem(small, pick(small));
    const choice = pick(html);
    const start = Date.now();
    expect(() => confirmItem(html, choice)).toThrow(/too much text/);
    expect(readItem(html, saved).ok).toBe(false);
    expect(Date.now() - start).toBeLessThan(3000);
  }, 60_000);

  it('over the element limit: 422 on create and confirm, needs a look on a check', async () => {
    const request = supertest(createApp());
    const ok = doc('<h1>Kettle</h1><p class="price">$5.00</p>');
    const huge = doc(`<h1>Kettle</h1><p class="price">$5.00</p>${'<i></i>'.repeat(160_000)}<p>Some readable text about the kettle.</p>`);
    const body = { name: 'K', url: 'https://example.com/p', userIntent: 'price changes', checkFrequency: 'manual' };
    web.html = ok;
    const found = findItemCandidates(ok);
    const item = { nameId: found.names[0]!.id, priceId: found.prices[0]!.id };
    const made = await request.post('/api/monitors').send({ ...body, item }).expect(201);
    web.html = huge;
    const create = await request.post('/api/monitors').send({ ...body, item });
    expect(create.status).toBe(422);
    expect(create.body.error.message).toMatch(/too many elements/);
    const confirm = await request.post(`/api/monitors/${made.body.id}/item`).send(item);
    expect(confirm.status).toBe(422);
    expect(getDb().prepare('SELECT COUNT(*) AS c FROM monitors').get()).toEqual({ c: 1 });
    const checked = await request.post(`/api/monitors/${made.body.id}/check`).expect(200);
    expect(checked.body.monitor.item.problem).toBeTruthy();
  }, 120_000);
});

const card = (name: string, img: string, href: string, price: string) =>
  `<li class="card"><a href="${href}"><img src="${img}" alt=""></a><h3>${name}</h3><p class="price">${price}</p></li>`;
const wrapped = (name: string, img: string, href: string, price: string) =>
  `<a class="card" href="${href}"><img src="${img}" alt=""><h3>${name}</h3><p class="price">${price}</p></a>`;
const tee = card('Classic Tee', '/i/blue.jpg', '/p/tee-blue', '$25.00');
const sock = card('Crew Sock', '/i/s.jpg', '/p/sock', '$8.00');
const list = (...cards: string[]) => doc(`<ul>${cards.join('')}</ul>`);
const hiddenLink = (href: string, price: string) =>
  `<li><a href="${href}" aria-hidden="true"><img src="/i/x.jpg" alt=""></a><div><h3>Classic Tee</h3><p>${price}</p></div></li>`;

describe('a same-named product in a listing card does not alert', () => {
  it.each([
    ['colourway card removed', list(tee, card('Classic Tee', '/i/red.jpg', '/p/tee-red', '$18.00')), list(card('Classic Tee', '/i/red.jpg', '/p/tee-red', '$18.00'), sock), 0],
    ['another takes its slot', list(tee, sock), list(card('Classic Tee', '/p/kids.jpg', '/p/tee-kids', '$12.00'), sock), 0],
    [
      'whole card is a link',
      doc(`<div>${wrapped('Classic Tee', '/i/blue.jpg', '/p/tee-blue', '$25.00')}${wrapped('Socks', '/i/s.jpg', '/p/s', '$8.00')}</div>`),
      doc(`<div>${wrapped('Classic Tee', '/i/kids.jpg', '/p/tee-kids', '$12.00')}${wrapped('Socks', '/i/s.jpg', '/p/s', '$8.00')}</div>`),
      0
    ],
    ['picture link above a card body', list(hiddenLink('/p/blue', '$25.00'), sock), list(hiddenLink('/p/kids', '$12.00'), sock), 0]
  ])('%s', async (_label, before, after) => {
    const result = await runCase(supertest(createApp()), web, { before, after, name: 'Classic Tee', price: '$25.00' });
    // Two same-named cards are already turned down when confirming.
    expect(['look', 'refused']).toContain(result);
  });

  it('the same card with a lower price still alerts, also after moving', async () => {
    const after = list(sock, card('Classic Tee', '/i/blue.jpg?v=2', '/p/tee-blue', '$19.00'));
    const result = await runCase(supertest(createApp()), web, { before: list(tee, sock), after, name: 'Classic Tee', price: '$25.00' });
    expect(result).toBe('alert');
  });
});

describe('another number on a confirmed monitor', () => {
  const page = (offer: string, price = '$89.00') =>
    doc(`<div class="product"><h1>Fjord Wool Blanket</h1><p class="price">${price}</p><div><h2>Offers and price</h2><p>${offer}</p></div></div>`);

  it.each([
    ['delivery fee', 'Delivery fee: 9.95', 'Delivery fee: 4.95'],
    ['points', 'Earn 90 points', 'Earn 45 points'],
    ['percent', 'Members save 20%', 'Members save 10%']
  ])('%s is reported, titled as another change and not the item price', async (_label, a, b) => {
    const request = supertest(createApp());
    web.html = page(a);
    const found = findItemCandidates(web.html);
    const item = { nameId: found.names[0]!.id, priceId: found.prices[0]!.id };
    const body = { name: 'Blanket', url: 'https://example.com/p', userIntent: 'Alert me if the price drops', checkFrequency: 'manual', item };
    const made = await request.post('/api/monitors').send(body).expect(201);
    web.html = page(b);
    await request.post(`/api/monitors/${made.body.id}/check`).expect(200);
    const titles: string[] = (await request.get('/api/notifications')).body.map((n: { title: string }) => n.title);
    expect(titles.length).toBeGreaterThan(0);
    for (const title of titles) expect(title).toMatch(/^Blanket: another change on the page, not your item’s price/);
  });
});
