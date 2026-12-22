/**
 * Made-up product pages: before/after pairs for the confirmed-item tests.
 * A "drop" changes the confirmed item's price from 59 to 49; a "swap" puts a
 * different product in its place.
 */
export type O = Record<string, any>;
export const page = (o: O = {}) => {
  const g = (k: string, d: any) => (k in o ? o[k] : d);
  const price = g('price', '$59.00');
  return `<!doctype html><html><head><title>${g('title', 'Acme Pour-Over Kettle | Kitchen Co')}</title>
<meta name="csrf-token" content="${g('metacsrf', 'aaa')}"><script>window.x="${g('script','1')}"</script></head><body class="${g('bodyClass','product')}">
${g('topbar', '<div class="topbar">Free shipping over $50</div>')}
<header><a href="/"><img src="${g('logo', '/static/logo.png')}" alt="Kitchen Co"></a>
<nav><a href="/kettles">Kettles</a><a href="/mugs">Mugs</a><a href="/sale">Sale</a><a href="/help">Help</a></nav>
<form action="/search">${g('headerForm', '<input type="search" name="q">')}</form>
<a href="${g('cartHref', '/cart')}">Cart (<span>0</span>)</a></header>
${g('aboveMain', '')}
<main><div class="breadcrumbs"><a href="/">Home</a> / <a href="/kettles">Kettles</a></div>
<div class="gallery"><img src="${g('img', '/img/kettle-front.jpg')}" alt="Kettle front"><img src="/img/kettle-side.jpg" alt="Kettle side"></div>
<h1>${g('h1', 'Acme Pour-Over Kettle')}</h1>
<div class="rating">${g('rating', '<span>4.6 out of 5</span> <a href="#reviews">1,204 reviews</a>')}</div>
${g('preh2', '')}
${g('h2', '<h2>Price</h2>')}
${g('prePrice', '')}
${g('priceBlock', `<p class="${g('priceClass', 'price')}">Price: ${price}</p>`)}
${g('stock', '<p>In stock. Ships from our warehouse.</p>')}
<form action="/cart/add" method="post">${g('cartForm', '<input type="hidden" name="sku" value="KT-100">')}<button>Add to cart</button></form>
<h2>Description</h2>
<p>A gooseneck kettle made from brushed stainless steel with a comfortable handle and a precise spout for slow, even pouring over coffee grounds or tea leaves.</p>
<p>Holds one litre, works on gas, electric and induction hobs, and the built-in thermometer reads the water temperature at a glance.</p>
<h2>Specifications</h2><ul><li>Capacity: 1 litre</li><li>Material: stainless steel</li><li>Weight: 620 g</li></ul>
<div class="product-carousel"><h2>${g('recHeading', 'Customers also bought')}</h2>${g('recs', '<div><a href="/p/mug">Stoneware Mug</a> <span>$14.00</span></div><div><a href="/p/filter">Paper Filters</a> <span>$6.00</span></div>')}</div>
<h2>Reviews</h2>${g('reviews', '<div class="review"><p>Great kettle, pours nicely. Posted 3 December.</p></div>')}
</main><footer><p>${g('footer', '© 2026 Kitchen Co')}</p></footer></body></html>`;
};

const tok = (n: number) => (n ? 'f9Qa1bZ7' : 'Xk2LmP0q');
export interface S { id: string; group: string; before: O; after: O; heading?: string; kind?: 'drop' | 'swap' | 'nochange' }
const drop = (id: string, group: string, b: O = {}, a: O = {}, heading?: string): S => ({
  id, group, before: { price: '$59.00', ...b }, after: { price: '$49.00', ...a }, heading, kind: 'drop'
});
const same = (id: string, group: string, o: O, a: O = o, heading?: string) => drop(id, group, o, a, heading);
const both = (k: string, f: (n: number) => any, id: string, group: string, heading?: string) =>
  drop(id, group, { [k]: f(0) }, { [k]: f(1) }, heading);

