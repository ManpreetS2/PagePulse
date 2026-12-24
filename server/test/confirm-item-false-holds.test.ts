/**
 * Real price drops that an independent review of the surroundings rule found
 * held back, by cause. Missing a real drop is worse than one extra alert, so
 * every one of these must alert.
 */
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
const { closeDb } = await import('../src/db.js');
beforeEach(() => closeDb());

const N = 'Halden Oak Stool';
const page = (price: string, around = '', above = '') =>
  `<html><head><title>Stools</title></head><body><main>${above}<h1>${N}</h1><div class="buy"><p class="price">${price}</p><button>Buy</button></div>${around}` +
  '<h2>About</h2><p>A solid oak stool with a turned seat and four stretchers, finished by hand with hard wax oil.</p></main></body></html>';
const on = (picked: number, all: string[], cls = '') => `<ul class="${cls}">${all.map((x, i) => `<li${i === picked ? ' class="active"' : ''}>${x}</li>`).join('')}</ul>`;
const tabs = (picked: number, all: string[]) => `<div>${all.map((x, i) => `<button aria-selected="${i === picked}">${x}</button>`).join('')}</div>`;
const radio = (picked: number, name: string, all: string[]) =>
  `<div>${all.map((x, i) => `<label><input type="radio" name="${name}" value="${x}"${i === picked ? ' checked' : ''}>${x}</label>`).join('')}</div>`;
const select = (picked: number, all: string[]) => `<select>${all.map((x, i) => `<option${i === picked ? ' selected' : ''}>${x}</option>`).join('')}</select>`;
const form = (name: string, value: string, button = 'Add to basket') => `<form><input type="hidden" name="${name}" value="${value}"><button>${button}</button></form>`;

const cases: Array<[label: string, before: string, after: string]> = [
  ['opening hours mark today', on(0, ['Monday 9-5', 'Tuesday 9-6', 'Sunday closed']), on(1, ['Monday 9-5', 'Tuesday 9-6', 'Sunday closed'])],
  ['review sort order', select(0, ['Newest', 'Most helpful']), select(1, ['Newest', 'Most helpful'])],
  ['info tabs', tabs(0, ['Details', 'Care']), tabs(1, ['Details', 'Care'])],
  ['testimonials rotate', on(0, ['Sturdy, says Ana', 'Lovely, says Ben']), on(1, ['Sturdy, says Ana', 'Lovely, says Ben'])],
  ['delivery default', radio(0, 'delivery', ['Standard', 'Express']), radio(1, 'delivery', ['Standard', 'Express'])],
  ['parcel size for returns', '<p>Parcel size</p>' + select(0, ['Small', 'Large']), '<p>Parcel size</p>' + select(1, ['Small', 'Large'])],
  ['newsletter frequency', radio(0, 'newsletter', ['Weekly', 'Monthly']), radio(1, 'newsletter', ['Weekly', 'Monthly'])],
  ['reviews filtered by size', `<div class="reviews">${on(0, ['Small', 'Large'])}</div>`, `<div class="reviews">${on(1, ['Small', 'Large'])}</div>`],
  ['colours of a recommended item', `<h3>Goes well with</h3><p>Cushion</p>${on(0, ['Black', 'Red'])}`, `<h3>Goes well with</h3><p>Cushion</p>${on(1, ['Black', 'Red'])}`],
  ['stock count in the size line', '<p>Size: Large (6 left)</p>', '<p>Size: Large (2 left)</p>'],
  ['stock words after the size', '<p>Size: Large - in stock</p>', '<p>Size: Large, only 2 left</p>'],
  ['stock words after the colour', '<p>Colour: Natural</p>', '<p>Colour: Natural only 3 left</p>'],
  ['stock count in the options', on(0, ['Large (6 left)', 'Small (4 left)']), on(0, ['Large (2 left)', 'Small (sold out)'])],
  ['packaging was replaced', '', '<p>Plastic wrap has been replaced by recycled paper.</p>'],
  ['packaging, no subject', '', '<p>Replaced by recycled paper wrapping</p>'],
  ['phone line was replaced', '', '<p>Our phone line is now replaced by live chat.</p>'],
  ['an older model was replaced by this one', '', '<p>The 2019 model has been replaced by this one.</p>'],
  ['a part of this item was replaced', '', '<p>The screws in this model were poor and the old kit was replaced by brass ones.</p>'],
  ['side offer: open box', '', '<p>Open box: 2 available</p>'],
  ['side offer: used count', '', '<p>Used (3 available)</p>'],
  ['side offer: link to used', '', '<p><a href="/used">Used</a></p>'],
  ['size written without a space', '<p>Size: 2 L</p>', '<p>Size: 2l</p>'],
  ['size with other punctuation', '<p>Size: X-Large</p>', '<p>Size: XLarge.</p>'],
  ['code written another way', '<p>SKU: <b itemprop="sku">HO-7 </b></p>', '<p>SKU: <b itemprop="sku">ho7</b></p>'],
  ['this model was replaced, so it is cheaper', '', '<p>This model has been replaced by the Halden II</p>'],
  ['delivery selected', '<p>Selected: Click and collect</p>', '<p>Selected: Standard delivery</p>'],
  ['showing reviews', '', '<p>Now showing: Newest reviews</p>'],
  ['hidden product value holds the price', form('product', 'stool|80.00'), form('product', 'stool|45.00')],
  ['hidden product code holds the price', form('product_code', 'stool-80.00'), form('product_code', 'stool-45.00')],
  ['code of a recommended item', `<div><p>Felt pads</p>${form('sku', 'FP-1', 'Add')}</div>`, `<div><p>Wax tin</p>${form('sku', 'WT-2', 'Add')}</div>`],
  ['visible code of a recommended item', '<p>Felt pads, code <span itemprop="sku">FP-1</span></p>', '<p>Wax tin, code <span itemprop="sku">WT-2</span></p>']
];

