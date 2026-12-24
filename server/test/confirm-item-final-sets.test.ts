/**
 * Two sets of pages to measure the rule in itemSurroundings.ts. The first was
 * run once (22 of 30 real drops alerted, 21 of 24 traps were held back) and
 * then used to narrow the rule. The second was written after that, and the
 * rule was not changed again. MISSED and HELD list what is still wrong.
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

const N = 'Corrie 40 Backpack';
/** `side` sits below the buy box, `above` before the title, `low` in a later section. */
const pg = (price: string, side = '', above = '', low = '') =>
  `<html><head><title>${N} | Ridgeway</title></head><body><header><a href="/">Ridgeway</a></header><main>${above}<article><h1>${N}</h1>` +
  `<div class="purchase"><span class="price">${price}</span><button>Add to bag</button></div>${side}</article>` +
  `<section><h2>Description</h2><p>A forty litre pack with a stiff back panel, wide hip belt and rain cover for long days on the hill.</p></section>${low}</main></body></html>`;
const opts = (tag: string, attr: string, on: number, all: string[], cls = '') =>
  `<div class="${cls}">${all.map((x, i) => `<${tag}${i === on ? ` ${attr}` : ''}>${x}</${tag}>`).join('')}</div>`;
const sel = (name: string, on: number, all: string[]) => `<select name="${name}">${all.map((x, i) => `<option${i === on ? ' selected' : ''}>${x}</option>`).join('')}</select>`;
const buy = (code: string) => `<form><input type="hidden" name="product_id" value="${code}"><button>Add to bag</button></form>`;
type T = [label: string, before: string[], after: string[]];

const drops: T[] = [
  ['store picker moves', [sel('store', 0, ['Leeds', 'York'])], [sel('store', 1, ['Leeds', 'York'])]],
  ['photo/video tabs', [opts('button', 'aria-pressed="true"', 0, ['Photos', 'Video'])], [opts('button', 'aria-pressed="true"', 1, ['Photos', 'Video'])]],
  ['quantity preselected', [sel('qty', 0, ['1', '2', '3'])], [sel('qty', 1, ['1', '2', '3'])]],
  ['language switch', ['', opts('a', 'class="active"', 0, ['English', 'Deutsch'])], ['', opts('a', 'class="active"', 1, ['English', 'Deutsch'])]],
  ['donation frequency', ['', '', `<h2>Support mountain rescue</h2>${opts('button', 'aria-pressed="true"', 0, ['Monthly', 'Annually'])}`], ['', '', `<h2>Support mountain rescue</h2>${opts('button', 'aria-pressed="true"', 1, ['Monthly', 'Annually'])}`]],
  ['fit feedback bar', [`<p>How it fits</p>${opts('li', 'class="active"', 0, ['Small', 'True to size', 'Large'])}`], [`<p>How it fits</p>${opts('li', 'class="active"', 2, ['Small', 'True to size', 'Large'])}`]],
  ['gift bag size', [`<p>Gift bag</p>${sel('bag', 0, ['Small', 'Large'])}`], [`<p>Gift bag</p>${sel('bag', 1, ['Small', 'Large'])}`]],
  ['size list gains stock notes', [opts('li', 'class="on"', 0, ['M', 'L'])], [opts('li', 'class="on"', 0, ['M - low stock', 'L'])]],
  ['size line gains a delivery note', ['<p>Size: Medium</p>'], ['<p>Size: Medium, ships tomorrow</p>']],
  ['colour line reworded', ['<p>Colour: Slate</p>'], ['<p>Colour: Slate Grey</p>']],
  ['colour line renamed', ['<p>Colour: Grey</p>'], ['<p>Colour: Graphite</p>']],
  ['pack size of a side item', [`<p>Add dry bags</p>${sel('addon', 0, ['Single', 'Pack of 3'])}`], [`<p>Add dry bags</p>${sel('addon', 1, ['Single', 'Pack of 3'])}`]],
  ['strap replaced', [''], ['<p>The old strap was replaced by a wider one.</p>']],
  ['predecessor replaced', [''], ['<p>The Corrie 35 has been replaced by the Corrie 40.</p>']],
  ['courier replaced', [''], ['<p>Replaced by DPD: our old courier service.</p>']],
  ['being replaced soon', [''], ['<p>This model is being replaced by the Corrie 45 in spring.</p>']],
  ['cleared because replaced', [''], ['<p>This model has been replaced by the Corrie 45, so the last ones are cheaper.</p>']],
  ['open box deal link', [''], ['<ul><li>New</li><li>Open box</li></ul>']],
  ['refurbished programme', [''], ['<p>Refurbished packs are in our outlet</p>']],
  ['used sold too', [''], ['<p>Used and refurbished also available</p>']],
  ['VAT note for businesses', [''], ['<p>Business customers can reclaim VAT</p>']],
  ['duty note', [''], ['<p>Excluding delivery to islands</p>']],
  ['per month finance', [''], ['<p>Finance available per month</p>']],
  ['limit per customer', [''], ['<p>Per customer limit of two</p>']],
  ['hire service mentioned', [''], ['<p>Hire also available in store</p>']],
  ['campaign id in form', ['<form><input type="hidden" name="campaign" value="A1"><button>Add to bag</button></form>'], ['<form><input type="hidden" name="campaign" value="B2"><button>Add to bag</button></form>']],
  ['price list id changes with the sale', ['<form><input type="hidden" name="variant_id" value="901-full"><button>Add to bag</button></form>'], ['<form><input type="hidden" name="variant_id" value="901-sale"><button>Add to bag</button></form>']],
  ['code of the featured pack above', ['', `<div class="feature"><p>Pack of the week</p>${buy('77')}</div>`], ['', `<div class="feature"><p>Pack of the week</p>${buy('81')}</div>`]],
  ['showing a video', [''], ['<p>Now showing: Packing video</p>']],
  ['members rate', [''], ['<p>Members get free returns for a year</p>']]
];

