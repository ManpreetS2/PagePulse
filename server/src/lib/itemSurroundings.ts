/**
 * What the page says about a confirmed item outside the block that ties its
 * name to its price: which size, plan or tax option is picked, its product
 * code, and nearby lines saying the price or product is for something else.
 *
 * Holding back a real price drop is worse than one extra alert. So each rule
 * needs positive evidence that the sign is about this item, and anything
 * unclear (another widget, a side offer, a stock count) is ignored.
 */
import { BLOCK, TEXT_CAP, type TreeNode } from './htmlTree.js';
import { findPrices } from './priceText.js';
import { sha256 } from './textUtils.js';

/** One set of product options: the picked one and all of them as short hashes, and what sort of choice it is. */
type Pick = [picked: string, all: string[], kind: string];
export interface Surroundings {
  picks: Pick[];
  /** Product codes that appear once: field name and hashed value. */
  codes: Record<string, string>;
  /** Written choices such as "Size: Large", in plain words. */
  labels: Record<string, string>;
  /** Lines that change what the price is for. */
  says: string[];
}

/** The part of the page already compared word for word: parts first..last of parent. */
export interface Compared {
  parent: TreeNode;
  first: string | TreeNode;
  last: string | TreeNode;
}

const MAX_GROUPS = 30;
const MAX_OPTIONS = 50;
const MAX_VISITS = 2000;
const MAX_LINE = 160;
/** As in item.ts: deeper than this is not looked at, which keeps hostile nesting cheap. */
const MAX_DEPTH = 100;
const MAX_SIBLINGS = 200;

const short = (text: string) => sha256(text).slice(0, 10);
const isShown = (n: TreeNode) => !n.hidden && !n.struck;
const remember = (test: (n: TreeNode) => boolean) => {
  const known = new WeakMap<TreeNode, boolean>();
  return (n: TreeNode): boolean => {
    let answer = known.get(n);
    if (answer === undefined) known.set(n, (answer = test(n)));
    return answer;
  };
};
const hasPrice = remember((n) => n.text.length > TEXT_CAP || findPrices(n.text).length > 0);

function insideAny(n: TreeNode | null, ...tags: string[]): boolean {
  for (; n; n = n.parent) if (tags.includes(n.tag)) return true;
  return false;
}

/** Same tag, and a class in common if they have any. */
const alike = (a: TreeNode, b: TreeNode) =>
  a.tag === b.tag && (a.classes.length + b.classes.length === 0 || a.classes.some((c) => b.classes.includes(c)));

/** An element repeated beside another like it, both with prices: one item of several. */
const isCard = remember((n) => {
  if (!n.parent || n.parent.children.length > MAX_SIBLINGS || !hasPrice(n)) return false;
  return n.parent.children.some((s) => s !== n && alike(s, n) && isShown(s) && hasPrice(s));
});

/** Is this inside the card of an item other than the confirmed one? */
function inOtherCard(n: TreeNode, own: Set<TreeNode>): boolean {
  for (let x = n.parent; x && !own.has(x); x = x.parent) if (isCard(x)) return true;
  return false;
}

/** Widgets that are not about the product itself. */
const ELSEWHERE = /review|rating|testimonial|related|recommend|upsell|cross-?sell|bought|similar|newsletter|subscri|deliver|shipping|return|hours|faq|carousel|slide|banner|swiper|theme|filter|sort|guide|chart/i;
const LABELS_ELSEWHERE = /\b(parcel|guide|chart|text|font|theme|review|sort|filter|deliver|shipping|newsletter|gift|wrap|your|returns?)/i;

/** Is this in a part of the page that is about something else? The item's own ancestors do not count. */
function isElsewhere(n: TreeNode, own: Set<TreeNode>): boolean {
  for (let x: TreeNode | null = n; x && !own.has(x); x = x.parent) {
    if (x.tag === 'nav' || ELSEWHERE.test(`${x.classes.join(' ')} ${x.id}`)) return true;
  }
  return inOtherCard(n, own);
}

/* ------------------------------ the choices ------------------------------ */