const check = async (request: ReturnType<typeof supertest>, id: number, html: string) => {
  web.html = html;
  const out = (await request.post(`/api/monitors/${id}/check`).expect(200)).body;
  const titles: string[] = (await request.get('/api/notifications')).body.map((n: { title: string }) => n.title);
  return { out, titles };
};
async function watch(request: ReturnType<typeof supertest>, html: string): Promise<number> {
  web.html = html;
  const items = (await request.post('/api/preview').send({ url: 'https://example.com/p', userIntent: 'price changes' }).expect(200)).body.items;
  const item = { nameId: items.names.find((n: { text: string }) => n.text === N).id, priceId: items.prices.find((p: { text: string }) => p.text === '$80.00').id };
  const made = await request
    .post('/api/monitors')
    .send({ name: 'Item', url: 'https://example.com/p', userIntent: 'price changes', checkFrequency: 'manual', item })
    .expect(201);
  return made.body.id;
}

describe('a real drop is not held back', () => {
  it.each(cases)('%s', async (_label, a, b) => {
    const c = { before: page('$80.00', a), after: page('$45.00', b), name: N, price: '$80.00' };
    expect(await runCase(supertest(createApp()), web, c)).toBe('alert');
  });
});

describe('a further drop is never silent', () => {
  const size = (x: string) => `<p>Size: ${x}</p>`;
  it('while a sign beside the item holds the price back, every new number is told', async () => {
    const request = supertest(createApp());
    const id = await watch(request, page('$80.00', size('Large')));
    const looks = async (price: string) => (await check(request, id, page(price, size('Small')))).titles.filter((t) => t.startsWith('Needs a look')).length;
    expect(await looks('$45.00')).toBe(1);
    expect(await looks('$45.00')).toBe(1);
    expect(await looks('$40.00')).toBe(2);
    expect(await looks('$35.00')).toBe(3);
  });

  it('also when the text beside the price itself changed', async () => {
    const request = supertest(createApp());
    const id = await watch(request, page('$80.00'));
    const looks = async (price: string) => (await check(request, id, page(`Now ${price}`))).titles.filter((t) => t.startsWith('Needs a look')).length;
    expect(await looks('$45.00')).toBe(1);
    expect(await looks('$45.00')).toBe(1);
    expect(await looks('$40.00')).toBe(2);
  });

  it('a sign that appeared while the price stayed the same does not hold back a later drop', async () => {
    const request = supertest(createApp());
    const id = await watch(request, page('$80.00', size('Large')));
    expect((await check(request, id, page('$80.00', size('Small')))).out.monitor.item.problem).toBeNull();
    expect((await check(request, id, page('$45.00', size('Small')))).titles).toContain('Item: decreased ($80.00 → $45.00)');
  });
});
