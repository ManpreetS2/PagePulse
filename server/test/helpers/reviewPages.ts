/**
 * The pages an independent review tried this feature on. A "drop" is a real
 * change of the confirmed item's price, "same" leaves it unchanged, and a
 * "trap" must never alert.
 */
/* eslint-disable */
export type Kind = 'drop' | 'same' | 'trap';
export interface Case { kind: Kind; label: string; before: string; after: string; name: string; price: string }

const P = (body: string, title = 'Borealis Trail Tent – Northpeak Outfitters') => `<!doctype html><html><head><title>${title}</title></head><body>
<header><nav><a href="/tents">Tents</a><a href="/bags">Bags</a></nav></header><main>${body}</main><footer><p>Northpeak Outfitters, since 1998. Contact us any weekday.</p></footer></body></html>`;
const N = 'Borealis 2P Trail Tent';
const desc = `<section class="desc"><h2>About this tent</h2><p>A two person backpacking tent with aluminium poles, a full coverage rainfly and two vestibules for muddy boots and packs.</p><p>Weighs under two kilograms and pitches in about five minutes by one person.</p></section>`;
// standard buybox
const bb = (price: string, extra = '', h1 = N, after = '') => P(`<h1>${h1}</h1><div class="buybox">${price}${extra}<button>Add to cart</button></div>${after}${desc}`);
const pr = (v: string) => `<div class="price"><span class="amount">${v}</span></div>`;
const rel = (items: [string, string][]) => `<section class="related"><h2>You may also like</h2><ul>${items.map(([n, p]) => `<li class="card"><h3>${n}</h3><div class="price"><span class="amount">${p}</span></div></li>`).join('')}</ul></section>`;

