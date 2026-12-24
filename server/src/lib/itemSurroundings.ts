/**
 * What the page says about a confirmed item outside the block that ties its
 * name to its price: which size, plan or tax option is picked, its product
 * code, and nearby lines saying the price or product is for something else.
 *
 * Only signs with a clear meaning are kept. Comparing all surrounding text
 * would silence most real price drops, as banners, dates and counters change
 * all the time. Anything not recognised here is ignored.
 */
import { BLOCK, TEXT_CAP, type TreeNode } from './htmlTree.js';
import { findPrices } from './priceText.js';
import { sha256 } from './textUtils.js';

/** One set of options: the picked one and all of them, as short hashes. */
type Pick = [picked: string, all: string[]];
export interface Surroundings {
  picks: Pick[];
  /** Product codes that appear once: field name and hashed value. */
  codes: Record<string, string>;
  /** Written choices such as "Size: Large". */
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

/* ---------------------------- picked options ---------------------------- */

const OPTION = new Set(['li', 'button', 'label', 'option', 'a']);
const PICKED_CLASS = /^(?!.*(?:^|[-_])(?:not|un|in|non)[-_]?(?:active|selected|checked)).*(?:^|[-_])(?:on|sel|active|selected|current|checked|picked|chosen)$/i;
const SLIDES = /carousel|slide|banner|swiper/i;

const ticked = (n: TreeNode): boolean =>
  n.attrs.has('checked') ||
  n.attrs.has('selected') ||
  ['aria-checked', 'aria-selected', 'aria-pressed', 'aria-current'].some((a) => n.attrs.get(a) === 'true');
const classPicked = (n: TreeNode): boolean => n.classes.some((c) => PICKED_CLASS.test(c));

/** An option's words without its price, which may change by itself. */
function optionText(n: TreeNode): string {
  let text = n.text;
  for (const p of findPrices(text)) text = text.replace(p.raw, '');
  return text.replace(/\s+/g, ' ').trim().toLowerCase() || n.children[0]?.alt || n.attrs.get('value') || '';
}

function pickOf(options: TreeNode[], isOn: (n: TreeNode) => boolean, textOf: (n: TreeNode) => string): Pick | null {
  if (options.length < 2 || options.length > MAX_OPTIONS) return null;
  const on = options.filter(isOn);
  if (on.length !== 1) return null;
  const texts = options.map(textOf);
  // Without a name of its own, an option cannot be recognised next time.
  if (texts.some((t) => !t || t.length > 80) || new Set(texts).size !== texts.length) return null;
  return [short(textOf(on[0]!)), texts.map(short)];
}

function readPicks(nodes: TreeNode[], own: Set<TreeNode>): Pick[] {
  const picks: Pick[] = [];
  const inputs = new Map<string, TreeNode[]>();
  for (const parent of nodes) {
    if (picks.length >= MAX_GROUPS) break;
    if (!isShown(parent) || parent.depth > MAX_DEPTH) continue;
    const name = parent.tag === 'input' ? parent.attrs.get('name') : undefined;
    if (name) {
      const group = inputs.get(name);
      if (group) group.push(parent);
      else inputs.set(name, [parent]);
    }
    const groups = new Map<string, TreeNode[]>();
    for (const c of parent.children) {
      if (!OPTION.has(c.tag) || !isShown(c)) continue;
      const group = groups.get(c.tag);
      if (group) group.push(c);
      else groups.set(c.tag, [c]);
    }
    for (const group of groups.values()) {
      const pick =
        pickOf(group, (n) => ticked(n) || n.children.some(ticked), optionText) ??
        (inMain(parent) ? pickOf(group, classPicked, optionText) : null);
      if (pick && !insideAny(parent, 'nav') && !inOtherCard(group[0]!, own)) picks.push(pick);
    }
  }
  // Radio buttons share a name, however they are wrapped.
  for (const group of inputs.values()) {
    if (picks.length >= MAX_GROUPS) break;
    const pick = pickOf(group, ticked, (n) => n.attrs.get('value') ?? '');
    if (pick && !inOtherCard(group[0]!, own)) picks.push(pick);
  }
  return picks;
}

/** A class alone also marks menus and rotating slides, so those places do not count. */
function inMain(n: TreeNode): boolean {
  for (let x: TreeNode | null = n; x; x = x.parent) {
    if (['nav', 'header', 'footer', 'aside'].includes(x.tag) || x.classes.some((c) => SLIDES.test(c))) return false;
    if (x.tag === 'main' || x.tag === 'body') return x.tag === 'main' || !x.children.some((c) => c.tag === 'main');
  }
  return true;
}

/* ----------------------------- product codes ----------------------------- */

const CODE = /^(sku|variant|product|item|gtin|mpn)([-_ ]?(id|code|number))?$/i;

function readCodes(nodes: TreeNode[], own: Set<TreeNode>): Record<string, string> {
  const found = new Map<string, Set<string>>();
  for (const n of nodes) {
    if (!isShown(n) || n.depth > MAX_DEPTH) continue;
    const pairs: Array<[string, string]> = [];
    if (n.tag === 'input') pairs.push([n.attrs.get('name') ?? '', n.attrs.get('value') ?? '']);
    if (n.itemprop && n.text.length <= 60) pairs.push([n.itemprop, n.text]);
    for (const [field, value] of pairs) {
      if (!CODE.test(field) || !value || inOtherCard(n, own)) continue;
      const values = found.get(field) ?? new Set();
      values.add(value);
      found.set(field, values);
    }
  }
  // Several values under one name are a list to choose from, not this item's code.
  return Object.fromEntries([...found].filter(([, values]) => values.size === 1).map(([field, [value]]) => [field.toLowerCase(), short(value!)]));
}

/* ----------------------------- nearby lines ------------------------------ */

const UNIT = '(hour|day|night|week|month|year|person|adult|child|guest|head|metre|meter|foot|kg|lb)';
/** Words that make a line a statement about the price: "All prices are now …". */
const PRICE = "(?:(?:all|our|the|this)\\s+)?(?:prices?|rates?|fees?|costs?|charges?)(?:\\s+(?:is|are|now|shown|listed|quoted|given|charged|here))*\\s*:?";
const PER_UNIT = new RegExp(`^(?:${PRICE}\\s*(?:per|a|an|each|every|by the)|per)\\s+${UNIT}\\b(?!\\s+(?:limit|max))`);
const BILLED = /^(?:(?:prices?|rates?|fees?)\s+)?(?:(?:is|are)\s+)?(?:billed|charged|paid)\s+(hourly|daily|nightly|weekly|monthly|yearly|annually)\b/;
const PERIOD_PRICE = /^(hourly|daily|nightly|weekly|monthly|yearly|annual|rental|hire|deposit)\s+(?:prices?|rates?|fees?|only)\.?$/;
const NO_TAX = new RegExp(
  `^(?:${PRICE}\\s*)?(?:excl?\\.?|excludes?|excluding|exclusive of|ex\\.?|before|without|plus|do(?:es)? not include|not including)\\s+(?:\\d+%\\s*)?(?:vat|gst|iva|mwst|(?:sales )?tax(?:es)?)\\b`
);
const CONDITION =
  /^(?:condition\s*:\s*)?(?:(?:certified|seller|manufacturer|factory|sold as)\s+)*(used|refurbished|refurb|pre-?owned|renewed|reconditioned|open[- ]box|second[- ]hand|ex[- ]display)(?:\s*[-–—:(,].*)?\.?$/;
/** "Being replaced" and "soon to be replaced" still describe the confirmed item. */
const REPLACED = /^(?:.{0,60}\b(?:has been|have been|is now|is|was)\s+|(?:.{0,30}[.:,–-]\s*)?(?:now\s+)?)(?:replaced|superseded|succeeded) by\s+(.+)$/;
const SHOWING = /^(?:you(?:'re|’re| are)\s+)?(?:now\s+|currently\s+)*(?:showing|viewing|displaying|selected|pictured)(?:\s+(?:item|product|model|size|colou?r|option|variant))?\s*:\s*(?![\s\d])(.+)$/;
const LABEL = /^(size|colou?r|style|finish|capacity|storage|pack(?: size)?|variant|option|edition|condition|model|billing|plan)\s*:\s*([^,/|]{1,60})$/;

/** What a line says about the price or product, or null. Reworded lines that mean the same read the same. */
function meaning(line: string, itemName: string): string | null {
  let m: RegExpMatchArray | null;
  if ((m = line.match(PER_UNIT))) return `per ${m[1]}`;
  if ((m = line.match(BILLED)) || (m = line.match(PERIOD_PRICE))) return `period ${m[1]}`;
  if (NO_TAX.test(line)) return 'without tax';
  if (CONDITION.test(line)) return 'not new';
  if ((m = line.match(REPLACED)) || (m = line.match(SHOWING))) {
    return m[1]!.includes(itemName) ? null : `other ${short(m[1]!)}`;
  }
  return null;
}

/** Lines of text in an element, up to its first heading; true when one was met. */
function linesOf(start: TreeNode, budget: { left: number }, out: string[]): boolean {
  const todo = [start];
  while (todo.length && budget.left-- > 0) {
    const n = todo.pop()!;
    if (!isShown(n) || ['nav', 'header', 'footer', 'aside'].includes(n.tag)) continue;
    if (/^h[1-6]$/.test(n.tag)) return true;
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
    const line = raw.replace(/[\s\u00a0]+/g, ' ').trim().toLowerCase();
    // A line with a price of its own is another offer, not a note on this one.
    if (!line || line.length > MAX_LINE || findPrices(line).length) continue;
    const said = meaning(line, itemName.toLowerCase());
    if (said) says.add(said);
    const label = line.match(LABEL);
    if (label) labels[label[1]!] = short(label[2]!);
  }
  return { picks: readPicks(nodes, own), codes: readCodes(nodes, own), labels, says: [...says].sort() };
}

/** Why a new price may be for something else than when the item was confirmed, or null. */
export function surroundingsChanged(was: Surroundings, now: Surroundings): string | null {
  for (const [picked, all] of was.picks) {
    // The same set of options, recognised by both picks being in it before and after.
    const same = now.picks.filter(([other, options]) => options.includes(picked) && all.includes(other));
    if (same.length && !same.some(([other]) => other === picked)) return 'a different option is picked on the page';
  }
  const differs = (a: Record<string, string>, b: Record<string, string>) =>
    Object.keys(a).some((k) => Object.hasOwn(b, k) && a[k] !== b[k]);
  if (differs(was.labels, now.labels)) return 'a different option is picked on the page';
  if (differs(was.codes, now.codes)) return 'the product code on the page changed';
  if (was.says.join('|') !== now.says.join('|')) return 'a note near it about what the price is for changed';
  return null;
}
