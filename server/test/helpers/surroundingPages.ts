/**
 * Pages where something outside the name-to-price block changes together with
 * the price (issue #39). A "trap" says the new number is for something else and
 * must not alert. A "drop" is a real price change beside similar-looking noise
 * and must still alert. Both lists were written before the rule they test.
 */
export interface Around { known?: boolean; label: string; before: string; after: string; name: string; price: string }

const N = 'Marlow Desk Lamp';
const about = '<h2>About</h2><p>A steel desk lamp with a weighted base and a warm dimmable bulb, made for long evenings of reading.</p>';
const doc = (body: string, top = '') =>
  `<!doctype html><html><head><title>Lamp shop</title></head><body>${top}<main>${body}</main><footer><p>Lamp shop, since 1998</p></footer></body></html>`;
interface Parts { top?: string; pre?: string; post?: string; end?: string; name?: string }
const lamp = (price: string, { top = '', pre = '', post = '', end = '', name = N }: Parts = {}) =>
  doc(`${pre}<h1>${name}</h1><div class="buy"><p class="price">${price}</p><button>Buy</button></div>${post}${about}${end}`, top);
/** The same part of the page before and after, with a lower price after. */
const both = (label: string, a: Parts, b: Parts): Around => ({ label, before: lamp('$80.00', a), after: lamp('$45.00', b), name: N, price: '$80.00' });

const list = (on: string, all = ['Large', 'Small'], cls = 'on') =>
  `<ul>${all.map((x) => `<li${x === on ? ` class="${cls}"` : ''}>${x}</li>`).join('')}</ul>`;
const radios = (on: string, all = ['Large', 'Small']) =>
  all.map((x) => `<div><label><input type="radio" name="opt" value="${x}"${x === on ? ' checked' : ''}>${x}</label></div>`).join('');
const select = (on: string, all: string[]) => `<select>${all.map((x) => `<option${x === on ? ' selected' : ''}>${x}</option>`).join('')}</select>`;
const pressed = (on: string, all: string[]) => `<div>${all.map((x) => `<button aria-pressed="${x === on}">${x}</button>`).join('')}</div>`;
const sku = (code: string) => `<form><input type="hidden" name="sku" value="${code}"><button>Add to basket</button></form>`;

const table = (price: string, pre = '', caption = '') =>
  doc(`<h1>Hire desk</h1>${pre}<table>${caption && `<caption>${caption}</caption>`}<tr><th>Item</th><th>Price</th></tr><tr><td>Ladder</td><td>${price}</td></tr><tr><td>Drill</td><td>$30.00</td></tr></table>${about}`);
const row = (label: string, before: string, after: string): Around => ({ label, before, after, name: 'Ladder', price: '$80.00' });

export const aroundTraps: Around[] = [
  both('size list above the title', { pre: list('Large') }, { pre: list('Small') }),
  both('size list below the price', { post: list('Large') }, { post: list('Small') }),
  both('colour buttons above the title', { pre: pressed('Black', ['Black', 'Brass']) }, { pre: pressed('Brass', ['Black', 'Brass']) }),
  both('radios each in their own box, below', { post: radios('Large') }, { post: radios('Small') }),
  both('dropdown below the price', { post: select('Pack of 4', ['Pack of 4', 'Single']) }, { post: select('Single', ['Pack of 4', 'Single']) }),
  both('size moved while another size sold out', { pre: list('L', ['S', 'M', 'L']) }, { pre: list('S', ['S', 'L']) }),
  both('monthly/annual switch at the end of the page', { end: pressed('Annual', ['Monthly', 'Annual']) }, { end: pressed('Monthly', ['Monthly', 'Annual']) }),
  both('VAT switch in the page header', { top: `<header>${select('Inc VAT', ['Inc VAT', 'Ex VAT'])}</header>` }, { top: `<header>${select('Ex VAT', ['Inc VAT', 'Ex VAT'])}</header>` }),
  both('new/used switch below', { post: pressed('New', ['New', 'Used']) }, { post: pressed('Used', ['New', 'Used']) }),
  both('used offer named below', {}, { post: '<p>Condition: Used - Very Good</p>' }),
  both('refurbished badge above the title', {}, { pre: '<span class="badge">Certified refurbished</span>' }),
  both('picked size written out above', { pre: '<p>Size: Large</p>' }, { pre: '<p>Size: Small</p>' }),
  // A hidden form value also changes with sales and for other products, so it does not count.
  { ...both('product code below the price', { post: sku('ML-1') }, { post: sku('ML-9') }), known: true },
  // Superseded models often get real price cuts, so these notices do not count.
  { ...both('superseded notice below', {}, { post: '<p>This model has been superseded by the Marlow II.</p>' }), known: true },
  { ...both('successor line above', {}, { pre: '<div>Discontinued. Replaced by the Arden.</div>' }), known: true },
  both('viewing line above', {}, { pre: '<p>You are viewing: Arden floor lamp</p>' }),
  both('unit line below', {}, { post: '<p>Price shown is per week.</p>' }),
  both('tax line below', {}, { post: '<p>All prices exclude VAT.</p>' }),
  row('table: caption gives a unit', table('$80.00', '', 'Ladders and drills'), table('$8.00', '', 'Prices per hour')),
  row('table: unit line removed', table('$80.00', '<p>Rates per week</p>'), table('$8.00')),
  row('table: unit in the line changes', table('$80.00', '<p>Rates per week</p>'), table('$8.00', '<p>Rates per day</p>'))
];