export const scenarios: S[] = [
  drop('clean drop', 'control'),
  drop('only cart/footer changes', 'control', {}, { footer: '© 2026 Kitchen Co · v2' }),
  both('recs', (n) => `<div><a href="/p/${n ? 'scale' : 'mug'}">${n ? 'Coffee Scale' : 'Stoneware Mug'}</a> <span>$${n ? 22 : 14}.00</span></div>`, 'recs carousel below rotates', 'control'),
  both('reviews', (n) => `<p>${n ? 'Love it. Posted today.' : 'Good. Posted 3 December.'}</p>`, 'new review text below', 'control'),
  both('rating', (n) => `<span>4.6 out of 5</span> <a href="#r">${n ? '1,210' : '1,204'} reviews</a>`, 'review count "N reviews"', 'control'),
  both('cartHref', (n) => `/cart?sid=${tok(n)}`, 'session id in link query', 'control'),
  both('metacsrf', tok, 'CSRF in <meta> + script', 'control'),

  both('stock', (n) => `<p>Only ${n ? 9 : 12} left in stock</p>`, 'stock count below price (in section)', 'stock/date'),
  both('prePrice', (n) => `<p>Only ${n ? 9 : 12} left in stock</p>`, 'stock count above price', 'stock/date'),
  both('stock', (n) => `<p>Order now, get it by ${n ? 'Wed, 23' : 'Tue, 22'} December</p>`, 'delivery date below price', 'stock/date'),
  both('topbar', (n) => `<div>Order by ${n ? 'Wednesday' : 'Tuesday'} for holiday delivery</div>`, 'top bar day text', 'stock/date'),
  both('preh2', (n) => `<div class="meta">Updated ${n ? 'today' : '3 days ago'}</div>`, '"Updated today" text', 'stock/date'),
  both('preh2', (n) => `<p>${n ? 31 : 23} people are viewing this</p>`, 'viewer counter', 'stock/date'),
  both('preh2', (n) => `<span>${n ? '1,310' : '1,240'} sold</span>`, '"N sold" counter', 'stock/date'),
  both('rating', (n) => `<span>4.${n ? 7 : 6}</span> (<span>${n ? '1,210' : '1,204'}</span>)`, 'rating without word "reviews"', 'stock/date'),
  both('rating', (n) => `<span>4.6 out of 5</span> <span>${n ? '1,210' : '1,204'} global ratings</span>`, '"N global ratings"', 'stock/date'),

  drop('"Sale" badge appears', 'sale label', {}, { preh2: '<span class="badge">Sale</span>' }),
  drop('"Was $59" added', 'sale label', {}, { priceBlock: '<p class="price"><s>Was: $59.00</s> Now: $49.00</p>' }),
  drop('"Save 17%" added', 'sale label', {}, { stock: '<p>You save 17%</p><p>In stock. Ships from our warehouse.</p>' }),
  drop('sale banner above header', 'sale label', {}, { topbar: '<div class="topbar">Winter sale ends Sunday!</div>' }),
  drop('h1-level "Deal" label', 'sale label', {}, { prePrice: '<p>Limited time deal</p>' }),
  drop('title gains "Sale"', 'sale label', {}, { title: 'SALE: Acme Pour-Over Kettle | Kitchen Co' }),
  drop('price in <title>', 'sale label', { title: 'Acme Kettle - $59.00 | Kitchen Co' }, { title: 'Acme Kettle - $49.00 | Kitchen Co' }),
  drop('Was/Now both present, Now drops', 'sale label', { priceBlock: '<p>Was: $69.00 Now: $59.00</p>' }, { priceBlock: '<p>Was: $69.00 Now: $49.00</p>' }),

  both('headerForm', (n) => `<input type="hidden" name="authenticity_token" value="${tok(n)}"><input name="q">`, 'CSRF hidden input (header form)', 'tokens'),
  both('cartForm', (n) => `<input type="hidden" name="_token" value="${tok(n)}">`, 'CSRF hidden input (add-to-cart, after price)', 'tokens'),
  both('cartHref', (n) => `/s/${tok(n)}/cart`, 'session id in link path', 'tokens'),
  both('cartHref', (n) => `/cart;jsessionid=${tok(n)}`, ';jsessionid in link path', 'tokens'),
  both('logo', (n) => `/static/logo.png?v=${n ? 1735 : 1734}`, 'cache-busting ?v= on logo', 'tokens'),
  both('img', (n) => `/img/kettle-front.jpg?ts=${n ? 1798000000 : 1797000000}`, 'cache-busting ?ts= on product image', 'tokens'),
  both('logo', (n) => `/static/logo.${n ? '9f8e7d' : '1a2b3c'}.png`, 'hashed asset filename (redeploy)', 'tokens'),
  both('img', (n) => `https://cdn.example.com/k.jpg?sig=${tok(n)}&exp=${n}`, 'signed CDN image URL', 'tokens'),
  both('preh2', (n) => `<div aria-label="Offer ${tok(n)}" title="w-${tok(n)}">Fast delivery</div>`, 'random id in aria-label/title', 'tokens'),

  both('aboveMain', (n) => `<div class="ad-unit"><a href="/ads/${n ? 'b' : 'a'}"><img src="/ads/${n ? 'b' : 'a'}.jpg" alt="Ad ${n}"></a></div>`, 'ad unit (class "ad-unit") rotates', 'ads/carousel'),
  both('aboveMain', (n) => `<div class="ad-slot"><img src="/ads/${n}.jpg"></div>`, 'ad slot (class "ad-slot") rotates', 'control'),
  both('aboveMain', (n) => `<div class="promo"><p>${n ? 'Gift cards available' : 'Join rewards today'}</p></div>`, 'promo banner text rotates', 'ads/carousel'),
  both('aboveMain', (n) => `<div class="hero"><div class="slide${n ? '' : ' active'}">New mugs</div><div class="slide${n ? ' active' : ''}">Tea week</div></div>`, 'hero carousel active slide moves', 'ads/carousel'),
  both('aboveMain', (n) => `<div class="recently-viewed"><a href="/p/${n ? 'scale' : 'mug'}">${n ? 'Scale' : 'Mug'}</a></div>`, 'recently-viewed strip above', 'ads/carousel'),
  both('recHeading', (n) => (n ? 'Recommended for you' : 'Customers also bought'), 'later rec heading changes (not next)', 'control'),

  drop('class="current-price" on price', 'markup', { priceClass: 'current-price' }, { priceClass: 'current-price' }),
  drop('class="price current"', 'markup', { priceClass: 'price current' }, { priceClass: 'price current' }),
  drop('price wrapper aria-label has price', 'markup', { preh2: '<div aria-label="Price $59.00"></div>' }, { preh2: '<div aria-label="Price $49.00"></div>' }),
  drop('hidden input carries price', 'markup', { cartForm: '', prePrice: '<input type="hidden" name="price" value="59.00">' }, { cartForm: '', prePrice: '<input type="hidden" name="price" value="49.00">' }),
  drop('"Add to cart - $59" aria-label above', 'markup', { preh2: '<button aria-label="Add to cart for $59.00">Add</button>' }, { preh2: '<button aria-label="Add to cart for $49.00">Add</button>' }),
  drop('monthly instalment text updates', 'control', { stock: '<p>or 4 payments: $14.75</p>' }, { stock: '<p>or 4 payments: $12.25</p>' }),
  drop('unit price "($5.90 / 100 ml)"', 'markup', { priceBlock: '<p>Price: $59.00 ($5.90 / 100 ml)</p>' }, { priceBlock: '<p>Price: $49.00 ($4.90 / 100 ml)</p>' }),
  drop('h2 has sr-only/aria-hidden icon', 'markup', { h2: '<h2>Price<span aria-hidden="true"> ¶</span></h2>' }, { h2: '<h2>Price<span aria-hidden="true"> ¶</span></h2>' }),
  drop('header repeats heading "Price"', 'markup', { aboveMain: '<div class="filters"><h4>Price</h4><ul><li>Under $20</li></ul></div>' }, { aboveMain: '<div class="filters"><h4>Price</h4><ul><li>Under $20</li></ul></div>' }),

  // Watched section is the product's own h1 section, price in it
  drop('[h1 section] clean', 'h1 layout', { h2: '' }, { h2: '' }, 'Acme Pour-Over Kettle'),
  drop('[h1 section] stock count changes', 'h1 layout', { h2: '', stock: '<p>Only 12 left</p>' }, { h2: '', stock: '<p>Only 9 left</p>' }, 'Acme Pour-Over Kettle'),
  // price-only section
  drop('[price-only section] clean', 'price only', { priceBlock: '<p>$59.00</p>', stock: '' }, { priceBlock: '<p>$49.00</p>', stock: '' }),
  drop('[price-only] + viewer counter', 'price only', { priceBlock: '<p>$59.00</p>', stock: '', preh2: '<p>23 viewing</p>' }, { priceBlock: '<p>$49.00</p>', stock: '', preh2: '<p>31 viewing</p>' }),
  drop('euro format 59,00 €', 'control', { price: '59,00 €' }, { price: '49,00 €' }),

  { id: 'SWAP: product swapped under same h1/title', group: 'swap', kind: 'swap', before: { priceBlock: '<div>Model A</div><p>Price: $59.00</p>' }, after: { priceBlock: '<div>Model B</div><p>Price: $19.00</p>' } },
  { id: 'SWAP: variant picked via class="on"', group: 'swap', kind: 'swap', before: { priceBlock: '<ul><li class="on">1 L</li><li>0.5 L</li></ul><p>Price: $59.00</p>' }, after: { priceBlock: '<ul><li>1 L</li><li class="on">0.5 L</li></ul><p>Price: $39.00</p>' } },
  { id: 'SWAP: variant in data-attr', group: 'swap', kind: 'swap', before: { priceBlock: '<div data-variant="1L"></div><p>Price: $59.00</p>' }, after: { priceBlock: '<div data-variant="0.5L"></div><p>Price: $39.00</p>' } }
];

