/**
 * A second set of traps, written after the block rule was built. None of these
 * may produce a price alert. `known` marks the ones that still do.
 */
const page = (body: string) =>
  `<!doctype html><html><head><title>Harbor Goods</title></head><body><main>${body}</main></body></html>`;
const about = '<h2>About</h2><p>A cast aluminium camp stove with a folding windshield and a piezo lighter, sold with a carry bag.</p>';
const N = 'Skua Camp Stove';
const stove = (buy: string, pre = '', post = '') => page(`${pre}<h1>${N}</h1><div class="buy">${buy}</div>${post}${about}`);
const price = (v: string, extra = '') => `<p class="price">${v}</p>${extra}`;
const base = stove(price('$80.00', '<button>Buy</button>'));
const buy = (v: string, extra = '<button>Buy</button>') => stove(price(v, extra));

const table = (head: string[], ...rows: string[][]) =>
  page(`<h1>Fees</h1><table>${head.length ? `<tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr>` : ''}${rows
    .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`)
    .join('')}</table>${about}`);
const dl = (...rows: string[][]) =>
  page(`<h1>Fees</h1><dl>${rows.map(([t, ...d]) => `<dt>${t}</dt>${d.map((x) => `<dd>${x}</dd>`).join('')}`).join('')}</dl>${about}`);
const cards = (...items: string[][]) =>
  page(`<h1>Stoves</h1><ul>${items.map(([n, p]) => `<li><h3>${n}</h3><p>${p}</p></li>`).join('')}</ul>${about}`);

export interface Trap { label: string; before: string; after: string; name: string; price: string; known?: boolean }
const t = (label: string, before: string, after: string, o: Partial<Trap> = {}): Trap => ({ label, before, after, name: N, price: '$80.00', ...o });
const tab = { name: 'Adult', price: '$80.00' };

export const ownTraps: Trap[] = [
  t('price becomes a bare accessory price', base, buy('$9.00 fuel canister')),
  t('price becomes "from"', base, buy('From $9.00')),
  t('price becomes "per week"', base, buy('$12.00 per week')),
  t('price becomes a saving in the next element', base, buy('Save', '<p>$12.00</p><button>Buy</button>')),
  t('button turns to pre-order with a deposit', base, buy('$15.00', '<button>Pre-order</button>')),
  t('unit word added after the box', stove('<p>$80.00</p>'), stove('<p>$8.00</p>').replace('$8.00</p>', '$8.00</p><p>a day</p>')),
  t('bare line replaced, next line differs', page(`<h1>${N}</h1><p>$80.00</p><p>Ships free.</p>${about}`), page(`<h1>${N}</h1><p>$7.00</p><p>Spare gasket kit.</p>${about}`)),
  t('successor picture in the box', stove(`<img src="/skua.jpg" alt="">${price('$80.00')}`), stove(`<img src="/tern.jpg" alt="">${price('$45.00')}`)),
  t('successor link in the box', stove(`<a href="/p/skua">Details</a>${price('$80.00')}`), stove(`<a href="/p/tern">Details</a>${price('$45.00')}`)),
  t('product code changes', stove(`<input type="hidden" name="sku" value="SK-1">${price('$80.00')}`), stove(`<input type="hidden" name="sku" value="TN-2">${price('$45.00')}`)),
  t('size picker moves', stove(`<ul><li class="on">Large</li><li>Small</li></ul>${price('$80.00')}`), stove(`<ul><li>Large</li><li class="on">Small</li></ul>${price('$45.00')}`)),
  t('radio moves', stove(`<label><input type="radio" checked>Large</label><label><input type="radio">Small</label>${price('$80.00')}`), stove(`<label><input type="radio">Large</label><label><input type="radio" checked>Small</label>${price('$45.00')}`)),
  t('digits split across elements', base, buy('<span>$8</span><span>00</span>')),
  t('cents in their own element', buy('<span>$80</span><span>50</span>'), buy('<span>$79</span><span>50</span>'), { price: '$80' }),
  t('two bare prices trade places', stove('<p><span>$99.00</span> <span>$80.00</span></p>'), stove('<p><span>$80.00</span> <span>$99.00</span></p>')),
  t('table: column headings renamed', table(['Ticket', 'Price'], ['Adult', '$80.00'], ['Child', '$40.00']), table(['Ticket', 'Booking fee'], ['Adult', '$4.00'], ['Child', '$2.00']), tab),
  t('table: columns swapped', table(['Ticket', 'Day', 'Season'], ['Adult', '$80.00', '$500.00']), table(['Ticket', 'Season', 'Day'], ['Adult', '$500.00', '$80.00']), tab),
  t('table: row gone, similar row left', table(['Ticket', 'Price'], ['Adult', '$80.00'], ['Senior', '$60.00']), table(['Ticket', 'Price'], ['Senior', '$60.00']), tab),
  t('table: no headings, columns swapped', table([], ['Adult', '$80.00', 'per season']), table([], ['Adult', 'per day', '$8.00']), tab),
  t('dl: entry loses its value', dl(['Adult', '$80.00'], ['Child', '$40.00']), dl(['Adult'], ['Child', '$40.00']), tab),
  t('dl: entry gains a condition', dl(['Adult', '$80.00']), dl(['Adult', '$8.00', 'per visit, members only']), tab),
  t('cards: item loses its price', cards([N, '$80.00'], ['Tern', '$45.00']), cards([N, 'Sold out'], ['Tern', '$45.00'])),
  t('cards: price is the deposit', cards([N, '$80.00']), cards([N, '$10.00 deposit'])),

  /* What changed is outside the block that ties name to price. */
  /* Still alerts: superseded models often get real price cuts, so "replaced by" does not hold a price back. */
  t('notice above the name, price block identical', base, stove(price('$45.00', '<button>Buy</button>'), '<p>Replaced by the Tern stove.</p>'), { known: true }),
  t('successor named below the price block', base, stove(price('$45.00', '<button>Buy</button>'), '', '<p>Now showing: Tern stove.</p>')),
  t('table caption changes the unit', table(['Ticket', 'Price'], ['Adult', '$80.00']), table(['Ticket', 'Price'], ['Adult', '$8.00']).replace('<table>', '<p>Per day from now.</p><table>'), tab),
  /* Still alerts: the page is identical to one where the same item got cheaper. */
  t('same wording, another product under the old name', base, buy('$45.00'), { known: true })
];
