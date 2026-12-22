/**
 * "Confirm item and price": offer the names and prices on a page, remember the
 * two the user picked, and find exactly those again later.
 *
 * The name is found by its exact text, the price by where it sits relative to
 * the name. Anything doubtful is a problem for the user to look at, never a
 * guess.
 */
import { parseTree, TEXT_CAP, type TreeNode } from './htmlTree.js';
import { findPrices, type PriceToken } from './priceText.js';
import { sha256 } from './textUtils.js';

const NAME_CAP = 150;
const MAX_NAMES = 60;
const MAX_PRICES = 30;
const MAX_DEPTH = 100;
const MAX_SAME_NAME = 30;
const FRONTIER_CAP = 2000;
const MAX_MATCHES = 100;
/** A price's parent with less text than this is a wrapper around that price. */
const WRAPPER_CAP = 200;

export interface ItemCandidate {
  id: string;
  text: string;
  context: string;
}
export interface ItemCandidates {
  names: ItemCandidate[];
  prices: ItemCandidate[];
}

interface Step {
  t: string;
  c?: string[];
  i?: string;
}
interface NameLocator {
  v: 1;
  /** From the top of the page to the block holding both name and price. */
  home: Step[];
  /** From that block to the name. */
  rel: Step[];
  /** Section heading the block sits under ("" when none). */
  area: string;
}
interface PriceLocator {
  v: 1;
  rel: Step[];
  label: string;
  unit: string;
  /** Prices in the price element when confirmed. */
  count: number;
  /** Prices in its wrapper, or null when the parent is a large container. */
  near: number | null;
  heading: string;
  /**
   * Only for a price with no class, id or introducing words: its exact position
   * among like elements, since nothing else tells it from another price.
   */
  at: number[] | null;
}
export interface PriceValue {
  currency: string;
  amount: number;
  text: string;
}
/** Stored on the monitor row. */
export interface ItemColumns {
  itemName: string;
  itemNameLocator: string;
  itemPriceLocator: string;
  itemPrice: string;
}

export type ItemReading = { ok: true; price: PriceValue } | { ok: false; problem: string };

export class ItemSelectionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ItemSelectionError';
  }
}

interface Page {
  nodes: TreeNode[];
  prices: Map<TreeNode, PriceToken[]>;
}

function load(html: string): Page {
  return { nodes: parseTree(html), prices: new Map() };
}

function pricesIn(page: Page, node: TreeNode): PriceToken[] {
  let found = page.prices.get(node);
  if (!found) {
    // An element over the cap is a container; its text is cut off anyway.
    found = node.hidden || node.struck || node.text.length > TEXT_CAP || !/\d/.test(node.text) ? [] : findPrices(node.text);
    page.prices.set(node, found);
  }
  return found;
}

const nameText = (n: TreeNode): string => (n.tag === 'img' ? n.alt : n.text);
const isShown = (n: TreeNode): boolean => !n.hidden && !n.struck;

function step(n: TreeNode): Step {
  return { t: n.tag, ...(n.classes.length ? { c: n.classes } : {}), ...(n.id ? { i: n.id } : {}) };
}
/** Added classes are fine; a lost class or a different id is not. */
function fits(n: TreeNode, s: Step): boolean {
  return (!s.i || n.id === s.i) && (s.c ?? []).every((c) => n.classes.includes(c));
}

/** Ancestors from the top of the page down to the node itself. */
function chain(n: TreeNode): TreeNode[] {
  const out: TreeNode[] = [];
  for (let x: TreeNode | null = n; x && x.parent; x = x.parent) out.push(x);
  return out.reverse();
}

function descend(from: TreeNode[], steps: Step[], strict: boolean): TreeNode[] {
  let frontier = from;
  for (const s of steps) {
    const next: TreeNode[] = [];
    for (const node of frontier) {
      for (const child of node.children) {
        if (child.tag === s.t && (!strict || fits(child, s))) next.push(child);
      }
      // Too many to tell apart: find nothing rather than look at only some.
      if (next.length > FRONTIER_CAP) return [];
    }
    frontier = next;
    if (frontier.length === 0) break;
  }
  return frontier;
}

/**
 * The heading of the section a block sits in. Headings inside neighbouring
 * blocks (other product cards) do not count.
 */
function areaOf(block: TreeNode): string {
  for (let x: TreeNode | null = block; x?.parent; x = x.parent) {
    for (let i = x.index - 1; i >= 0; i--) {
      const sibling: TreeNode = x.parent.children[i]!;
      if (/^h[1-6]$/.test(sibling.tag) && isShown(sibling)) return sibling.text;
    }
  }
  return '';
}