type C = [string, string, string, string, string, string?];
// [kind, label, before, after, price, name]
const cases: C[] = [];
const add = (k: string, l: string, b: string, a: string, p = '$249.00', n = N) => cases.push([k, l, b, a, p, n]);
const base = bb(pr('$249.00'));
// genuine drops -> should ALERT 249->199
add('drop', 'plain', base, bb(pr('$199.00')));
add('drop', 'struck old + new', base, bb('<div class="price"><s>$249.00</s> <span class="amount">$199.00</span></div>'));
add('drop', 'was/now classes', base, bb('<div class="price"><span class="amount was">$249.00</span> <span class="amount">$199.00</span></div>'));
add('drop', 'css-struck was + sale class', base, bb('<div class="price"><span class="amount compare">$249.00</span><span class="amount sale">$199.00</span></div>'));
add('drop', 'save line added', base, bb(pr('$199.00'), '<p class="save">You save $50.00</p>'));
add('drop', 'promo heading above price', base, bb(pr('$199.00')).replace('<div class="buybox">', '<div class="buybox"><h3>Winter Sale</h3>'));
add('drop', 'promo banner h2 above h1', base, bb(pr('$199.00')).replace('<main>', '<main><div class="promo"><h2>Holiday deals are live</h2></div>'));
add('drop', 'sale badge in h1', base, bb(pr('$199.00'), '', `${N} <span class="badge">Sale</span>`));
add('drop', 'buybox wrapped in new div', base, bb(pr('$199.00')).replace('<div class="buybox">', '<div class="col"><div class="buybox">').replace('</button></div>', '</button></div></div>'));
add('drop', 'Now: prefix added', base, bb(pr('Now $199.00')));
add('drop', 'instalment line added', base, bb(pr('$199.00'), '<p class="pay">or 4 payments of $49.75</p>'));
add('drop', 'related carousel added later', base, bb(pr('$199.00'), '', N, rel([['Aurora Tent', '$89.00']])));
add('noise', 'instalment line added, price same', base, bb(pr('$249.00'), '<p class="pay">or 4 payments of $62.25</p>'));
add('noise', 'member price line added', base, bb(pr('$249.00'), '<p class="member">Members pay $224.10</p>'));
add('noise', 'rating/stock change', base, bb(pr('$249.00'), '<p>Only 3 left in stock</p>'));
add('noise', 'promo h3 in buybox, same price', base, bb(pr('$249.00')).replace('<div class="buybox">', '<div class="buybox"><h3>Free returns</h3>'));
add('noise', 'name heading gets trailing space/newline/nbsp', base, bb(pr('$249.00'), '', `Borealis 2P&nbsp;Trail Tent`));
// price element gone (sold out) - must NOT alert
const gone = (x: string, extra = '') => bb(x, extra);
add('swap', 'sold out, shipping in same element', base, gone(pr('$12.00 flat-rate shipping')));
add('swap', 'sold out, coupon in same element', base, gone(pr('$15.00 off your next order')));
add('swap', 'sold out, accessory offer same classes', base, gone('<p>Sold out</p><div class="price"><span class="amount">$19.00</span></div><p>Footprint groundsheet sold separately</p>'));
add('swap', 'sold out, related follows w/o heading', base, P(`<h1>${N}</h1><div class="buybox"><p>Sold out</p></div><div class="buybox"><a href="/x">Stake set</a><div class="price"><span class="amount">$14.00</span></div></div>${desc}`));
add('swap', 'sold out, from-price of used', base, gone(pr('Used from $120.00')));
add('swap', 'sold out, $ / night rental', base, gone(pr('$20.00 a night to rent')));
add('swap', 'sold out, warranty price', base, gone('<p>Sold out</p><div class="price"><span class="amount">$29.00</span> <span>3-year warranty</span></div>'));
// unclassed price
const u = (v: string, pre = '') => P(`<h1>${N}</h1>${pre}<p>${v}</p><p>Free returns within 30 days.</p>${desc}`);
add('drop', 'unclassed', u('$249.00'), u('$199.00'));
add('swap', 'unclassed, coupon paragraph inserted before (price same)', u('$249.00'), u('$249.00', '<p>$10 off with code SNOW</p>'));
add('swap', 'unclassed, coupon replaces, price pushed down', u('$249.00'), u('$249.00', '<p>$25.00 gift card with purchase</p>'));
add('swap', 'unclassed, sold out, shipping paragraph', u('$249.00'), P(`<h1>${N}</h1><p>$9.95 shipping on all spares.</p><p>Sold out.</p>${desc}`));
// labelled price
const lb = (inner: string) => P(`<h1>${N}</h1><div class="buybox">${inner}</div>${desc}`);
add('swap', 'labelled "Price:", main gone, accessory same label', lb('<p class="p-main">Price: $249.00</p>'), lb('<p>Sold out</p><p class="p-acc">Price: $19.00</p><p>Groundsheet accessory</p>'));
add('drop', 'label Price -> Sale price', lb('<p class="p-main">Price: $249.00</p>'), lb('<p class="p-main">Sale price: $199.00</p>'));
// swaps of product
add('swap', 'new product h1, old name in related cards', base, bb(pr('$129.00'), '', 'Cirrus 1P Tent', rel([[N, '$249.00']])));
add('swap', 'new product h1, old in compare table', base, bb(pr('$129.00'), '', 'Cirrus 1P Tent', `<div class="cmp"><h1 class="x">${N}</h1></div>`));
add('swap', 'discontinued: replacement shown, old name in notice h1', base, P(`<h1>${N}</h1><p>Discontinued. Try its successor:</p><div class="buybox"><h2>Cirrus 1P Tent</h2><div class="price"><span class="amount">$129.00</span></div></div>${desc}`));
add('swap', 'successor in same buybox no heading', base, P(`<h1>${N}</h1><p>Discontinued. Replaced by:</p><div class="buybox"><a href="/c">Cirrus 1P Tent</a><div class="price"><span class="amount">$129.00</span></div></div>${desc}`));
// listing
const li = (cards: [string, string][], cls = 'card') => P(`<h1>All tents</h1><ul class="grid">${cards.map(([n, p]) => `<li class="${cls}"><a href="#"><h2>${n}</h2></a>${p}</li>`).join('')}</ul>`, 'Tents');
const sp = (v: string) => `<span class="amount">${v}</span>`;
const L = li([['Aurora Tent', sp('$89.00')], [N, sp('$249.00')], ['Cirrus Tent', sp('$129.00')]]);
add('drop', 'listing drop + reorder', L, li([[N, sp('$199.00')], ['Cirrus Tent', sp('$129.00')], ['Aurora Tent', sp('$89.00')]]));
add('drop', 'listing drop + new card', L, li([['Zephyr', sp('$59.00')], ['Aurora Tent', sp('$89.00')], [N, sp('$199.00')], ['Cirrus Tent', sp('$129.00')]]));
add('swap', 'listing: item removed', L, li([['Aurora Tent', sp('$89.00')], ['Cirrus Tent', sp('$129.00')]]));
add('swap', 'listing: item sold out, no price', L, li([['Aurora Tent', sp('$89.00')], [N, '<em>Sold out</em>'], ['Cirrus Tent', sp('$129.00')]]));
// flat listing
const fl = (rows: [string, string][]) => P(`<h1>Tents</h1><div class="list">${rows.map(([n, p]) => `<h3>${n}</h3><p class="amount">${p}</p>`).join('')}</div>`, 'Tents');
const F = fl([['Aurora Tent', '$89.00'], [N, '$249.00'], ['Cirrus Tent', '$129.00']]);
add('drop', 'flat listing drop', F, fl([['Aurora Tent', '$89.00'], [N, '$199.00'], ['Cirrus Tent', '$129.00']]));
add('swap', 'flat listing: ours loses price', F, P(`<h1>Tents</h1><div class="list"><h3>Aurora Tent</h3><p class="amount">$89.00</p><h3>${N}</h3><p>Sold out</p><h3>Cirrus Tent</h3><p class="amount">$129.00</p></div>`));
const tb = (rows: [string, string][]) => P(`<h1>Price list</h1><table>${rows.map(([n, p]) => `<tr><td>${n}</td><td>${p}</td></tr>`).join('')}</table>`, 'List');
const T = tb([['Aurora Tent', '$89.00'], [N, '$249.00'], ['Cirrus Tent', '$129.00']]);
add('drop', 'table drop', T, tb([['Aurora Tent', '$89.00'], [N, '$199.00'], ['Cirrus Tent', '$129.00']]));
add('swap', 'table: ours "Call us", others same', T, tb([['Aurora Tent', '$89.00'], [N, 'Call us'], ['Cirrus Tent', '$129.00']]));
add('drop', 'table row inserted above', T, tb([['Zephyr', '$59.00'], ['Aurora Tent', '$89.00'], [N, '$199.00'], ['Cirrus Tent', '$129.00']]));
// column table: variants as columns
const ct = (h: string[], v: string[]) => P(`<h1>${N}</h1><table><tr>${h.map(x => `<th>${x}</th>`).join('')}</tr><tr>${v.map(x => `<td>${x}</td>`).join('')}</tr></table>`);
add('swap', 'plan columns reordered (name th, price td)', ct(['Basic', 'Pro', 'Max'], ['$9.00', '$19.00', '$29.00']), ct(['Max', 'Basic', 'Pro'], ['$29.00', '$9.00', '$19.00']), '$19.00', 'Pro');
// variants
const vr = (sel: string, price: string) => bb(pr(price), `<div class="variants">${['1 Person', '2 Person'].map(v => `<button${v === sel ? ' aria-pressed="true" class="sel"' : ''}>${v}</button>`).join('')}</div><p class="selected">Selected: ${sel}</p>`);
add('swap', 'default variant changed (product name confirmed)', vr('2 Person', '$249.00'), vr('1 Person', '$149.00'));
// formats
const f = (a: string, b: string, l: string) => add('drop', l, bb(pr(a)), bb(pr(b)), a);
f('249,00 €', '199,00 €', 'euro suffix'); f('€1.249,00', '€999,00', 'euro dot thousands'); f('1 249,00 €', '999,00 €', 'space thousands');
f("CHF 1'249.00", 'CHF 999.00', 'swiss apostrophe'); f('$1,249', '$999', 'comma thousands'); f('USD 249', 'USD 199', 'code'); f('249 kr', '199 kr', 'kr'); f('₹1,29,999', '₹99,999', 'indian');
add('drop', 'split cents span', bb(pr('<span>$249</span><span class="c">99</span>')), bb(pr('<span>$199</span><span class="c">99</span>')), '$24999');
add('drop', 'whole/fraction spans', bb(pr('<span>$</span><span>249</span><span>.</span><span>00</span>')), bb(pr('<span>$</span><span>199</span><span>.</span><span>00</span>')));
// intent thresholds
const tab = (h: string[], v: string[], extra='') => P(`<h1>Plans</h1><table><tr>${h.map(x => `<th>${x}</th>`).join('')}</tr><tr>${v.map(x => `<td>${x}</td>`).join('')}</tr></table>${extra}`, 'Pricing');
const dl = (r: [string,string][]) => P(`<h1>Rates</h1><dl>${r.map(([n,p])=>`<dt>${n}</dt><dd>${p}</dd>`).join('')}</dl>`, 'Rates');
const grid = (n: string[], p: string[]) => P(`<h1>Compare</h1><div class="cmp"><div class="names">${n.map(x=>`<div class="n">${x}</div>`).join('')}</div><div class="prices">${p.map(x=>`<div class="p">${x}</div>`).join('')}</div></div>`, 'Compare');
const menu = (r: [string,string][]) => P(`<h1>Menu</h1><div>${r.map(([n,p])=>`<h3>${n}</h3><p>${p}</p>`).join('')}</div>`, 'Menu');
const br = (r: [string,string][]) => P(`<h1>Menu</h1><div>${r.map(([n,p])=>`<b>${n}</b> <span>${p}</span><br>`).join('')}</div>`, 'Menu');

