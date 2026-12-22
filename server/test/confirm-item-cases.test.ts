/**
 * Confirmed item: the doubtful cases, the API around them, checks racing with
 * pause/delete/edit/confirm, and hostile pages.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import supertest from 'supertest';

process.env.PAGEPULSE_DB = ':memory:';
process.env.NODE_ENV = 'test';

const web = vi.hoisted(() => ({ html: '', gate: null as Promise<void> | null, started: null as (() => void) | null }));
vi.mock('../src/lib/fetcher.js', () => ({
  fetchPage: async (url: string) => {
    const html = web.html;
    web.started?.();
    if (web.gate) await web.gate;
    return { status: 'ok', httpStatus: 200, html, finalUrl: url, details: 'Fetched.' };
  }
}));

const { createApp } = await import('../src/app.js');
const { closeDb, getDb } = await import('../src/db.js');
const { findItemCandidates, confirmItem, readItem } = await import('../src/lib/item.js');

let request: ReturnType<typeof supertest>;
beforeEach(() => {
  closeDb();
  request = supertest(createApp());
  web.gate = null;
  web.started = null;
});
afterEach(() => closeDb());

const URL = 'https://example.com/p';
const FILLER = '<h2>About</h2><p>A long enough description of the shop and what it sells, so the page reads as an article.</p>';
const doc = (body: string, title = 'Shop') => `<html><head><title>${title}</title></head><body><main>${body}</main></body></html>`;

function choose(html: string, name: string, price: string, nth = 0) {
  const found = findItemCandidates(html);
  const n = found.names.filter((c) => c.text === name)[nth];
  const p = found.prices.filter((c) => c.text === price)[0];
  expect(n, `name ${name}`).toBeTruthy();
  expect(p, `price ${price}`).toBeTruthy();
  return { nameId: n!.id, priceId: p!.id };
}
/** Confirm on `before`, then read `after`. */
function reread(before: string, after: string, name = 'Blue Kettle', price = '$59.00') {
  return readItem(after, confirmItem(before, choose(before, name, price)));
}

const kettle = (price: string, name = 'Blue Kettle') => doc(`<h1>${name}</h1><p class="price">${price}</p>${FILLER}`);
const card = (name: string, price: string) => `<li class="card"><h3>${name}</h3><span class="price">${price}</span></li>`;
const list = (...cards: string[]) => doc(`<h2>Kettles</h2><ul class="grid">${cards.join('')}</ul>${FILLER}`);