/** Position among same-tag siblings, for each of the last `depth` steps down to the node. */
function positions(node: TreeNode, depth: number): number[] {
  const out: number[] = [];
  for (let x: TreeNode | null = node; x?.parent && out.length < depth; x = x.parent) {
    let count = 0;
    for (let i = 0; i < x.index; i++) if (x.parent.children[i]!.tag === x.tag) count++;
    out.push(count);
  }
  return out;
}

const isMarked = (steps: Step[]) => steps.some((s) => s.c || s.i);

/* ------------------------------ candidates ------------------------------ */

function key(node: TreeNode, extra: string): string {
  const path = chain(node).map((n) => `${n.tag}:${n.index}`).join('/');
  return sha256(`${path}|${extra}`).slice(0, 20);
}
const nameId = (n: TreeNode) => key(n, nameText(n));
const priceId = (n: TreeNode, at: number, token: PriceToken) => key(n, `${at}|${token.raw}|${token.label}`);
const clip = (text: string) => (text.length > 120 ? `${text.slice(0, 117)}…` : text);

/** Elements that hold each price: more prices than their children account for. */
function priceOwners(page: Page): TreeNode[] {
  const owners: TreeNode[] = [];
  for (const node of page.nodes) {
    if (node.depth === 0 || node.depth > MAX_DEPTH || !isShown(node) || node.tag === 'title') continue;
    const own = pricesIn(page, node).length;
    if (own === 0) continue;
    const inChildren = node.children.reduce((sum, c) => sum + pricesIn(page, c).length, 0);
    if (own > inChildren) owners.push(node);
  }
  return owners;
}

function usableName(page: Page, n: TreeNode): boolean {
  const text = nameText(n);
  if (n.depth === 0 || n.depth > MAX_DEPTH || !isShown(n) || text.length < 2 || text.length > NAME_CAP) return false;
  if (n.children.some((c) => isShown(c) && nameText(c) === text)) return false;
  // A price (with or without "Price:") is not a name.
  const prices = n.tag === 'img' ? [] : pricesIn(page, n);
  return !(prices.length && text.replace(prices[0]!.raw, '').replace(/[^\p{L}]/gu, '').length < 8);
}

function inNav(n: TreeNode): boolean {
  for (let x: TreeNode | null = n; x; x = x.parent) if (x.tag === 'nav') return true;
  return false;
}

function candidatesOf(page: Page): { names: Array<ItemCandidate & { node: TreeNode }>; prices: Array<ItemCandidate & { node: TreeNode; at: number }> } {
  const owners = priceOwners(page).filter((n) => !inNav(n));
  const prices: Array<ItemCandidate & { node: TreeNode; at: number }> = [];
  for (const node of owners) {
    const inChildren = node.children.flatMap((c) => pricesIn(page, c).map((p) => p.raw));
    for (const [at, token] of pricesIn(page, node).entries()) {
      const covered = inChildren.indexOf(token.raw);
      if (covered !== -1) {
        inChildren.splice(covered, 1);
        continue;
      }
      if (prices.length >= MAX_PRICES) break;
      const around = node.text === token.raw && node.parent && node.parent.text.length <= WRAPPER_CAP ? node.parent.text : node.text;
      const context = node.heading && node.heading !== node ? `${node.heading.text} — ${around}` : around;
      prices.push({ id: priceId(node, at, token), text: token.raw, context: clip(context), node, at });
    }
    if (prices.length >= MAX_PRICES) break;
  }

  // Names: main headings first, then the text closest to each price.
  const position = new Map(page.nodes.map((n, i) => [n, i]));
  const picked: TreeNode[] = [];
  const seen = new Set<TreeNode>();
  const add = (n: TreeNode): boolean => {
    if (seen.has(n) || picked.length >= MAX_NAMES || !usableName(page, n) || inNav(n)) return false;
    seen.add(n);
    picked.push(n);
    return true;
  };
  let headings = 0;
  for (const n of page.nodes) if ((n.tag === 'h1' || n.itemprop === 'name') && headings < 10 && add(n)) headings++;
  for (const price of prices.slice(0, 12)) {
    const at = position.get(price.node)!;
    for (let i = at - 1, found = 0, seenSteps = 0; i > 0 && found < 8 && seenSteps < 200; i--, seenSteps++) {
      if (add(page.nodes[i]!)) found++;
    }
    for (let i = at, found = 0, seenSteps = 0; i < page.nodes.length && found < 3 && seenSteps < 60; i++, seenSteps++) {
      if (add(page.nodes[i]!)) found++;
    }
  }
  for (const n of page.nodes) if (n.tag === 'title') add(n);
  for (const n of page.nodes) if (/^h[2-4]$/.test(n.tag) || n.tag === 'img') add(n);

  const names = picked.map((node) => ({
    id: nameId(node),
    text: nameText(node),
    context:
      node.tag === 'title' ? 'Browser tab title' : node.tag === 'img' ? 'Picture description' : clip(node.heading && node.heading !== node ? `Under “${node.heading.text}”` : ''),
    node
  }));
  return { names, prices };
}