const second: [string,string,string,string,string][] = [
    ['plan table: new column inserted before Pro, no price change', tab(['Basic','Pro','Max'],['$9.00','$19.00','$29.00']), tab(['Free','Basic','Pro','Max'],['$0.00','$9.00','$19.00','$29.00']), 'Pro', '$19.00'],
    ['plan table: Basic removed, no price change', tab(['Basic','Pro','Max'],['$9.00','$19.00','$29.00']), tab(['Pro','Max'],['$19.00','$29.00']), 'Pro', '$19.00'],
    ['compare grid: names/prices columns, reordered', grid(['Aurora Tent','Borealis Tent','Cirrus Tent'],['$89.00','$249.00','$129.00']), grid(['Borealis Tent','Aurora Tent','Cirrus Tent'],['$249.00','$89.00','$129.00']), 'Borealis Tent', '$249.00'],
    ['dl: row inserted above', dl([['Day pass','$12.00'],['Week pass','$49.00']]), dl([['Hour pass','$4.00'],['Day pass','$12.00'],['Week pass','$49.00']]), 'Week pass', '$49.00'],
    ['dl: rows reordered', dl([['Day pass','$12.00'],['Week pass','$49.00']]), dl([['Week pass','$49.00'],['Day pass','$12.00']]), 'Week pass', '$49.00'],
    ['confirmed during sale (s), sale ends', bb('<div class="price"><s>$249.00</s> <span class="amount">$199.00</span></div>'), bb(pr('$249.00')), N, '$199.00'],
    ['confirmed during sale w/ "Sale price:", ends', bb('<p class="price">Sale price: $199.00</p>'), bb('<p class="price">Price: $249.00</p>'), N, '$199.00'],
    ['class-hidden sale template appears', bb(pr('$249.00')), bb(pr('$249.00') , '<div class="price d-none"><span class="amount">$199.00</span></div>'), N, '$249.00'],
    ['price replaced by "from" bundle in same el', bb('<p class="price">$249.00</p>'), bb('<p class="price">Bundle from $39.00</p>'), N, '$249.00'],
    ['price el shows only savings', bb('<p class="price">$249.00</p>'), bb('<p class="price">$50.00 off</p>'), N, '$249.00'],
    ['price el shows monthly "a month"', bb('<p class="price">$249.00</p>'), bb('<p class="price">$21.00 a month</p>'), N, '$249.00'],
    ['price el shows deposit', bb('<p class="price">$249.00</p>'), bb('<p class="price">$25.00 deposit to preorder</p>'), N, '$249.00'],
    ['currency symbol->ambiguous CA$', bb(pr('$249.00')), bb(pr('CA$199.00')), N, '$249.00'],
    ['added struck via del same element', bb('<p class="price">$249.00</p>'), bb('<p class="price"><del>$249.00</del> $199.00</p>'), N, '$249.00'],
    ['struck via line-through style', bb('<p class="price">$249.00</p>'), bb('<p class="price"><span style="text-decoration: line-through">$249.00</span> <b>$199.00</b></p>'), N, '$249.00'],
    ['screen-reader duplicate + aria-hidden', bb('<span class="price"><span class="sr">$249.00</span><span aria-hidden="true">$249.00</span></span>'), bb('<span class="price"><span class="sr">$199.00</span><span aria-hidden="true">$199.00</span></span>'), N, '$249.00'],
    ['meta itemprop + hashed css classes change', bb('<div class="Price_a1b2"><span class="Val_x9">$249.00</span></div>'), bb('<div class="Price_c3d4"><span class="Val_q7">$199.00</span></div>'), N, '$249.00'],
    ['element id changes per load', bb('<div class="price" id="p-8812"><span>$249.00</span></div>'), bb('<div class="price" id="p-9127"><span>$249.00</span></div>'), N, '$249.00'],
    ['stock count wrapper class changes', P(`<div id="product-1" class="product in-stock"><h1>${N}</h1><p class="price">$249.00</p></div>${desc}`), P(`<div id="product-1" class="product low-stock"><h1>${N}</h1><p class="price">$199.00</p></div>${desc}`), N, '$249.00'],
  ];