const SIZE = /^(?:(?:kids|youth|adult|men['’]?s|women['’]?s)\s+)?(?:(?:x{1,3}|\dx)[- ]?(?:s|l|small|large)|s|m|l|small|medium|large|(?:pack|set|box|case) of \d+|\d+[- ]?(?:pack|count|pcs|pieces)|single|pair|(?:twin|double|triple)(?: pack)?|\d+(?:[.,]\d+)?\s?(?:ml|cl|l|litres?|liters?|g|kg|oz|lb|gb|tb|cm|mm|m|in|ft))$/;
const COLOUR = /^(?:(?:light|dark|pale|deep|bright|matt?e?|gloss)\s+)?(?:black|white|grey|gray|silver|gold|brass|bronze|copper|chrome|red|blue|navy|teal|green|olive|yellow|orange|pink|purple|brown|beige|cream|tan)$/;
const NEW = /^(?:brand )?new$/;
const NOT_NEW = /^(?:(?:certified|seller|manufacturer|factory)\s+)*(?:used|refurbished|refurb|pre-?owned|renewed|reconditioned|open[- ]box|second[- ]hand|ex[- ]display)(?:\s*[-–—,:]?\s*\(?(?:like new|(?:very )?good|excellent|fair|acceptable|grade [a-c])\)?)?$/;
const TAX = /^(?:prices? )?(?:inc|incl|including|include|ex|excl|excluding|exclude|with|without)\.? (?:vat|gst|tax)$/;
const BILLING = /^(?:(?:billed|pay|paid) )?(?:monthly|annual|annually|yearly)(?: billing)?$/;
const BUYING = /^(?:buy|rent|hire|lease)$/;

/** Sorts of choice that say which product or price this is, recognised by the option's own words. */
function kindOf(option: string): string | null {
  if (SIZE.test(option)) return 'size';
  if (COLOUR.test(option)) return 'colour';
  if (NEW.test(option) || NOT_NEW.test(option)) return 'condition';
  if (BUYING.test(option)) return 'buying';
  if (TAX.test(option)) return 'tax';
  if (BILLING.test(option)) return 'billing';
  return null;
}
/** These set the price of the whole page, wherever the switch is. The rest only count beside the item. */
const PAGE_WIDE = new Set(['tax', 'billing']);