export function findItemCandidates(html: string): ItemCandidates {
  const { names, prices } = candidatesOf(load(html));
  if (prices.length === 0) return { names: [], prices: [] };
  const plain = ({ id, text, context }: ItemCandidate) => ({ id, text, context });
  return { names: names.map(plain), prices: prices.map(plain) };
}

/* ------------------------------- confirm -------------------------------- */

/** Turn the user's two choices into what is saved on the monitor. */
export function confirmItem(html: string, choice: { nameId: string; priceId: string }): ItemColumns {
  const page = load(html);
  const { names, prices } = candidatesOf(page);
  const name = names.find((c) => c.id === choice.nameId);
  const price = prices.find((c) => c.id === choice.priceId);
  if (!name || !price) throw new ItemSelectionError('The page changed since it was read. Choose the item and price again.');

  const nameChain = chain(name.node);
  const priceChain = chain(price.node);
  let shared = 0;
  while (shared < nameChain.length && shared < priceChain.length && nameChain[shared] === priceChain[shared]) shared++;
  const tokens = pricesIn(page, price.node);
  const token = tokens[price.at]!;
  if (token.range) throw new ItemSelectionError('That is a price range, not one price. Choose a single price or skip.');
  const wrapper = price.node.parent;

  const block = nameChain[shared - 1] ?? page.nodes[0]!;
  const nameLocator: NameLocator = {
    v: 1,
    home: nameChain.slice(0, shared).map(step),
    rel: nameChain.slice(shared).map(step),
    area: areaOf(block)
  };
  const rel = priceChain.slice(shared).map(step);
  const priceLocator: PriceLocator = {
    v: 1,
    rel,
    label: token.label,
    unit: token.unit,
    count: tokens.length,
    near: wrapper && wrapper.text.length <= WRAPPER_CAP ? pricesIn(page, wrapper).length : null,
    heading: price.node.heading?.text ?? '',
    at: isMarked(rel.length ? rel : nameLocator.home.slice(-1)) || token.label ? null : positions(price.node, rel.length || 1)
  };
  const value: PriceValue = { currency: token.currency, amount: token.amount, text: token.raw };
  const columns: ItemColumns = {
    itemName: name.text,
    itemNameLocator: JSON.stringify(nameLocator),
    itemPriceLocator: JSON.stringify(priceLocator),
    itemPrice: JSON.stringify(value)
  };

  // Only accept a choice that the next check can find again on this same page.
  const again = locate(page, columns);
  if (!again.ok || again.node !== price.node || again.token.start !== token.start) {
    throw new ItemSelectionError(
      'PagePulse could not tell this item and price apart from others on the page, so it would not be reliable. Choose a different one or skip.'
    );
  }
  return columns;
}

/* --------------------------------- read --------------------------------- */

type Located = { ok: true; node: TreeNode; token: PriceToken } | { ok: false; problem: string };