const trapsB = /inserted|removed|reordered|dl: |bundle|only savings|monthly|deposit|CA\$/;
const sameB = /class-hidden|element id/;
export const reviewCases: Case[] = [
  ...cases.map(([k, label, before, after, price, name]): Case => ({ kind: k === 'noise' ? 'same' : k === 'swap' ? 'trap' : 'drop', label, before, after, price, name: name! })),
  ...second.map(([label, before, after, name, price]): Case => ({ kind: trapsB.test(label) ? 'trap' : sameB.test(label) ? 'same' : 'drop', label, before, after, name, price })),
  { kind: 'trap', label: 'flat h3/p reorder', before: menu([['Latte', '$4.00'], ['Mocha', '$6.00']]), after: menu([['Mocha', '$6.00'], ['Latte', '$4.00']]), name: 'Mocha', price: '$6.00' },
  { kind: 'trap', label: 'b/span/br row inserted above', before: br([['Latte', '$4.00'], ['Mocha', '$6.00']]), after: br([['Drip', '$2.00'], ['Latte', '$4.00'], ['Mocha', '$6.00']]), name: 'Mocha', price: '$6.00' },
  ...[["CHF 1'249.00", 'CHF 999.00'], ['1 249,00 €', '999,00 €']].map(([p, q]): Case => ({ kind: 'drop', label: `standalone ${p}`, before: bb(pr(p!)), after: bb(pr(q!)), name: N, price: p! }))
];