const traps: T[] = [
  ['size dropdown', [sel('size', 1, ['30 L', '40 L'])], [sel('size', 0, ['30 L', '40 L'])]],
  ['kids version picked', [opts('button', 'aria-pressed="true"', 0, ['Medium', 'Kids small'])], [opts('button', 'aria-pressed="true"', 1, ['Medium', 'Kids small'])]],
  ['colour links', [opts('a', 'class="is-selected"', 0, ['Black', 'Orange'])], [opts('a', 'class="is-selected"', 1, ['Black', 'Orange'])]],
  ['unusual colours with a label', [`<p>Colour</p>${opts('button', 'class="active"', 0, ['Lichen', 'Ember'])}`], [`<p>Colour</p>${opts('button', 'class="active"', 1, ['Lichen', 'Ember'])}`]],
  ['pack of two to single', [sel('pack', 0, ['Pack of 2', 'Single'])], [sel('pack', 1, ['Pack of 2', 'Single'])]],
  ['billing switch low on the page', ['', '', opts('button', 'aria-pressed="true"', 0, ['Yearly', 'Monthly'])], ['', '', opts('button', 'aria-pressed="true"', 1, ['Yearly', 'Monthly'])]],
  ['tax switch', ['', sel('tax', 0, ['Including tax', 'Excluding tax'])], ['', sel('tax', 1, ['Including tax', 'Excluding tax'])]],
  ['buy or rent', [opts('button', 'aria-selected="true"', 0, ['Buy', 'Rent'])], [opts('button', 'aria-selected="true"', 1, ['Buy', 'Rent'])]],
  ['condition picker', [sel('condition', 0, ['New', 'Refurbished - good'])], [sel('condition', 1, ['New', 'Refurbished - good'])]],
  ['condition line', ['<p>Condition: New</p>'], ['<p>Condition: Used - Good</p>']],
  ['refurbished badge', [''], ['', '<p>Refurbished</p>']],
  ['size line', ['<p>Size: 40 L</p>'], ['<p>Size: 25 L</p>']],
  ['pack line', ['<p>Pack size: Pack of 4</p>'], ['<p>Pack size: Single</p>']],
  ['product id in the buy form', [buy('4401')], [buy('5120')]],
  ['visible code', ['<p>SKU: <b itemprop="sku">CR40</b></p>'], ['<p>SKU: <b itemprop="sku">TN20</b></p>']],
  ['replaced notice', [''], ['<p>This product has been replaced by the Tarn 20.</p>']],
  ['superseded, no subject', [''], ['', '<p>Superseded by the Tarn 20 Backpack</p>']],
  ['showing another pack', [''], ['<p>Currently viewing: Tarn Daysack Backpack</p>']],
  ['hire rate', [''], ['<p>Prices are per week.</p>']],
  ['ex tax', [''], ['<p>Price excludes VAT</p>']],
  ['deposit only', [''], ['<p>Deposit only</p>']],
  ['successor shown', [''], ['<p>Meet its successor, the Tarn 20, pictured here.</p>']],
  ['spare part shown', [''], ['<p>This listing is for the rain cover.</p>']],
  ['ex-rental stock', [''], ['<p>Ex-rental stock with signs of wear</p>']]
];

const HELD: string[] = [];
const MISSED = ['product id in the buy form', 'successor shown', 'spare part shown', 'ex-rental stock'];
const run = ([, a, b]: T) => runCase(supertest(createApp()), web, { before: pg('$80.00', ...a), after: pg('$45.00', ...b), name: N, price: '$80.00' });

describe('real drops', () => {
  it.each(drops.filter(([l]) => !HELD.includes(l)))('alerts: %s', async (...t) => expect(await run(t)).toBe('alert'));
  it.each(drops.filter(([l]) => HELD.includes(l)))('KNOWN LIMIT, needs a look: %s', async (...t) => expect(await run(t)).toBe('look'));
});
describe('traps', () => {
  it.each(traps.filter(([l]) => !MISSED.includes(l)))('needs a look: %s', async (...t) => expect(await run(t)).toBe('look'));
  it.each(traps.filter(([l]) => MISSED.includes(l)))('KNOWN LIMIT, still alerts: %s', async (...t) => expect(await run(t)).toBe('alert'));
});