const card = (name: string, price: string, pick = '') => `<li class="card"><h3>${name}</h3>${pick}<p>${price}</p></li>`;
const grid = (...cards: string[]) => doc(`<h1>Lamps</h1><ul>${cards.join('')}</ul>${about}`);
const flat = (first: string, note: string, price: string) =>
  doc(`<h1>Lamps</h1><h3>${first}</h3><p>$20.00</p><p>${note}</p><h3>${N}</h3><p>${price}</p>${about}`);
const mine = (label: string, before: string, after: string): Around => ({ label, before, after, name: N, price: '$80.00' });

export const aroundDrops: Around[] = [
  both('size list unchanged', { pre: list('Large') }, { pre: list('Large') }),
  both('another size sold out', { pre: '<ul><li class="on">Large</li><li>Small</li></ul>' }, { pre: '<ul><li class="on">Large</li><li class="sold-out">Small</li></ul>' }),
  both('a size is added', { pre: list('Large') }, { pre: list('Large', ['Large', 'Medium', 'Small']) }),
  both('picked class renamed', { pre: list('Large', undefined, 'on') }, { pre: list('Large', undefined, 'is-active') }),
  both('size picker appears', {}, { post: list('Large') }),
  both('switch unchanged at the end', { end: pressed('Annual', ['Monthly', 'Annual']) }, { end: pressed('Annual', ['Monthly', 'Annual']) }),
  both('list of sizes in stock changes', { post: '<p>Size: S, M, L</p>' }, { post: '<p>Size: M, L</p>' }),
  both('product code unchanged', { post: sku('ML-1') }, { post: sku('ML-1') }),
  both('form token changes', { post: sku('ML-1').replace('sku', 'product_token') }, { post: sku('ML-9').replace('sku', 'product_token') }),
  both('sale notice above', {}, { pre: '<p>Lamp week: all lamps reduced</p>' }),
  both('everyday low price', {}, { pre: '<p>Every day low prices</p>' }),
  both('clearance of a discontinued line', {}, { pre: '<p>Discontinued line, last few at this price</p>' }),
  both('soon to be replaced', {}, { post: '<p>Soon to be replaced by a new model, so this one is reduced.</p>' }),
  both('care advice about replacing', {}, { post: '<p>The bulb can be replaced with any E27 bulb.</p>' }),
  both('purchase limit', {}, { post: '<p>Limit 2 per person</p>' }),
  both('payment plan mentioned', {}, { post: '<p>Or spread the cost with 4 payments, one per month</p>' }),
  both('price includes VAT', {}, { post: '<p>Price includes VAT</p>' }),
  both('used ones offered as well', {}, { post: '<p>Also available used from $30.00</p>' }),
  both('used in ordinary text', {}, { post: '<p>Used by designers in over 40 countries</p>' }),
  both('viewer count', { post: '<p>12 people are viewing this</p>' }, { post: '<p>31 people are viewing this</p>' }),
  both('results count', {}, { post: '<p>Showing: 1-12 of 48 reviews</p>' }),
  both('a review mentions a replacement', {}, { end: '<h2>Reviews</h2><p>My old one was replaced by this lamp.</p><p>Refurbished</p>' }),
  both('header menu moves', { top: '<nav><ul><li class="on">Lamps</li><li>Sale</li></ul></nav>' }, { top: '<nav><ul><li>Lamps</li><li class="on">Sale</li></ul></nav>' }),
  both('banner slides rotate', { top: list('Tea week', ['New mugs', 'Tea week'], 'active') }, { top: list('New mugs', ['New mugs', 'Tea week'], 'active') }),
  mine('another card changes its size', grid(card('Arden', '$20.00', list('Large')), card(N, '$80.00')), grid(card('Arden', '$12.00', list('Small')), card(N, '$45.00'))),
  mine('another card turns refurbished', grid(card('Arden', '$20.00'), card(N, '$80.00')), grid(card('Arden', '$12.00', '<p>Refurbished</p>'), card(N, '$45.00'))),
  mine('a flat neighbour turns refurbished', flat('Arden', 'New', '$80.00'), flat('Arden', 'Refurbished', '$45.00')),
  row('table: unit line unchanged', table('$80.00', '<p>Rates per week</p>'), table('$45.00', '<p>Rates per week</p>')),
  row('table: unit line reworded', table('$80.00', '<p>Rates per week</p>'), table('$45.00', '<p>All prices are per week</p>')),
  row('table: opening hours change', table('$80.00', '<p>Open 9 to 5</p>'), table('$45.00', '<p>Open 9 to 6 every day</p>'))
];