/** "Large (6 left)", "Large - in stock" and "Large, only 2 left" are all Large. */
const withoutStock = (text: string): string =>
  text
    .replace(/[([].*$/, '')
    .replace(/\s*[-–—,;:|]?\s*\b(?:(?:only|just|last|low|in|out of|sold|back|un)\b.*|\d+ (?:left|available|remaining|in stock).*|stock\b.*|available\b.*|unavailable\b.*|selected\b.*)$/, '')
    .replace(/[\s\-–—,;:|]+$/, '')
    .trim();

/* ---------------------------- picked options ---------------------------- */

const OPTION = new Set(['li', 'button', 'label', 'option', 'a']);
const PICKED_CLASS = /^(?!.*(?:^|[-_])(?:not|un|in|non)[-_]?(?:active|selected|checked)).*(?:^|[-_])(?:on|sel|active|selected|current|checked|picked|chosen)$/i;
/** A label or class naming what is being chosen. */
const CHOICE_LABEL = /^(?:(?:choose|select|pick)\s+(?:a |an |the |your )?)?(size|colou?r|storage|capacity|pack(?: size)?|variant|finish|flavou?r|condition|edition)s?\s*:?$/i;
const CHOICE_CLASS = /^(?:product-|item-)?(?:sizes?|colou?rs?|swatch(?:es)?|variants?)(?:-(?:picker|list|options?|select|selector|choices))?$/i;

const ticked = (n: TreeNode): boolean =>
  n.attrs.has('checked') ||
  n.attrs.has('selected') ||
  ['aria-checked', 'aria-selected', 'aria-pressed', 'aria-current'].some((a) => n.attrs.get(a) === 'true');
const classPicked = (n: TreeNode): boolean => n.classes.some((c) => PICKED_CLASS.test(c));

/** An option's words without its price or stock, which may change by themselves. */
function optionText(n: TreeNode): string {
  let text = n.text;
  for (const p of findPrices(text)) text = text.replace(p.raw, '');
  return withoutStock(text.replace(/\s+/g, ' ').trim().toLowerCase()) || n.children[0]?.alt.toLowerCase() || n.attrs.get('value')?.toLowerCase() || '';
}

/** The words just before a set of options, or its own legend. */
function labelBefore(box: TreeNode): string {
  const own = box.children[0];
  if (own && !OPTION.has(own.tag) && own.text) return own.text;
  const siblings = box.parent?.children ?? [];
  for (let i = box.index - 1; i >= 0; i--) if (isShown(siblings[i]!) && siblings[i]!.text) return siblings[i]!.text;
  return '';
}

function contains(box: TreeNode, n: TreeNode | null): boolean {
  while (n && n !== box) n = n.parent;
  return n === box;
}

/** Is `box` in the item's own part of the page: no other heading in between? */
function besideItem(box: TreeNode, name: TreeNode, own: Set<TreeNode>): boolean {
  for (let x: TreeNode | null = box; x && !own.has(x); x = x.parent) if (['header', 'footer', 'aside'].includes(x.tag)) return false;
  const heading = box.heading;
  return heading === name.heading || heading === null || CHOICE_LABEL.test(heading.text);
}

function readPicks(nodes: TreeNode[], name: TreeNode, own: Set<TreeNode>): Pick[] {
  const picks: Pick[] = [];
  const add = (options: TreeNode[], isOn: (n: TreeNode) => boolean, textOf: (n: TreeNode) => string, box: TreeNode, field: string): void => {
    if (picks.length >= MAX_GROUPS || options.length < 2 || options.length > MAX_OPTIONS) return;
    const picked = options.filter(isOn);
    if (picked.length !== 1) return;
    const texts = options.map(textOf);
    // Without a name of its own, an option cannot be recognised next time.
    if (texts.some((t) => !t || t.length > 80) || new Set(texts).size !== texts.length) return;
    const label = labelBefore(box);
    if (ELSEWHERE.test(field) || (label.length <= 60 && LABELS_ELSEWHERE.test(label)) || isElsewhere(box, own)) return;
    const labelled = CHOICE_LABEL.test(label) || [...box.classes, field].some((c) => CHOICE_CLASS.test(c));
    const kind = labelled ? 'labelled' : kindOf(textOf(picked[0]!));
    if (!kind || (!PAGE_WIDE.has(kind) && !besideItem(box, name, own))) return;
    picks.push([short(textOf(picked[0]!)), texts.map(short), kind]);
  };

  const inputs = new Map<string, TreeNode[]>();
  for (const parent of nodes) {
    if (!isShown(parent) || parent.depth > MAX_DEPTH) continue;
    const field = parent.attrs.get('name') ?? '';
    if (parent.tag === 'input' && field) {
      const group = inputs.get(field);
      if (group) group.push(parent);
      else inputs.set(field, [parent]);
    }
    const groups = new Map<string, TreeNode[]>();
    for (const c of parent.children) {
      if (!OPTION.has(c.tag) || !isShown(c)) continue;
      const group = groups.get(c.tag);
      if (group) group.push(c);
      else groups.set(c.tag, [c]);
    }
    for (const group of groups.values()) {
      const explicit = (n: TreeNode) => ticked(n) || n.children.some(ticked);
      const input = group[0]!.children.find((c) => c.tag === 'input');
      add(group, group.some(explicit) ? explicit : classPicked, optionText, parent, field || (input?.attrs.get('name') ?? ''));
    }
  }
  // Radio buttons share a name, however they are wrapped.
  for (const [field, group] of inputs) {
    if (group.length < 2 || group.length > MAX_OPTIONS) continue;
    let box = group[0]!.parent!;
    while (box.parent && !contains(box, group.at(-1)!)) box = box.parent;
    add(group, ticked, (n) => (n.attrs.get('value') ?? '').toLowerCase(), box, field);
  }
  return picks;
}

/* ----------------------------- product codes ----------------------------- */

const CODE = /^(?:sku|mpn|gtin|productid|(?:product|variant)[-_](?:id|code))$/i;
const CODE_VALUE = /^[\w-]{1,40}$/;
const BUY = /^(?:add to (?:cart|basket|bag)|buy(?: it)?(?: now)?|order(?: now)?|pre-?order|check ?out)$/i;
const CODE_LINE = /^(?:sku|ref(?:erence)?|(?:item|product|article|model)?\s*(?:code|no|number|id)|mpn|gtin)?\s*[.:#]?\s*$/i;

/** The item's own code: in a form that only buys, or on a line that only gives the code. */
function isOwnCode(n: TreeNode): boolean {
  if (n.tag !== 'input') return CODE_LINE.test((n.parent!.text.length <= 80 ? n.parent!.text : n.text + '?').replace(n.text, ''));
  let form = n.parent;
  while (form && form.tag !== 'form') form = form.parent;
  if (!form || form.text.length > TEXT_CAP) return false;
  return BUY.test(form.text);
}

function readCodes(nodes: TreeNode[], name: TreeNode, own: Set<TreeNode>): Record<string, string> {
  const found = new Map<string, Set<string>>();
  for (const n of nodes) {
    if (!isShown(n) || n.depth > MAX_DEPTH || !n.parent) continue;
    const field = n.tag === 'input' ? (n.attrs.get('name') ?? '') : n.itemprop;
    const value = n.tag === 'input' ? (n.attrs.get('value') ?? '') : n.text;
    if (!CODE.test(field) || !CODE_VALUE.test(value)) continue;
    if (!besideItem(n, name, own) || !isOwnCode(n) || isElsewhere(n, own)) continue;
    const values = found.get(field) ?? new Set();
    values.add(value);
    found.set(field, values);
  }
  // Several values under one name are a list to choose from, not this item's code.
  return Object.fromEntries([...found].filter(([, values]) => values.size === 1).map(([field, [value]]) => [field.toLowerCase(), short(value!)]));
}

/* ----------------------------- nearby lines ------------------------------ */

const UNIT = '(hour|day|night|week|month|year|person|adult|child|guest|head|metre|meter|foot|kg|lb)';
/** Words that make a line a statement about the price: "All prices are now …". */
const PRICE = '(?:(?:all|our|the|this)\\s+)?(?:prices?|rates?|price)(?:\\s+(?:is|are|now|shown|listed|quoted|given|here))*\\s*:?';
const PER_UNIT = new RegExp(`^(?:${PRICE}\\s*(?:per|a|an|each|every|by the)|per)\\s+${UNIT}(?:\\s+(?:from now(?: on)?|only))?\\.?$`);
const BILLED = /^(?:(?:prices?|rates?)\s+)?(?:(?:is|are)\s+)?(?:billed|charged|paid)\s+(hourly|daily|nightly|weekly|monthly|yearly|annually)(?:\s+for \d+ \w+)?\.?$/;
const PERIOD_PRICE = /^(hourly|daily|nightly|weekly|monthly|yearly|annual|rental|hire|deposit)\s+(?:prices?|rates?|only)\.?$/;
const NO_TAX = new RegExp(
  `^(?:${PRICE}\\s*)?(?:excl?\\.?|excludes?|excluding|exclusive of|ex\\.?|without|plus|do(?:es)? not include|not including)\\s+(?:\\d+%\\s*)?(?:vat|gst|iva|mwst|(?:sales )?tax(?:es)?)\\.?$`
);
/** A bare "Used" or "Open box" can be a side offer; these words on a line alone describe the item shown. */
const CONDITION_BADGE = /^(?:(?:certified|seller|manufacturer|factory)\s+)*(?:refurbished|ex[- ]display)\.?$/;
/** An unnamed "Replaced by …" must name a product (a capital letter), and a named subject must be this item. */
const REPLACED = /^(?:discontinued\W+)?(.*?)\s*(?:\b(?:has been|is now|was)\s+)?(?:now\s+)?\b(?:replaced|superseded|succeeded) by (?:the |our )?(.+)$/i;
const THIS_ITEM = /^(?:this|the)(?: (?:item|product|model|version))?$/i;
const NOT_A_PRODUCT = /\b(?:this|these|packag\w*|wrap\w*|box|chat|email|phone|app|clear\w*|reduc\w*|remaining|last few|while stocks)\b/i;
const SHOWING = /^(?:you(?:'re|’re| are)\s+)?(?:now\s+|currently\s+)*(?:showing|viewing|pictured)\s*:\s*(.+?)\.?$/i;
const LABEL = /^(size|colou?r|capacity|storage|pack(?: size)?|condition)\s*:\s*(.{1,60})$/;
const VAGUE = /\b(?:select|choose|various|assorted|mixed|multi\w*|any|all|as shown|new|see|more|and|or)\b/;

const wordsOf = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

function namesAnotherProduct(line: string, itemName: string): boolean {
  const own = wordsOf(itemName);
  let m = line.match(REPLACED);
  if (m) {
    const subject = m[1]!.replace(/[\s.:,;–—-]+$/, '').trim();
    const by = m[2]!;
    if (NOT_A_PRODUCT.test(by)) return false;
    if (!subject) return /^[\p{Lu}\d]/u.test(by);
    // "This model", or the item's name or the start of it.
    const named = wordsOf(subject.replace(/^the /i, ''));
    return THIS_ITEM.test(subject) || (named.length > 0 && named.every((w, i) => w === own[i]));
  }
  // "Now showing: Tern stove" on a page for a stove: the same sort of thing, under another name.
  m = line.match(SHOWING);
  if (!m) return false;
  const shown = wordsOf(m[1]!);
  return shown.length > 1 && shown.at(-1) === own.at(-1) && shown.some((w) => !own.includes(w)) && !own.every((w) => shown.includes(w));
}

/** The choice a line such as "Size: Large (6 left)" states, or null when it is not clearly one. */
function choiceIn(line: string): [string, string] | null {
  const m = line.match(LABEL);
  if (!m) return null;
  const label = m[1]!.replace('colour', 'color');
  const value = withoutStock(m[2]!);
  if (label === 'color') return /^\p{L}+(?: \p{L}+)?$/u.test(value) && !VAGUE.test(value) ? [label, value] : null;
  const kind = kindOf(value);
  return kind === (label === 'condition' ? 'condition' : 'size') ? [label, value] : null;
}

/** What a line says about the price or product, or null. Reworded lines that mean the same read the same. */
function meaning(line: string, itemName: string): string | null {
  const text = line.toLowerCase();
  let m: RegExpMatchArray | null;
  if ((m = text.match(PER_UNIT))) return `per ${m[1]}`;
  if ((m = text.match(BILLED)) || (m = text.match(PERIOD_PRICE))) return `period ${m[1]}`;
  if (NO_TAX.test(text)) return 'without tax';
  if (CONDITION_BADGE.test(text) || (text.startsWith('condition') && NOT_NEW.test(text.replace(/^condition\s*:\s*/, '')))) return 'not new';
  return namesAnotherProduct(line, itemName) ? 'another product' : null;
}

/** Lines of text in an element, up to its first heading; true when one was met. */
function linesOf(start: TreeNode, budget: { left: number }, out: string[]): boolean {
  const todo = [start];
  while (todo.length && budget.left-- > 0) {
    const n = todo.pop()!;
    if (!isShown(n) || ['nav', 'header', 'footer', 'aside'].includes(n.tag)) continue;
    // Links, buttons and options lead elsewhere or are choices, not statements.
    if (OPTION.has(n.tag) || ELSEWHERE.test(`${n.classes.join(' ')} ${n.id}`)) continue;
    if (/^h[1-6]$/.test(n.tag)) return true;
    if (n.children.length === 1 && n.children[0]!.tag === 'a' && n.children[0]!.text === n.text) continue;
    if (n.children.some((c) => BLOCK.has(c.tag))) {
      for (const p of n.parts) if (typeof p === 'string') out.push(p);
      for (let i = n.children.length - 1; i >= 0; i--) todo.push(n.children[i]!);
    } else {
      out.push(n.text);
    }
  }
  return false;
}

/**
 * Lines around the compared part, outwards from it: back to the previous
 * heading and on to the next one, since text past a heading is about that.
 */
function nearbyLines(at: Compared, nameTag: string): string[] {
  const lines: string[] = [];
  const budget = { left: MAX_VISITS };
  let { parent, first, last } = at;
  let back = true;
  let on = true;
  for (let up = 0; up < MAX_DEPTH && budget.left > 0; up++) {
    const listing = first === last && typeof first !== 'string' && isCard(first) ? first.tag : null;
    const skip = (p: string | TreeNode) => typeof p !== 'string' && p.tag === listing;
    if (back) {
      const above: string[] = [];
      for (let i = parent.parts.indexOf(first) - 1; i >= 0 && budget.left > 0; i--) {
        const p = parent.parts[i]!;
        if (skip(p)) continue;
        if (typeof p === 'string') above.push(p);
        else if (linesOf(p, budget, above)) {
          back = false;
          // Under a heading like the item's own, the text belongs to that neighbour.
          if (p.tag === nameTag) above.length = 0;
          break;
        }
      }
      lines.push(...above);
    }
    if (on) {
      for (let i = parent.parts.lastIndexOf(last) + 1; i < parent.parts.length && budget.left > 0; i++) {
        const p = parent.parts[i]!;
        if (skip(p)) continue;
        if (typeof p === 'string') lines.push(p);
        else if (linesOf(p, budget, lines)) {
          on = false;
          break;
        }
      }
    }
    if (['main', 'body', '#root'].includes(parent.tag) || !parent.parent || !(back || on)) break;
    first = last = parent;
    parent = parent.parent;
  }
  return lines;
}

/* ------------------------------ read, compare ----------------------------- */

export function readSurroundings(nodes: TreeNode[], name: TreeNode, itemName: string, at: Compared): Surroundings {
  const own = new Set<TreeNode>();
  for (let x: TreeNode | null = at.parent; x; x = x.parent) own.add(x);
  for (const p of [at.first, at.last]) if (typeof p !== 'string') own.add(p);

  const lines = nearbyLines(at, name.tag);
  if (at.first === at.last && typeof at.first !== 'string' && at.first.tag === 'table') {
    for (const c of at.first.children) if (c.tag === 'caption' && isShown(c)) lines.push(c.text);
  }
  const says = new Set<string>();
  const labels: Record<string, string> = {};
  for (const raw of lines) {
    if (raw.length > 2000) continue;
    const line = raw.replace(/[\s\u00a0]+/g, ' ').trim();
    // A line with a price of its own is another offer, not a note on this one.
    if (!line || line.length > MAX_LINE || findPrices(line).length) continue;
    const said = meaning(line, itemName);
    if (said) says.add(said);
    const choice = choiceIn(line.toLowerCase());
    if (choice) labels[choice[0]] = choice[1];
  }
  return { picks: readPicks(nodes, name, own), codes: readCodes(nodes, name, own), labels, says: [...says].sort() };
}

/** Why a new price may be for something else than when the item was confirmed, or null. */
export function surroundingsChanged(was: Surroundings, now: Surroundings): string | null {
  for (const [picked, all, kind] of was.picks) {
    // The same set of options, recognised by both picks being in it before and after.
    const same = now.picks.filter(([other, options, sort]) => sort === kind && options.includes(picked) && all.includes(other));
    if (same.length && !same.some(([other]) => other === picked)) return 'a different option is picked on the page';
  }
  // "Oak" and "natural oak" may be the same choice.
  const same = (a: string[], b: string[]) => a.every((w) => b.includes(w)) || b.every((w) => a.includes(w));
  const moved = Object.keys(was.labels).some((k) => Object.hasOwn(now.labels, k) && !same(wordsOf(was.labels[k]!), wordsOf(now.labels[k]!)));
  if (moved) return 'a different option is picked on the page';
  if (Object.keys(was.codes).some((k) => Object.hasOwn(now.codes, k) && was.codes[k] !== now.codes[k])) return 'the product code on the page changed';
  if (was.says.join('|') !== now.says.join('|')) return 'a note near it about what the price is for changed';
  return null;
}
