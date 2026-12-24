/**
 * Two sets of pages to measure the rule in itemSurroundings.ts. The first was
 * run once (22 of 30 real drops alerted, 21 of 24 traps were held back) and
 * then used to narrow the rule. The second was written after that and
 * run once too (22 of 26 and 20 of 24). A review then had "replaced by" removed
 * and codes compared without punctuation. MISSED and HELD list what is wrong now.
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
const MISSED = ['replaced notice', 'superseded, no subject', 'product id in the buy form', 'successor shown', 'spare part shown', 'ex-rental stock'];
const run = ([, a, b]: T) => runCase(supertest(createApp()), web, { before: pg('$80.00', ...a), after: pg('$45.00', ...b), name: N, price: '$80.00' });

describe('real drops', () => {
  it.each(drops.filter(([l]) => !HELD.includes(l)))('alerts: %s', async (...t) => expect(await run(t)).toBe('alert'));
  it.each(drops.filter(([l]) => HELD.includes(l)))('KNOWN LIMIT, needs a look: %s', async (...t) => expect(await run(t)).toBe('look'));
});
describe('traps', () => {
  it.each(traps.filter(([l]) => !MISSED.includes(l)))('needs a look: %s', async (...t) => expect(await run(t)).toBe('look'));
  it.each(traps.filter(([l]) => MISSED.includes(l)))('KNOWN LIMIT, still alerts: %s', async (...t) => expect(await run(t)).toBe('alert'));
});

const M = 'Isla Copper Kettle';
/** A different layout: divs, a side column and the price before the button in one box. */
const shop = (price: string, box = '', above = '', side = '', low = '') =>
  `<html><head><title>${M}</title></head><body><div class="top">${above}</div><div class="product"><div class="left"><h1>${M}</h1><div class="cost"><b>${price}</b></div>${box}</div><div class="right">${side}</div></div>` +
  `<div class="info"><h2>More about it</h2><p>A spun copper kettle with a whistle and a riveted handle, made to last for decades on any gas hob.</p></div>${low}</body></html>`;

