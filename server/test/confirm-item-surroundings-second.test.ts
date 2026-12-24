/**
 * A second set for what the page says around the item, written after the rule
 * in itemSurroundings.ts and not used to choose its wording. KNOWN lists the
 * traps that still alert: free wording the rule does not recognise.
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

const N = 'Orrin Rain Jacket';
const pg = (p: string, a = '', b = '', c = '') => `<html><head><title>Fell &amp; Co</title></head><body><div class="util">${c}</div><div class="product"><div class="media"><img src="/j.jpg" alt="Jacket"></div><div class="info">${a}<h1>${N}</h1><div class="cost"><span>${p}</span></div>${b}</div></div><section><h2>Details</h2><p>Three layer waterproof jacket with taped seams, a stiff hood and pit zips for steep, wet days outside.</p></section></body></html>`;
const sw = (on: number, xs: string[]) => `<div class="swatches">${xs.map((x, i) => `<a href="#${i}" class="swatch${i === on ? ' swatch--selected' : ''}">${x}</a>`).join('')}</div>`;
const tabs = (on: number, xs: string[]) => `<div role="tablist">${xs.map((x, i) => `<button role="tab" aria-selected="${i === on}">${x}</button>`).join('')}</div>`;
type T = [label: string, before: string[], after: string[]];
const traps: T[] = [
  ['bem swatch', ['', sw(0, ['Navy', 'Moss'])], ['', sw(1, ['Navy', 'Moss'])]],
  ['swatch images', ['', sw(0, ['<img alt="Navy" src="n">', '<img alt="Moss" src="m">'])], ['', sw(1, ['<img alt="Navy" src="n">', '<img alt="Moss" src="m">'])]],
  ['hire/buy tabs', ['', tabs(0, ['Buy', 'Hire'])], ['', tabs(1, ['Buy', 'Hire'])]],
  ['options with their prices', ['', sw(0, ['Adult $80.00', 'Kids $45.00'])], ['', sw(1, ['Adult $80.00', 'Kids $45.00'])]],
  ['util currency/tax select', ['', '', '<select><option selected>With tax</option><option>Without tax</option></select>'], ['', '', '<select><option>With tax</option><option selected>Without tax</option></select>']],
  ['aria-current size', ['', '<ul><li><a aria-current="true">M</a></li><li><a>Kids M</a></li></ul>'], ['', '<ul><li><a>M</a></li><li><a aria-current="true">Kids M</a></li></ul>']],
  ['colour label', ['', '<p>Colour: Navy</p>'], ['', '<p>Colour: Moss</p>']],
  ['condition label', ['', '<p>Condition: New</p>'], ['', '<p>Condition: Pre-owned</p>']],
  ['ex-display', [''], ['<p>Ex-display</p>']],
  ['b-grade wording', [''], ['', '<p>This is a returned item with light marks.</p>']],
  ['has been replaced', [''], ['<p>The Orrin has been replaced by the Orrin Pro, shown here.</p>']],
  ['no longer made, see', [''], ['<p>We no longer make this jacket. Here is the Tarn instead.</p>']],
  ['newer version shown', [''], ['', '<p>Newer version shown</p>']],
  ['per night', [''], ['', '<p>Prices are per night</p>']],
  ['hire price', [''], ['', '<p>Hire price</p>']],
  ['charged monthly', [''], ['', '<p>Charged monthly for 12 months</p>']],
  ['tax added at checkout', [''], ['', '<p>Tax added at checkout</p>']],
  ['deposit due today', [''], ['', '<p>Deposit due today, balance on delivery</p>']],
  ['members only', [''], ['', '<p>Price for club members only</p>']],
  ['itemprop sku', ['', '<p>Ref <span itemprop="sku">OR-1</span></p>'], ['', '<p>Ref <span itemprop="sku">OR-7</span></p>']]
];
const drops: T[] = [
  ['black friday', [''], ['<p>Black Friday: up to 50% off jackets</p>']],
  ['new season replaces', [''], ['', '<p>Making room for the new season</p>']],
  ['price match', [''], ['', '<p>Price match promise: found it cheaper? Tell us.</p>']],
  ['tax free shopping', [''], ['', '<p>Tax free shopping for visitors</p>']],
  ['monthly newsletter', [''], ['', '<p>Monthly newsletter with offers</p>']],
  ['per order', [''], ['', '<p>One code per order</p>']],
  ['used by', [''], ['', '<p>Used on Everest since 1990</p>']],
  ['colour count', ['', '<p>Colours: 4</p>'], ['', '<p>Colours: 3</p>']],
  ['model height', ['', '<p>Model: 180 cm tall, wears M</p>'], ['', '<p>Model: 175 cm tall, wears S</p>']],
  ['swatch removed', ['', sw(0, ['Navy', 'Moss', 'Red'])], ['', sw(0, ['Navy', 'Moss'])]],
  ['swatches reordered', ['', sw(0, ['Navy', 'Moss'])], ['', sw(1, ['Moss', 'Navy'])]],
  ['size sold out text', ['', sw(0, ['M', 'L'])], ['', sw(0, ['M', 'L (sold out)'])]],
  ['tabs renamed', ['', tabs(0, ['Info', 'Care'])], ['', tabs(0, ['Details', 'Care'])]],
  ['delivery option', [''], ['', '<label><input type="checkbox" name="gift" checked>Gift wrap</label>']],
  ['promo code box', [''], ['', '<form><input name="code" value="SAVE"><button>Apply</button></form>']],
  ['showing nearby', [''], ['', '<p>Showing stock near you</p>']],
  ['order by', ['', '<p>Order by Tuesday</p>'], ['', '<p>Order by Friday</p>']],
  ['free returns', [''], ['<p>Free returns</p>']],
  ['recs rotate', ['', '<h3>Goes with</h3><ul><li>Hat <b>$9.00</b></li><li>Gloves <b>$12.00</b></li></ul>'], ['', '<h3>Goes with</h3><ul><li>Socks <b>$7.00</b></li><li>Hat <b>$9.00</b></li></ul>']],
  ['points', [''], ['', '<p>Earn 45 points</p>']],
  ['discontinued sale', [''], ['<p>Discontinued</p>']],
  ['pre-order gone', ['', '<p>Pre-order now</p>'], ['', '<p>In stock</p>']]
];
const KNOWN = ['colour label', 'has been replaced', 'b-grade wording', 'deposit due today', 'members only', 'newer version shown', 'no longer made, see', 'tax added at checkout'];
const go = (t: T) =>
  runCase(supertest(createApp()), web, { before: pg('$80.00', ...t[1]), after: pg('$45.00', ...t[2]), name: N, price: '$80.00' });

describe('second set around the item', () => {
  it.each(traps.filter(([label]) => !KNOWN.includes(label)))('no alert: %s', async (...t) => expect(await go(t)).toBe('look'));
  it.each(traps.filter(([label]) => KNOWN.includes(label)))('KNOWN LIMIT, still alerts: %s', async (...t) => expect(await go(t)).toBe('alert'));
  it.each(drops)('a real drop alerts: %s', async (...t) => expect(await go(t)).toBe('alert'));
});