describe('doubtful pages', () => {
  it('a lone price on its own line is read', () => {
    expect(reread(kettle('$59.00'), kettle('$49.00'))).toEqual({ ok: true, price: { currency: '$', amount: 49, text: '$49.00' } });
  });

  it.each([
    ['another currency', kettle('€49.00'), /currency/],
    ['a currency code added', kettle('$49.00 AUD'), /currency/],
    ['no price', kettle('Sold out'), /cannot find the price/],
    ['the price element gone', doc(`<h1>Blue Kettle</h1>${FILLER}`), /cannot find the price/],
    ['the name gone', kettle('$49.00', 'Red Kettle'), /no longer on the page/],
    ['the name reworded', kettle('$49.00', 'Blue Kettle (2nd gen)'), /no longer on the page/],
    ['a range', kettle('$39.00 – $49.00'), /price/],
    ['another price added next to the unchanged one', doc(`<h1>Blue Kettle</h1><div><p class="price">$59.00</p><p class="sale">$39.00</p></div>${FILLER}`), /./]
  ])('needs a look: %s', (_what, after, why) => {
    const out = reread(kettle('$59.00'), after);
    expect(out.ok).toBe(false);
    expect(!out.ok && out.problem).toMatch(why);
  });

  it('sale and old price side by side: the confirmed element decides', () => {
    const page = (old: string, sale: string) =>
      doc(`<h1>Blue Kettle</h1><div><span class="was">${old}</span> <span class="now">${sale}</span></div>${FILLER}`);
    expect(reread(page('$69.00', '$59.00'), page('$69.00', '$49.00'))).toMatchObject({ ok: true, price: { amount: 49 } });
  });

  it('a new sale price beside the old one in an unchanged element is not ignored', () => {
    const before = doc(`<h1>Blue Kettle</h1><div class="buy"><span class="price">$59.00</span></div>${FILLER}`);
    const after = doc(`<h1>Blue Kettle</h1><div class="buy"><span class="price">$59.00</span> <span class="deal">$39.00</span></div>${FILLER}`);
    expect(reread(before, after).ok).toBe(false);
  });

  it('a struck-through old price is never read as the price', () => {
    const after = doc(`<h1>Blue Kettle</h1><p class="price"><del>$59.00</del></p>${FILLER}`);
    expect(reread(kettle('$59.00'), after).ok).toBe(false);
  });

  it('two items with the same name cannot be confirmed when nothing tells them apart', () => {
    const page = list(card('Blue Kettle', '$59.00'), card('Blue Kettle', '$35.00'));
    expect(() => confirmItem(page, choose(page, 'Blue Kettle', '$59.00'))).toThrow(/could not tell/);
  });

  it('a second item with the same name appearing later needs a look', () => {
    const out = reread(list(card('Blue Kettle', '$59.00')), list(card('Blue Kettle', '$35.00'), card('Blue Kettle', '$59.00')));
    expect(!out.ok && out.problem).toMatch(/more than one/);
  });

  it('follows an item that moves within its list, not its old position', () => {
    const before = list(card('Blue Kettle', '$59.00'), card('Green Mug', '$14.00'));
    const after = list(card('Green Mug', '$9.00'), card('Blue Kettle', '$49.00'));
    expect(reread(before, after)).toMatchObject({ ok: true, price: { amount: 49 } });
  });

  it('does not take the neighbouring card when the item is removed', () => {
    const before = list(card('Blue Kettle', '$59.00'), card('Green Mug', '$14.00'));
    expect(reread(before, list(card('Green Mug', '$14.00'))).ok).toBe(false);
  });

  it('a page that moves the item to another section needs a look', () => {
    const before = doc(`<h2>Offers</h2><div class="a"><h3>Blue Kettle</h3><span class="price">$59.00</span></div>${FILLER}`);
    const after = doc(`<h2>Clearance</h2><section><div class="b"><h3>Blue Kettle</h3><span class="price">$49.00</span></div></section>${FILLER}`);
    expect(reread(before, after).ok).toBe(false);
  });

  it('does not price the old item from a lookalike block once another product has its place', () => {
    const block = (cls: string, name: string, price: string) =>
      `<div class="${cls}"><h3>${name}</h3><span class="price">${price}</span></div>`;
    const before = doc(`${block('product', 'Blue Kettle', '$59.00')}<h2>Also bought</h2>${block('rec', 'Mug', '$14.00')}`);
    const after = doc(`${block('product', 'Red Kettle', '$19.00')}<h2>Also bought</h2>${block('rec', 'Blue Kettle', '$45.00')}`);
    expect(reread(before, after).ok).toBe(false);
  });

  it('does not take another unmarked price when the confirmed one disappears', () => {
    const page = (first: string) => doc(`<h1>Blue Kettle</h1><div>${first}</div><div><span>$5.00</span></div>${FILLER}`);
    expect(reread(page('<span>$59.00</span>'), page('<em>Sold out</em>')).ok).toBe(false);
  });

  it('a monthly price is not the price', () => {
    expect(reread(kettle('$59.00'), kettle('$5.00/month')).ok).toBe(false);
  });

  it.each([
    ['$1,299.00', 1299],
    ['1.299,00 €', 1299],
    ['£1299', 1299],
    ['$59<sup>95</sup>', 59.95]
  ])('reads %s', (price, amount) => {
    const found = findItemCandidates(kettle(price));
    const item = confirmItem(kettle(price), { nameId: found.names[0]!.id, priceId: found.prices[0]!.id });
    expect(JSON.parse(item.itemPrice).amount).toBe(amount);
  });
});

async function monitor(html = kettle('$59.00'), intent = 'Alert me if the price changes', confirm = true): Promise<number> {
  web.html = html;
  const body = { name: 'K', url: URL, userIntent: intent, checkFrequency: 'manual' };
  const res = await request.post('/api/monitors').send(confirm ? { ...body, item: choose(html, 'Blue Kettle', '$59.00') } : body).expect(201);
  return res.body.id;
}
const check = async (id: number, html: string) => {
  web.html = html;
  return (await request.post(`/api/monitors/${id}/check`).expect(200)).body;
};
const notes = async () => (await request.get('/api/notifications')).body.map((n: { title: string }) => n.title);