const drops2: T[] = [
  ['collection slot moves', [opts('button', 'class="selected"', 0, ['Morning', 'Evening'])], [opts('button', 'class="selected"', 1, ['Morning', 'Evening'])]],
  ['country picker', ['', sel('country', 0, ['United Kingdom', 'Ireland'])], ['', sel('country', 1, ['United Kingdom', 'Ireland'])]],
  ['picture thumbnails by colour of light', ['', '', opts('a', 'class="active"', 0, ['Front', 'Handle'])], ['', '', opts('a', 'class="active"', 1, ['Front', 'Handle'])]],
  ['engraving size', [`<p>Engraving letters</p>${opts('li', 'class="active"', 0, ['Small', 'Large'])}`], [`<p>Engraving letters</p>${opts('li', 'class="active"', 1, ['Small', 'Large'])}`]],
  ['ribbon colour', [`<p>Ribbon</p>${sel('ribbon', 0, ['Red', 'Gold'])}`], [`<p>Ribbon</p>${sel('ribbon', 1, ['Red', 'Gold'])}`]],
  ['ribbon colour without a label', [sel('ribbon', 0, ['Red', 'Gold'])], [sel('ribbon', 1, ['Red', 'Gold'])]],
  ['care plan billing', [`<p>Add a care plan</p>${opts('label', 'class="on"', 0, ['Monthly', 'Yearly'])}`], [`<p>Add a care plan</p>${opts('label', 'class="on"', 1, ['Monthly', 'Yearly'])}`]],
  ['question votes', ['', '', '', opts('button', 'aria-pressed="true"', 0, ['Helpful', 'Not helpful'])], ['', '', '', opts('button', 'aria-pressed="true"', 1, ['Helpful', 'Not helpful'])]],
  ['another item by size in a later section', ['', '', '', `<h2>Teapots</h2><p>Glass pot</p>${sel('size', 0, ['1 l', '2 l'])}`], ['', '', '', `<h2>Teapots</h2><p>Glass pot</p>${sel('size', 1, ['1 l', '2 l'])}`]],
  ['another item by size in the side column', ['', '', `<div><b>Glass pot</b>${sel('size', 0, ['1 l', '2 l'])}</div>`], ['', '', `<div><b>Glass pot</b>${sel('size', 1, ['1 l', '2 l'])}</div>`]],
  ['size sells out', ['<p>Size: 2 l</p>'], ['<p>Size: 2 l (last one)</p>']],
  ['size written another way', ['<p>Size: 2 l</p>'], ['<p>Size: 2 litres</p>']],
  ['size corrected with detail', ['<p>Size: Large</p>'], ['<p>Size: Large / 2 l</p>']],
  ['colour wording', ['<p>Colour: Copper</p>'], ['<p>Colour: Bright copper</p>']],
  ['handle replaced under warranty', [''], ['<p>Worn handles are replaced by us for free.</p>']],
  ['whistle was replaced', [''], ['<p>The whistle has been replaced by a louder one.</p>']],
  ['it replaces another', [''], ['<p>The Isla Steel Kettle was replaced by the Isla Copper Kettle.</p>']],
  ['old site replaced', [''], ['', '<p>Our old website has been replaced by this one</p>']],
  ['refurbishing service', [''], ['<p>Refurbished handles in stock</p>']],
  ['refurbished range in side column', [''], ['', '', '<a href="/r">Refurbished</a>']],
  ['tax free day', [''], ['<p>Without tax this weekend: we pay it</p>']],
  ['price held', [''], ['<p>Prices held for a week</p>']],
  ['daily offer', [''], ['<p>Daily offer</p>']],
  ['now showing in store', [''], ['<p>Now showing: Summer kettle displays</p>']],
  ['code format changes', ['<p>SKU: <i itemprop="sku">IK-20</i></p>'], ['<p>SKU: <i itemprop="sku">IK20</i></p>']],
  ['code of a side item', ['', '', '<p>Descaler <i itemprop="sku">DS-1</i></p>'], ['', '', '<p>Tea towel <i itemprop="sku">TT-4</i></p>']]
];
const traps2: T[] = [
  ['volume picker', [opts('button', 'class="selected"', 0, ['2 l', '1 l'])], [opts('button', 'class="selected"', 1, ['2 l', '1 l'])]],
  ['size dropdown with a heading', [`<h3>Size</h3>${sel('s1', 0, ['Large', 'Small'])}`], [`<h3>Size</h3>${sel('s1', 1, ['Large', 'Small'])}`]],
  ['size with stock text', [opts('li', 'class="current"', 0, ['Large (3 left)', 'Small (9 left)'])], [opts('li', 'class="current"', 1, ['Large (sold out)', 'Small (8 left)'])]],
  ['finish with a label', [`<p>Choose a finish:</p>${opts('button', 'aria-pressed="true"', 0, ['Polished', 'Raw'])}`], [`<p>Choose a finish:</p>${opts('button', 'aria-pressed="true"', 1, ['Polished', 'Raw'])}`]],
  ['colour swatches by class', [opts('a', 'class="active"', 0, ['Rosé', 'Verdigris'], 'color-options')], [opts('a', 'class="active"', 1, ['Rosé', 'Verdigris'], 'color-options')]],
  ['set or single', [sel('set', 0, ['Set of 2', 'Single'])], [sel('set', 1, ['Set of 2', 'Single'])]],
  ['VAT toggle above', ['', opts('button', 'aria-pressed="true"', 0, ['Inc. VAT', 'Ex. VAT'])], ['', opts('button', 'aria-pressed="true"', 1, ['Inc. VAT', 'Ex. VAT'])]],
  ['new or pre-owned', [opts('button', 'aria-selected="true"', 0, ['New', 'Pre-owned'])], [opts('button', 'aria-selected="true"', 1, ['New', 'Pre-owned'])]],
  ['hire tab', [opts('button', 'aria-selected="true"', 0, ['Buy', 'Hire'])], [opts('button', 'aria-selected="true"', 1, ['Buy', 'Hire'])]],
  ['size line', ['<p>Size: Large</p>'], ['<p>Size: Small</p>']],
  ['colour line', ['<p>Colour: Copper</p>'], ['<p>Colour: Black</p>']],
  ['condition line', [''], ['<p>Condition: Refurbished</p>']],
  ['ex-display badge', [''], ['<span>Ex-display</span>']],
  ['visible code', ['<p>Item no: <i itemprop="sku">IK20</i></p>'], ['<p>Item no: <i itemprop="sku">MS11</i></p>']],
  ['name replaced', [''], ['<p>The Isla Copper Kettle has been superseded by the Morven</p>']],
  ['discontinued, replaced', [''], ['<p>Discontinued - replaced by the Morven Steel Kettle</p>']],
  ['now showing another kettle', [''], ['', '<p>Now showing: Morven Steel Kettle</p>']],
  ['monthly charge', [''], ['<p>Billed monthly for 6 months</p>']],
  ['per person', [''], ['<p>Price per person</p>']],
  ['excludes tax', [''], ['<p>excl. 20% VAT</p>']],
  ['lid only', [''], ['<p>Price is for the lid only</p>']],
  ['shop-soiled', [''], ['<p>Shop-soiled, small dents</p>']],
  ['trade-in price', [''], ['<p>Price after trade-in</p>']],
  ['bundle price', [''], ['<p>When bought with any hob</p>']]
];
const HELD2 = ['ribbon colour without a label', 'another item by size in the side column', 'size written another way'];
const MISSED2 = ['name replaced', 'discontinued, replaced', 'lid only', 'shop-soiled', 'trade-in price', 'bundle price'];
const run2 = ([, a, b]: T) => runCase(supertest(createApp()), web, { before: shop('$80.00', ...a), after: shop('$45.00', ...b), name: M, price: '$80.00' });

describe('second set, real drops', () => {
  it.each(drops2.filter(([l]) => !HELD2.includes(l)))('alerts: %s', async (...t) => expect(await run2(t)).toBe('alert'));
  it.each(drops2.filter(([l]) => HELD2.includes(l)))('KNOWN LIMIT, needs a look: %s', async (...t) => expect(await run2(t)).toBe('look'));
});
describe('second set, traps', () => {
  it.each(traps2.filter(([l]) => !MISSED2.includes(l)))('needs a look: %s', async (...t) => expect(await run2(t)).toBe('look'));
  it.each(traps2.filter(([l]) => MISSED2.includes(l)))('KNOWN LIMIT, still alerts: %s', async (...t) => expect(await run2(t)).toBe('alert'));
});