function locate(page: Page, item: ItemColumns): Located {
  const nameLoc = JSON.parse(item.itemNameLocator) as NameLocator;
  const loc = JSON.parse(item.itemPriceLocator) as PriceLocator;
  const before = JSON.parse(item.itemPrice) as PriceValue;
  const name = item.itemName;
  const fail = (problem: string) => ({ ok: false as const, problem });

  const named = page.nodes.filter(
    (n) => isShown(n) && nameText(n) === name && !n.children.some((c) => isShown(c) && nameText(c) === name)
  );
  if (named.length === 0) return fail(`The name “${name}” is no longer on the page.`);
  if (named.length > MAX_SAME_NAME) return fail(`“${name}” appears too many times to tell which one is yours.`);

  const slots: Array<{ block: TreeNode; home: boolean }> = [];
  for (const node of named) {
    let block: TreeNode | null = node;
    let matches = true;
    for (let i = nameLoc.rel.length - 1; i >= 0 && block; i--) {
      const s: Step = nameLoc.rel[i]!;
      matches &&= block.tag === s.t && fits(block, s);
      block = block.parent;
    }
    if (!matches || !block || areaOf(block) !== nameLoc.area) continue;
    const up = chain(block);
    const home = up.length === nameLoc.home.length && up.every((n, i) => n.tag === nameLoc.home[i]!.t && fits(n, nameLoc.home[i]!));
    slots.push({ block, home });
  }

  const atHome = slots.filter((s) => s.home);
  let block: TreeNode;
  if (atHome.length === 1) {
    block = atHome[0]!.block;
  } else if (atHome.length > 1) {
    return fail(`There is more than one “${name}” on the page now.`);
  } else {
    // Moved: only follow it when nothing else could be meant.
    const elsewhere = named.filter((n) => n.tag !== 'title');
    const homes = descend([page.nodes[0]!], nameLoc.home, true);
    const taken = homes.some((h) => descend([h], nameLoc.rel, true).length > 0 && descend([h], loc.rel, true).length > 0);
    if (slots.length !== 1 || elsewhere.length > 1 || taken) {
      return fail(`“${name}” is not where it was, and PagePulse cannot be sure which item is yours.`);
    }
    block = slots[0]!.block;
  }

  const priced = descend([block], loc.rel, false).filter((n) => pricesIn(page, n).length > 0);
  // Every step below the block, or the block itself, must still carry its classes.
  const sameShape = priced.filter((n) => {
    let x: TreeNode | null = n;
    for (let i = loc.rel.length - 1; i >= 0 && x; i--, x = x.parent) if (!fits(x, loc.rel[i]!)) return false;
    return true;
  });
  const classesLost = sameShape.length === 0;
  const tier = classesLost ? priced : sameShape;
  const own = loc.rel.length ? loc.rel : nameLoc.home.slice(-1);
  const marked = isMarked(own);

  let matches = tier.flatMap((node) =>
    pricesIn(page, node)
      .filter((t) => t.label === loc.label && t.unit === loc.unit)
      .map((token) => ({ node, token }))
  );
  // Without its classes, only a price still introduced by the same words counts.
  if (classesLost && marked && !loc.label) matches = [];
  if (matches.length > MAX_MATCHES) return fail(`Too many prices could be the one for “${name}”.`);
  const at = loc.at;
  if (at) matches = matches.filter((m) => positions(m.node, at.length).join() === at.join());

  if (matches.length === 0 && marked && !classesLost && tier.length === 1 && loc.count === 1) {
    // Same marked element, one price, new wording: accept only a clear rewrite
    // ("Sale price:"), or one that shows the old price struck through.
    const node = tier[0]!;
    const tokens = pricesIn(page, node);
    const struckOld = descendants(node).some(
      (d) => d.struck && findPrices(d.text).some((t) => t.currency === before.currency && t.amount === before.amount)
    );
    const token = tokens[0]!;
    if (tokens.length === 1 && token.unit === loc.unit && (struckOld || (loc.label !== '' && token.label.includes(loc.label)))) {
      matches = [{ node, token }];
    }
  }

  if (matches.length === 0) return fail(`PagePulse cannot find the price for “${name}” where it was.`);
  if (matches.length > 1) return fail(`There is now more than one price that could be the one for “${name}”.`);
  const { node, token } = matches[0]!;
  if (token.range) return fail(`The price for “${name}” is now a range.`);
  if ((node.heading?.text ?? '') !== loc.heading) return fail(`The part of the page around the price for “${name}” changed.`);
  if (token.currency !== before.currency) {
    return fail(`The price for “${name}” changed currency (${before.text} → ${token.raw}).`);
  }
  const wrapper = node.parent;
  if (loc.near !== null && token.amount === before.amount && wrapper && pricesIn(page, wrapper).length !== loc.near) {
    return fail(`Another price appeared or disappeared next to the one for “${name}”.`);
  }
  return { ok: true, node, token };
}

function descendants(node: TreeNode): TreeNode[] {
  const out: TreeNode[] = [...node.children];
  for (let i = 0; i < out.length && out.length < FRONTIER_CAP; i++) for (const c of out[i]!.children) out.push(c);
  return out;
}

/** Find the confirmed item on a freshly fetched page. */
export function readItem(html: string, item: ItemColumns): ItemReading {
  try {
    const found = locate(load(html), item);
    if (!found.ok) return found;
    return { ok: true, price: { currency: found.token.currency, amount: found.token.amount, text: found.token.raw } };
  } catch (err) {
    console.error('[item] could not read the page:', err);
    return { ok: false, problem: 'PagePulse could not read the item on this page.' };
  }
}