describe('monitor behaviour', () => {
  it('needs a look: no price alert, told once, keeps the last price, and can be confirmed again', async () => {
    const id = await monitor();
    const renamed = kettle('$19.00', 'Red Kettle');
    const first = await check(id, renamed);
    await check(id, renamed);
    expect(first.alertsCreated).toBe(0);
    expect(first.status).toBe('uncertain');
    expect(first.monitor.item).toMatchObject({ name: 'Blue Kettle', price: '$59.00' });
    expect(first.monitor.health.label).toBe('Needs a look');
    expect((await notes()).filter((t: string) => t.startsWith('Needs a look'))).toEqual(['Needs a look: K']);

    const found = (await request.post(`/api/monitors/${id}/item/candidates`).expect(200)).body;
    const again = await request
      .post(`/api/monitors/${id}/item`)
      .send({ nameId: found.names[0].id, priceId: found.prices[0].id })
      .expect(200);
    expect(again.body.item).toEqual({ name: 'Red Kettle', price: '$19.00', problem: null });
    expect(again.body.status).toBe('healthy');
    expect((await check(id, kettle('$9.00', 'Red Kettle'))).alertsCreated).toBe(1);
  });

  it('clears by itself when the same item is back, and compares with the last confirmed price', async () => {
    const id = await monitor();
    await check(id, kettle('Sold out'));
    const back = await check(id, kettle('$49.00'));
    expect(back.monitor.item.problem).toBeNull();
    expect(back.alertsCreated).toBe(1);
  });

  it('an item outside the watched text is still checked', async () => {
    const page = (price: string) => doc(`<h1>Blue Kettle</h1><div class="price">${price}</div>${FILLER}`);
    const id = await monitor(page('$59.00'));
    const out = await check(id, page('$49.00'));
    expect(out.alertsCreated).toBe(1);
    expect(out.status).toBe('changed');
  });

  it('respects the direction asked for', async () => {
    const id = await monitor(kettle('$59.00'), 'Alert me if the price drops');
    const up = await check(id, kettle('$69.00'));
    expect(up.alertsCreated).toBe(0);
    expect(up.monitor.item.price).toBe('$69.00');
    expect((await check(id, kettle('$49.00'))).alertsCreated).toBe(1);
  });

  it('still reports other changes, but not other prices', async () => {
    const page = (other: string, date: string) =>
      doc(`<h1>Blue Kettle</h1><p class="price">$59.00</p><p>Gift wrap costs ${other} extra.</p><p>The order deadline is ${date}.</p>`);
    const id = await monitor(page('$4', 'December 1, 2026'), 'Tell me about any change to the order deadline or price');
    expect((await check(id, page('$6', 'December 1, 2026'))).alertsCreated).toBe(0);
    const moved = await check(id, page('$6', 'December 9, 2026'));
    expect(moved.alertsCreated).toBe(1);
    expect((await notes())[0]).toContain('moved later');
  });

  it('a monitor without a confirmed item behaves as before', async () => {
    const page = (price: string) => doc(`<h1>Blue Kettle</h1><p>Price: ${price}</p>${FILLER}`);
    web.html = page('$59.00');
    const made = await request
      .post('/api/monitors')
      .send({ name: 'K', url: URL, userIntent: 'Alert me if the price changes', checkFrequency: 'manual' })
      .expect(201);
    expect(made.body.item).toBeNull();
    const out = await check(made.body.id, page('$49.00'));
    expect(out.alertsCreated).toBe(1);
    expect(out.monitor.item).toBeNull();
  });

  it('confirms on an existing monitor, and forgets the item on request', async () => {
    const id = await monitor(kettle('$59.00'), 'Alert me if the price changes', false);
    await request.post(`/api/monitors/${id}/item`).send(choose(web.html, 'Blue Kettle', '$59.00')).expect(200);
    const gone = await request.delete(`/api/monitors/${id}/item`).expect(200);
    expect(gone.body.item).toBeNull();
    expect(getDb().prepare('SELECT itemName, itemNameLocator, itemPriceLocator, itemPrice, itemProblem FROM monitors').get()).toEqual({
      itemName: null, itemNameLocator: null, itemPriceLocator: null, itemPrice: null, itemProblem: null
    });
  });

  it('rejects a stale or unreliable choice without creating or changing anything', async () => {
    web.html = kettle('$59.00');
    const bad = { nameId: 'nope', priceId: 'nope' };
    const body = { name: 'K', url: URL, userIntent: 'price', checkFrequency: 'manual' };
    await request.post('/api/monitors').send({ ...body, item: bad }).expect(422);
    expect(getDb().prepare('SELECT COUNT(*) AS c FROM monitors').get()).toEqual({ c: 0 });
    const id = await monitor();
    await request.post(`/api/monitors/${id}/item`).send(bad).expect(422);
    expect((await request.get(`/api/monitors/${id}`)).body.item.price).toBe('$59.00');
  });

  it('returns page text as plain, capped text', async () => {
    web.html = kettle('$59.00', '&lt;img src=x onerror=alert(1)&gt; <b>Kettle</b>');
    const res = await request.post('/api/preview').send({ url: URL, userIntent: 'price' }).expect(200);
    expect(res.body.items.names[0].text).toBe('<img src=x onerror=alert(1)> Kettle');
    const many = doc(Array.from({ length: 500 }, (_, i) => `<div><b>${'n'.repeat(140)}${i}</b><i>$${i}</i></div>`).join(''));
    const found = findItemCandidates(many);
    expect(found.prices.length).toBeLessThanOrEqual(100);
    expect(found.cut).toBe(true);
    expect(found.names.length).toBeLessThanOrEqual(150);
    for (const c of [...found.names, ...found.prices]) expect(c.context.length + c.text.length).toBeLessThanOrEqual(300);
  });
});

