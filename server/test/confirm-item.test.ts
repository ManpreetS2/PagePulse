/**
 * "Confirm item and price": every case creates a monitor through the API with a
 * confirmed item, changes the page, and checks it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import supertest from 'supertest';
import { extraDrops, extraSwaps, page, scenarios, type O } from './helpers/productPages.js';

process.env.PAGEPULSE_DB = ':memory:';
process.env.NODE_ENV = 'test';

const web = vi.hoisted(() => ({ html: '' }));
vi.mock('../src/lib/fetcher.js', () => ({
  fetchPage: async (url: string) => ({ status: 'ok', httpStatus: 200, html: web.html, finalUrl: url, details: 'Fetched.' })
}));

const { createApp } = await import('../src/app.js');
const { closeDb } = await import('../src/db.js');

let request: ReturnType<typeof supertest>;
beforeEach(() => {
  closeDb();
  request = supertest(createApp());
});

const URL = 'https://example.com/p';
const INTENT = 'Alert me if the price changes';

/** Create a monitor as the wizard does, confirming the given name and price. */
async function confirmed(html: string, name: string, price: string, intent = INTENT): Promise<number> {
  web.html = html;
  const preview = (await request.post('/api/preview').send({ url: URL, userIntent: intent }).expect(200)).body;
  const pickedName = preview.items.names.find((c: { text: string }) => c.text === name);
  const pickedPrice = preview.items.prices.find((c: { text: string }) => c.text === price);
  expect(pickedName, `name "${name}" offered`).toBeTruthy();
  expect(pickedPrice, `price "${price}" offered`).toBeTruthy();
  const made = await request
    .post('/api/monitors')
    .send({ name: 'Item', url: URL, userIntent: intent, checkFrequency: 'manual', item: { nameId: pickedName.id, priceId: pickedPrice.id } });
  expect(made.body.error).toBeUndefined();
  return made.body.id;
}

async function check(id: number, html: string) {
  web.html = html;
  const res = await request.post(`/api/monitors/${id}/check`).expect(200);
  const titles: string[] = (await request.get('/api/notifications').expect(200)).body.map((n: { title: string }) => n.title);
  return { ...res.body, titles };
}

const H1 = 'Acme Pour-Over Kettle';

describe('real price drops alert', () => {
  const drops = [
    ...scenarios.filter((s) => s.kind === 'drop').map((s) => [s.id, s.before, s.after] as const),
    ...extraDrops.map(([id, a, b]) => [id, { price: '$59.00', ...a }, { price: '$49.00', ...b }] as const)
  ];
  it.each(drops)('%s', async (_id, before: O, after: O) => {
    const old = String(before.price);
    const now = old.replace('59', '49');
    const id = await confirmed(page(before), H1, old);
    const out = await check(id, page(after));
    expect(out.monitor.item).toEqual({ name: H1, price: now, problem: null });
    expect(out.titles).toContain(`Item: decreased (${old} → ${now})`);
    expect(out.alertsCreated).toBeGreaterThan(0);
  });
});

/* Each swap with the name a person would pick for that page. */
const swapNames: Record<string, string> = {
  'SWAP: product swapped under same h1/title': 'Model A',
  'SWAP: variant picked via class="on"': '1 L',
  'SWAP: variant in data-attr': H1,
  'plain div name above the price heading': 'Model A',
  'name only in title, h1 generic': 'Kettle A',
  'image without alt': H1,
  'link address only': H1,
  'name reads like a notice': 'Delivery Van Toy',
  'name in a button': 'Model A',
  'variant by custom class': '1 L',
  'name is only digits': '5000',
  'name made of price words': 'Special',
  'name in aside': 'Model A',
  'name below the price under a new heading': 'Model A'
};
const swaps = [
  ...scenarios.filter((s) => s.kind === 'swap').map((s) => [s.id, s.before, s.after] as const),
  ...extraSwaps.map(([id, a, b]) => [id, { price: '$59.00', ...a }, { price: '$19.00', ...b }] as const)
];
/*
 * Known limit: the page shows the same name for the old and new product (only a
 * picture, a link address or a hidden attribute differs), so there is nothing in
 * the confirmed name to compare. These still alert.
 */
const SAME_NAME = ['SWAP: variant in data-attr', 'image without alt', 'link address only'];

describe('a swapped product does not alert', () => {
  it.each(swaps.filter(([id]) => !SAME_NAME.includes(id)))('%s', async (name, before: O, after: O) => {
    const id = await confirmed(page(before), swapNames[name]!, String(before.price ?? '$59.00'));
    const out = await check(id, page(after));
    expect(out.alertsCreated).toBe(0);
    expect(out.monitor.item.problem).toBeTruthy();
    expect(out.monitor.health.label).toBe('Needs a look');
  });

  /* A size or colour picker marked only by a class: caught when the user
     confirms the chosen option, not when they confirm the product heading. */
  it.each(swaps.filter(([id]) => ['SWAP: variant picked via class="on"', 'variant by custom class'].includes(id)))(
    'KNOWN LIMIT, still alerts with the product heading confirmed: %s',
    async (_name, before: O, after: O) => {
      const id = await confirmed(page(before), H1, String(before.price ?? '$59.00'));
      expect((await check(id, page(after))).alertsCreated).toBe(1);
    }
  );

  it.each(swaps.filter(([id]) => SAME_NAME.includes(id)))('KNOWN LIMIT, still alerts: %s', async (name, before: O, after: O) => {
    const id = await confirmed(page(before), swapNames[name]!, String(before.price ?? '$59.00'));
    expect((await check(id, page(after))).alertsCreated).toBe(1);
  });
});