/* A second set, written separately from the first. */
export type C = [string, O, O];
const st = (x: string) => ({ stock: `<p>${x}</p>` });
const pre = (x: string) => ({ prePrice: `<p>${x}</p>` });
const pb = (x: string) => ({ priceBlock: x });
export const extraDrops: C[] = [
  ['selling fast appears', {}, st('Selling fast!')],
  ['hurry, ends tonight', {}, st('Hurry, offer ends tonight.')],
  ['lowest price in 30 days', {}, st('Lowest price in 30 days')],
  ['"New low price!" badge', {}, pre('New low price!')],
  ['"Just N remaining"', st('Hurry! Just 5 remaining'), st('Hurry! Just 2 remaining')],
  ['countdown timer', pre('Ends in 02:14:09'), pre('Ends in 01:13:55')],
  ['member saving added', {}, st('Members save an extra 5%')],
  ['stock wording changes', st('In stock. Ships from our warehouse.'), st('Only a few left. Ships from our warehouse.')],
  ['"previously $59" added', {}, pb('<p>Price: $49.00 (previously $59.00)</p>')],
  ['"RRP $59" added', {}, pb('<p>Price: $49.00 RRP $59.00</p>')]
];
export const extraSwaps: C[] = [
  ['plain div name above the price heading', { preh2: '<div>Model A</div>' }, { preh2: '<div>Model B</div>' }],
  ['name only in title, h1 generic', { h1: 'Shop', title: 'Kettle A' }, { h1: 'Shop', title: 'Kettle B' }],
  ['image without alt', pb('<img src="/a.jpg"><p>Price: $59.00</p>'), pb('<img src="/b.jpg"><p>Price: $19.00</p>')],
  ['link address only', pb('<a href="/p/a">Details</a><p>Price: $59.00</p>'), pb('<a href="/p/b">Details</a><p>Price: $19.00</p>')],
  ['name reads like a notice', pre('Delivery Van Toy'), pre('Delivery Truck Toy')],
  ['name in a button', pb('<button>Model A</button><p>Price: $59.00</p>'), pb('<button>Model B</button><p>Price: $19.00</p>')],
  ['variant by custom class', pb('<ul><li class="sel">1 L</li><li>0.5 L</li></ul><p>Price: $59.00</p>'), pb('<ul><li>1 L</li><li class="sel">0.5 L</li></ul><p>Price: $19.00</p>')],
  ['name is only digits', pre('5000'), pre('3000')],
  ['name made of price words', pre('Special'), pre('Deal')],
  ['name in aside', pb('<aside>Model A</aside><p>Price: $59.00</p>'), pb('<aside>Model B</aside><p>Price: $19.00</p>')],
  ['name below the price under a new heading', { stock: '<h3>Model A</h3>', h2: '<h2>Price</h2>' }, { stock: '<h3>Model B</h3>', h2: '<h2>Price</h2>' }]
];