describe('checks racing other requests', () => {
  async function during(id: number, html: string, action: () => Promise<unknown>) {
    let release!: () => void;
    let started!: () => void;
    const inFetch = new Promise<void>((r) => (started = r));
    web.html = html;
    web.gate = new Promise<void>((r) => (release = r));
    web.started = started;
    const running = request.post(`/api/monitors/${id}/check`).then((r) => r);
    await inFetch;
    web.gate = null;
    web.started = null;
    await action();
    release();
    return (await running).body;
  }

  it('pause wins over a needs-a-look result', async () => {
    const id = await monitor();
    const out = await during(id, kettle('Sold out'), () => request.post(`/api/monitors/${id}/pause`).expect(200));
    expect(out.monitor.status).toBe('paused');
    expect(out.monitor.item.problem).toBeTruthy();
  });

  it('delete leaves nothing behind', async () => {
    const id = await monitor();
    await during(id, kettle('$49.00'), () => request.delete(`/api/monitors/${id}`).expect(200));
    for (const table of ['monitors', 'snapshots', 'changes', 'notifications']) {
      expect(getDb().prepare(`SELECT COUNT(*) AS c FROM ${table}`).get()).toEqual({ c: 0 });
    }
  });

  it('an edit is kept', async () => {
    const id = await monitor();
    const out = await during(id, kettle('$49.00'), () =>
      request.patch(`/api/monitors/${id}`).send({ name: 'New name', userIntent: 'Alert me if the price goes up' }).expect(200)
    );
    expect(out.monitor.name).toBe('New name');
    expect(out.alertsCreated).toBe(0);
  });

  it('a page fetched before a new confirmation is not compared with it', async () => {
    const id = await monitor();
    const out = await during(id, kettle('$59.00'), async () => {
      web.html = kettle('$49.00');
      await request.post(`/api/monitors/${id}/item`).send(choose(web.html, 'Blue Kettle', '$49.00')).expect(200);
    });
    expect(out.alertsCreated).toBe(0);
    expect(out.monitor.item).toEqual({ name: 'Blue Kettle', price: '$49.00', problem: null });
  });
});

describe('hostile pages finish quickly', () => {
  const item = confirmItem(kettle('$59.00'), choose(kettle('$59.00'), 'Blue Kettle', '$59.00'));
  const MB3 = 3 * 1024 * 1024;
  const fill = (unit: string) => unit.repeat(Math.floor(MB3 / unit.length));
  it.each([
    ['deep nesting', fill('<div>') + '$5'],
    ['deep inline nesting around a name', fill('<b>') + 'Blue Kettle'],
    ['a long digit run', `<p>$${fill('9')}</p>`],
    ['digits and separators', `<p>$${fill('1,000')}</p>`],
    ['many small elements', fill('<a>$1</a>')],
    ['many prices in many wrappers', fill('<div><h1>Blue Kettle</h1><p class="price">$1</p></div>')],
    ['many unclosed and stray tags', fill('<li><p></span>')],
    ['huge attributes and entities', `<div class="${fill('a ')}">&amp;</div>`],
    ['one huge text', `<main><h1>Blue Kettle</h1>${fill('word $1 ')}</main>`]
  ])('%s', (_what, html) => {
    const start = Date.now();
    try {
      findItemCandidates(html);
    } catch (err) {
      expect((err as Error).name).toBe('PageTooComplexError');
    }
    readItem(html, item);
    expect(Date.now() - start).toBeLessThan(8000);
  });

  it('many unmarked sibling prices', () => {
    const plain = (body: string) => doc(`<h1>Blue Kettle</h1>${body}`);
    const before = plain('<p>$59.00</p>');
    const weak = confirmItem(before, choose(before, 'Blue Kettle', '$59.00'));
    const start = Date.now();
    expect(readItem(plain(fill('<p>$59.00</p>')), weak).ok).toBe(false);
    expect(Date.now() - start).toBeLessThan(8000);
  });
});
