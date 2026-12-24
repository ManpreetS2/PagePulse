/**
 * "Confirm item and price": offer the names and prices on a page, remember the
 * two the user picked, and find exactly those again later.
 *
 * The name is found by its exact text, the price by the block of text that ties
 * it to the name (table row and column heading, definition list entry, or the
 * parts of the page from the name to the price). Anything doubtful is a problem
 * for the user to look at, never a guess.
 */
import { append, join, PageTooComplexError, parseTree, TEXT_CAP, type TreeNode } from './htmlTree.js';
import { readSurroundings, surroundingsChanged, type Compared, type Surroundings } from './itemSurroundings.js';
import { findPrices, type PriceToken } from './priceText.js';
import { sha256 } from './textUtils.js';

const NAME_CAP = 150;
const MAX_NAMES = 150;
const MAX_PRICES = 100;
/** More text than this between name and price is not one item's block. */
const BLOCK_CAP = 5000;
const MAX_DEPTH = 100;
const MAX_SAME_NAME = 30;
const FRONTIER_CAP = 2000;

export interface ItemCandidate {
  id: string;
  text: string;
  context: string;
}
export interface ItemCandidates {
  names: ItemCandidate[];
  prices: ItemCandidate[];
  /** The page had more names or prices than are listed. */
  cut: boolean;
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
/**
 * The price is not found by searching for one. The same block of text must
 * still be there, identical apart from the price numbers, and the confirmed one
 * is taken from the same position in it.
 */
interface PriceLocator {
  v: 2;
  kind: 'flow' | 'dl' | 'row' | 'column';
  /** The block with every price replaced by "¤", and what else identifies the item in it. */
  shape: string;
  /** Which of the block's prices was confirmed, and how many it has. */
  at: number;
  count: number;
  /** flow: parts from the name to the price, whether the price comes first, and whether the next line is included. */
  span?: number;
  before?: boolean;
  tail?: boolean;
  /** Tables: the column's heading (row kind) or the row's label (column kind). */
  key?: string | null;
  column?: number;
  cells?: number;
  /** flow, in a listing: how far above the block the item's own card is. */
  card?: number;
  /** What the rest of the page said about the item when its price was last read. Missing until the first read on older items. */
  around?: Surroundings;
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

const nameText = (n: TreeNode): string =>
  (n.tag === 'img' ? n.alt : n.text).replace(/\u2063/g, '').replace(/[\u00a0\u2009\u202f]/g, ' ');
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

/* ------------------------------ candidates ------------------------------ */

function key(node: TreeNode, extra: string): string {
  const path = chain(node).map((n) => `${n.tag}:${n.index}`).join('/');
  return sha256(`${path}|${extra}`).slice(0, 20);
}
const nameId = (n: TreeNode) => key(n, nameText(n));
const priceId = (n: TreeNode, at: number, token: PriceToken) => key(n, `${at}|${token.raw}`);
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
  // Text with a price in it is not a name.
  return n.tag === 'img' || pricesIn(page, n).length === 0;
}

function inNav(n: TreeNode): boolean {
  for (let x: TreeNode | null = n; x; x = x.parent) if (x.tag === 'nav') return true;
  return false;
}

function candidatesOf(page: Page): {
  names: Array<ItemCandidate & { node: TreeNode }>;
  prices: Array<ItemCandidate & { node: TreeNode; at: number }>;
  cut: boolean;
} {
  const owners = priceOwners(page).filter((n) => !inNav(n));
  const prices: Array<ItemCandidate & { node: TreeNode; at: number }> = [];
  let cut = false;
  for (const node of owners) {
    const inChildren = node.children.flatMap((c) => pricesIn(page, c).map((p) => p.raw));
    for (const [at, token] of pricesIn(page, node).entries()) {
      if (token.ambiguous) continue;
      const covered = inChildren.indexOf(token.raw);
      if (covered !== -1) {
        inChildren.splice(covered, 1);
        continue;
      }
      if (prices.length >= MAX_PRICES) {
        cut = true;
        break;
      }
      const around = node.text === token.raw && node.parent && node.parent.text.length <= 200 ? node.parent.text : node.text;
      const context = node.heading && node.heading !== node ? `${node.heading.text} — ${around}` : around;
      prices.push({ id: priceId(node, at, token), text: token.raw, context: clip(context), node, at });
    }
    if (cut) break;
  }

  // Names: main headings first, then the text closest to each price.
  const position = new Map(page.nodes.map((n, i) => [n, i]));
  const picked: TreeNode[] = [];
  const seen = new Set<TreeNode>();
  const add = (n: TreeNode): boolean => {
    if (seen.has(n) || !usableName(page, n) || inNav(n)) return false;
    if (picked.length >= MAX_NAMES) {
      cut = true;
      return false;
    }
    seen.add(n);
    picked.push(n);
    return true;
  };
  let headings = 0;
  for (const n of page.nodes) if ((n.tag === 'h1' || n.itemprop === 'name') && headings < 10 && add(n)) headings++;
  for (const price of prices) {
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
  return { names, prices, cut };
}

export function findItemCandidates(html: string): ItemCandidates {
  const { names, prices, cut } = candidatesOf(load(html));
  if (prices.length === 0) return { names: [], prices: [], cut: false };
  const plain = ({ id, text, context }: ItemCandidate) => ({ id, text, context });
  return { names: names.map(plain), prices: prices.map(plain), cut };
}

/* ------------------------------ the block ------------------------------- */

type Part = string | TreeNode;

const closest = (n: TreeNode | null, ...tags: string[]): TreeNode | null => {
  while (n && !tags.includes(n.tag)) n = n.parent;
  return n;
};
const within = (n: TreeNode | null, ancestor: TreeNode): boolean => {
  while (n && n !== ancestor) n = n.parent;
  return n === ancestor;
};
/** Text or an element that a reader sees something of. */
const seen = (p: Part): boolean =>
  typeof p === 'string' ? p.trim() !== '' : isShown(p) && (p.text !== '' || identityMarks([p]).length > 0);

/** Everything visible in the parts, however long, up to BLOCK_CAP; null when longer. */
function blockText(parts: Part[], parent: TreeNode, mark?: TreeNode): string | null {
  let text = '';
  const todo: Array<{ part: Part; parent: TreeNode } | { close: TreeNode }> = [];
  for (let i = parts.length - 1; i >= 0; i--) todo.push({ part: parts[i]!, parent });
  while (todo.length) {
    const next = todo.pop()!;
    if ('close' in next) {
      text += ' ';
      continue;
    }
    const { part } = next;
    if (typeof part === 'string') {
      text = append(text, part, next.parent);
    } else if (!part.hidden && (!part.struck || next.parent.struck)) {
      if (part === mark) text += '\u0001';
      if (part.text.length <= TEXT_CAP) {
        if (!mark || !within(mark, part) || part === mark) {
          text = join(text, part, part.text);
          if (text.length > BLOCK_CAP) return null;
          continue;
        }
      }
      text += ' ';
      todo.push({ close: part });
      for (let i = part.parts.length - 1; i >= 0; i--) todo.push({ part: part.parts[i]!, parent: part });
    }
    if (text.length > BLOCK_CAP) return null;
  }
  return text.replace(/[\t\n\f\r ]+/g, ' ').trim();
}

const OPTION = new Set(['li', 'button', 'label', 'option', 'a', 'input']);
const PICKED = ['checked', 'selected', 'aria-checked', 'aria-selected', 'aria-pressed', 'aria-current'];
const address = (url: string) => url.split(/[?;]/)[0]!.slice(0, 200);
const state = (n: TreeNode) =>
  [n.classes.join('.'), ...PICKED.map((a) => n.attrs.get(a) ?? '-')].join(',');

/**
 * What says which item a block is about without being text: pictures, links,
 * product codes, and which size or colour is picked.
 */
function identityMarks(parts: Part[]): string[] {
  const marks: string[] = [];
  const todo = parts.filter((p): p is TreeNode => typeof p !== 'string').reverse();
  for (let visited = 0; todo.length && visited < FRONTIER_CAP; visited++) {
    const n = todo.pop()!;
    if (!isShown(n)) continue;
    if (n.tag === 'img') marks.push(`img ${n.alt} ${address(n.attrs.get('src') ?? '')}`);
    if (n.tag === 'a' && n.attrs.has('href')) marks.push(`link ${address(n.attrs.get('href')!)}`);
    for (const [attr, value] of n.attrs) if (attr.startsWith('data-')) marks.push(`${attr} ${value}`);
    // A ticked or selected control, wherever it sits.
    const on = PICKED.filter((a) => n.attrs.has(a)).map((a) => `${a}=${n.attrs.get(a)}`);
    if (on.length) marks.push(`on ${on.join()} ${(n.text || n.parent?.text || '').slice(0, 60)}`);
    if (n.tag === 'input' && /sku|variant|product/i.test(n.attrs.get('name') ?? '')) marks.push(`code ${n.attrs.get('value') ?? ''}`);
    // Options marked differently from each other show which one is picked.
    const groups = new Map<string, TreeNode[]>();
    for (const c of n.children) {
      if (!OPTION.has(c.tag)) continue;
      const group = groups.get(c.tag);
      if (group) group.push(c);
      else groups.set(c.tag, [c]);
    }
    for (const group of groups.values()) {
      if (group.length < 2 || group.length > 50) continue;
      const states = group.map(state);
      if (new Set(states).size > 1) marks.push(`picked ${states.join('|')}`);
    }
    for (let i = n.children.length - 1; i >= 0; i--) todo.push(n.children[i]!);
  }
  return marks;
}

/**
 * In a listing, how far above `block` the item's card is (an element repeated
 * beside others that have prices), or undefined outside a listing.
 */
function cardAbove(page: Page, block: TreeNode): number | undefined {
  for (let x = block, up = 0; x.parent && !['main', 'body', 'html'].includes(x.tag); x = x.parent, up++) {
    if (x.parent.children.some((s) => s !== x && s.tag === x.tag && isShown(s) && (s.text.length > TEXT_CAP || pricesIn(page, s).length))) {
      return up;
    }
  }
  return undefined;
}

/** The pictures and links of a card, including ones hidden from screen readers. */
function cardMarks(block: TreeNode, up: number): string[] {
  let card = block;
  for (let i = 0; i < up && card.parent; i++) card = card.parent;
  const marks: string[] = [];
  const todo = [card];
  for (let visited = 0; todo.length && visited < FRONTIER_CAP; visited++) {
    const n = todo.pop()!;
    if (n.tag === 'img') marks.push(`img ${address(n.attrs.get('src') ?? '')}`);
    if (n.tag === 'a' && n.attrs.has('href')) marks.push(`link ${address(n.attrs.get('href')!)}`);
    for (let i = n.children.length - 1; i >= 0; i--) todo.push(n.children[i]!);
  }
  return marks;
}

interface Block {
  shape: string;
  tokens: PriceToken[];
  /** Tokens before the marked price element. */
  lead: number;
  /** Nothing but position tells two of the prices apart. */
  interchangeable: boolean;
}

/** The block's prices, and its text and marks with the prices blanked out. */
function blockOf(parts: Part[], parent: TreeNode, extra: string[] = [], mark?: TreeNode): Block | null {
  const marked = blockText(parts, parent, mark);
  if (marked === null) return null;
  const split = marked.indexOf('\u0001');
  const text = marked.replace('\u0001', '').replace(/[\t\n\f\r ]+/g, ' ').trim();
  const tokens = findPrices(text);
  let blank = '';
  let end = 0;
  for (const t of tokens) {
    blank += `${text.slice(end, t.start)}¤`;
    end = t.start + t.raw.length;
  }
  blank += text.slice(end);
  // With several prices, their markup says which is which (was / now).
  const roles = tokens.length > 1 ? priceClasses(parts) : [];
  const shape = JSON.stringify([blank, identityMarks(parts), roles, extra]);
  const bare = tokens.slice(1).some((t, i) => !/\S/.test(text.slice(tokens[i]!.start + tokens[i]!.raw.length, t.start)));
  return { shape, tokens, interchangeable: bare && new Set(roles).size < 2, lead: split < 0 ? 0 : findPrices(marked.slice(0, split)).length };
}

function priceClasses(parts: Part[]): string[] {
  const out: string[] = [];
  const todo = parts.filter((p): p is TreeNode => typeof p !== 'string').reverse();
  for (let visited = 0; todo.length && visited < FRONTIER_CAP; visited++) {
    const n = todo.pop()!;
    if (!isShown(n)) continue;
    const only = n.text.length <= 40 ? findPrices(n.text) : [];
    if (only.length === 1 && only[0]!.raw === n.text) out.push(n.classes.join('.'));
    for (let i = n.children.length - 1; i >= 0; i--) todo.push(n.children[i]!);
  }
  return out;
}

/** The child of `ancestor` that is, or holds, `node`. */
function childToward(ancestor: TreeNode, node: TreeNode): TreeNode {
  while (node.parent !== ancestor) node = node.parent!;
  return node;
}

/** Name before price (or after it) inside one block of the page. */
function flowParts(
  block: TreeNode,
  name: TreeNode,
  span: number,
  before: boolean,
  tail: boolean
): { parts: Part[]; box: Part | null } | null {
  if (name === block) return { parts: [block], box: block };
  const shown = block.parts.filter(seen);
  const i = shown.indexOf(childToward(block, name));
  if (i < 0) return null;
  const j = before ? i - span : i + span;
  const box = shown[j];
  if (box === undefined) return null;
  const parts = shown.slice(Math.min(i, j), Math.max(i, j) + 1);
  const next = tail ? shown[j + 1] : undefined;
  if (next !== undefined) parts.push(next);
  return { parts, box };
}

function definitionParts(dt: TreeNode): Part[] {
  const siblings = dt.parent!.children;
  const parts: Part[] = [dt];
  for (let i = dt.index + 1; i < siblings.length && siblings[i]!.tag !== 'dt'; i++) {
    if (seen(siblings[i]!)) parts.push(siblings[i]!);
  }
  return parts;
}

interface Table {
  rows: TreeNode[][];
  header: TreeNode[] | null;
}

function readTable(table: TreeNode): Table | null {
  const rows: TreeNode[][] = [];
  const todo = [...table.children].reverse();
  let spans = false;
  while (todo.length) {
    const n = todo.pop()!;
    if (n.tag === 'tr') {
      const cells = n.children.filter((c) => (c.tag === 'td' || c.tag === 'th') && isShown(c));
      spans ||= cells.some((c) => Number(c.attrs.get('colspan') ?? 1) > 1 || Number(c.attrs.get('rowspan') ?? 1) > 1);
      rows.push(cells);
    } else if (n.tag !== 'table') {
      for (let i = n.children.length - 1; i >= 0; i--) todo.push(n.children[i]!);
    }
  }
  // Merged cells make "which column" a guess.
  if (spans || rows.length === 0) return null;
  const first = rows[0]!;
  const isHeader = first.every((c) => c.tag === 'th') || first[0]?.parent?.parent?.tag === 'thead';
  return { rows, header: isHeader ? first : null };
}

const cellText = (c: TreeNode) => nameText(c);
const priceCells = (page: Page, row: TreeNode[]) => row.filter((c) => pricesIn(page, c).length > 0);

/** Row and column of the price for a name found in a table, following its headings. */
function tableCells(page: Page, name: TreeNode, loc: PriceLocator): { price: TreeNode; extra: string[] } | null {
  const nameCell = closest(name, 'td', 'th');
  const table = nameCell && closest(nameCell, 'table');
  const data = table && readTable(table);
  if (!nameCell || !data) return null;
  const row = data.rows.find((r) => r.includes(nameCell));
  if (!row) return null;

  if (loc.kind === 'row') {
    let column = loc.column!;
    if (loc.key !== null) {
      const headings = data.header?.map(cellText) ?? [];
      column = headings.indexOf(loc.key!);
      if (column < 0 || headings.lastIndexOf(loc.key!) !== column || data.header!.length !== row.length) return null;
    } else if (data.header || row.length !== loc.cells || priceCells(page, row).length !== 1) {
      return null;
    }
    const price = row[column];
    if (!price || price === nameCell) return null;
    // The rest of the row, in any order, apart from other prices.
    const others = row.filter((c) => c !== price && pricesIn(page, c).length === 0).map(cellText);
    return { price, extra: others.sort() };
  }

  // The name heads a column.
  if (row !== data.rows[0] || data.rows[0]!.map(cellText).filter((t) => t === cellText(nameCell)).length !== 1) return null;
  const column = row.indexOf(nameCell);
  const body = data.rows.slice(1).filter((r) => r.length === row.length);
  const rows = loc.key === null ? body.filter((r) => priceCells(page, [r[column]!]).length) : body.filter((r) => cellText(r[0]!) === loc.key);
  const price = rows.length === 1 ? rows[0]![column] : undefined;
  return price ? { price, extra: [loc.key ?? ''] } : null;
}

/* ------------------------------- confirm -------------------------------- */

const UNSURE =
  'PagePulse could not tell for certain that this price belongs to this item and would be found again. Choose a different one or skip.';

/** Turn the user's two choices into what is saved on the monitor. */
export function confirmItem(html: string, choice: { nameId: string; priceId: string }): ItemColumns {
  let page: Page;
  try {
    page = load(html);
  } catch (err) {
    if (err instanceof PageTooComplexError) throw new ItemSelectionError(err.message);
    throw err;
  }
  const { names, prices } = candidatesOf(page);
  const name = names.find((c) => c.id === choice.nameId);
  const price = prices.find((c) => c.id === choice.priceId);
  if (!name || !price) throw new ItemSelectionError('The page changed since it was read. Choose the item and price again.');
  const unsure = () => new ItemSelectionError(UNSURE);

  const token = pricesIn(page, price.node)[price.at]!;
  if (token.range) throw new ItemSelectionError('That is a price range, not one price. Choose a single price or skip.');

  const nameChain = chain(name.node);
  const priceChain = chain(price.node);
  let shared = 0;
  while (shared < nameChain.length && shared < priceChain.length && nameChain[shared] === priceChain[shared]) shared++;
  const block = nameChain[shared - 1] ?? page.nodes[0]!;
  const nameLocator: NameLocator = {
    v: 1,
    home: nameChain.slice(0, shared).map(step),
    rel: nameChain.slice(shared).map(step),
    area: areaOf(block)
  };

  const nameCell = closest(name.node, 'td', 'th');
  const priceCell = closest(price.node, 'td', 'th');
  const dt = closest(name.node, 'dt');
  const dd = closest(price.node, 'dd');
  let loc: PriceLocator;
  let built: Block | null;

  if (nameCell && priceCell && nameCell !== priceCell && closest(nameCell, 'table') === closest(priceCell, 'table')) {
    const data = readTable(closest(nameCell, 'table')!);
    if (!data) throw unsure();
    const row = data.rows.find((r) => r.includes(priceCell))!;
    const column = row.indexOf(priceCell);
    if (row.includes(nameCell)) {
      const key = data.header && data.header !== row ? cellText(data.header[column]!) : null;
      loc = { v: 2, kind: 'row', shape: '', at: 0, count: 0, key, column, cells: row.length };
    } else {
      const label = row[0] !== priceCell && pricesIn(page, row[0]!).length === 0 ? cellText(row[0]!) : '';
      loc = { v: 2, kind: 'column', shape: '', at: 0, count: 0, key: label || null };
    }
    const cells = tableCells(page, name.node, loc);
    if (!cells || cells.price !== priceCell) throw unsure();
    built = blockOf([priceCell], priceCell.parent!, cells.extra, price.node);
  } else if (dt && dd && dt.parent === dd.parent) {
    const parts = definitionParts(dt);
    if (!parts.includes(dd)) throw unsure();
    loc = { v: 2, kind: 'dl', shape: '', at: 0, count: 0 };
    built = blockOf(parts, dt.parent!, [], price.node);
  } else {
    let span = 0;
    let before = false;
    let tail = false;
    let parent = block;
    const card = cardAbove(page, block);
    const marks = card === undefined ? [] : cardMarks(block, card);
    if (price.node === block || name.node === block) {
      // Name and price share one element: that element is the block.
      parent = block.parent!;
      built = blockOf([block], parent, marks, price.node);
    } else {
      const shown = block.parts.filter(seen);
      const nameChild = childToward(block, name.node);
      const box = childToward(block, price.node);
      const i = shown.indexOf(nameChild);
      const j = shown.indexOf(box);
      before = j < i;
      span = Math.abs(j - i);
      // Among several priced neighbours, a price ahead of the name could be the previous item's.
      const priced = block.children.filter((c) => pricesIn(page, c).length || c.text.length > TEXT_CAP);
      if (i < 0 || j < 0 || (before && priced.length > 1)) throw unsure();
      // A price on a line of its own has no context but its neighbours.
      const next = shown[j + 1];
      tail = !before && box === price.node && next !== undefined && (typeof next === 'string' || next.tag !== nameChild.tag);
      const flow = flowParts(block, name.node, span, before, tail)!;
      built = blockOf(flow.parts, block, marks, price.node);
    }
    loc = { v: 2, kind: 'flow', shape: '', at: 0, count: 0, span, before, tail, card };
  }
  if (!built) throw new ItemSelectionError('There is too much text between this name and price to tie them together. Choose another or skip.');

  // Two prices with no words or markup between them could trade places unnoticed.
  if (built.tokens.length > 1 && built.interchangeable) throw unsure();
  loc.shape = built.shape;
  loc.at = built.lead + price.at;
  loc.count = built.tokens.length;
  const value: PriceValue = { currency: token.currency, amount: token.amount, text: token.raw };
  const columns: ItemColumns = {
    itemName: name.text,
    itemNameLocator: JSON.stringify(nameLocator),
    itemPriceLocator: JSON.stringify(loc),
    itemPrice: JSON.stringify(value)
  };

  // Only accept a choice that the next check can find again on this same page.
  const again = locate(page, columns);
  if (!again.ok || again.token.amount !== token.amount || again.token.raw !== token.raw) throw unsure();
  columns.itemPriceLocator = again.locator;
  return columns;
}

/* --------------------------------- read --------------------------------- */

type Located = { ok: true; token: PriceToken; locator: string } | { ok: false; problem: string };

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

  const slots: Array<{ block: TreeNode; node: TreeNode; home: boolean }> = [];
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
    slots.push({ block, node, home });
  }

  const atHome = slots.filter((s) => s.home);
  let slot: (typeof slots)[number];
  if (atHome.length === 1) {
    slot = atHome[0]!;
  } else if (atHome.length > 1) {
    return fail(`There is more than one “${name}” on the page now.`);
  } else {
    // Moved: only follow it when nothing else could be meant.
    const elsewhere = named.filter((n) => n.tag !== 'title');
    const taken = descend([page.nodes[0]!], nameLoc.home, true).some((h) => descend([h], nameLoc.rel, true).length > 0);
    if (slots.length !== 1 || elsewhere.length > 1 || taken) {
      return fail(`“${name}” is not where it was, and PagePulse cannot be sure which item is yours.`);
    }
    slot = slots[0]!;
  }

  const missing = fail(`PagePulse cannot find the price for “${name}” where it was.`);
  let block: Block | null = null;
  const whole = (n: TreeNode): Compared => ({ parent: n.parent!, first: n, last: n });
  let compared = whole(slot.node);
  if (loc.kind === 'row' || loc.kind === 'column') {
    const cells = tableCells(page, slot.node, loc);
    if (cells) {
      block = blockOf([cells.price], cells.price.parent!, cells.extra);
      compared = whole(closest(cells.price, 'table')!);
    }
  } else if (loc.kind === 'dl') {
    const dt = closest(slot.node, 'dt');
    if (dt) {
      block = blockOf(definitionParts(dt), dt.parent!);
      compared = whole(closest(dt, 'dl') ?? dt);
    }
  } else {
    const marks = loc.card === undefined ? [] : cardMarks(slot.block, loc.card);
    if (slot.node === slot.block || loc.span === 0) {
      block = blockOf([slot.block], slot.block.parent!, marks);
      compared = whole(slot.block);
    } else {
      const flow = flowParts(slot.block, slot.node, loc.span!, loc.before!, loc.tail!);
      if (flow) {
        block = blockOf(flow.parts, slot.block, marks);
        compared = { parent: slot.block, first: flow.parts[0]!, last: flow.parts.at(-1)! };
      }
    }
  }
  if (!block) return missing;

  const token = block.tokens[loc.at];
  if (!token) return missing;
  if (token.currency !== before.currency) {
    return fail(`The price for “${name}” changed currency (${before.text} → ${token.raw}).`);
  }
  if (token.ambiguous) return fail(`PagePulse cannot read the price for “${name}” (${token.raw}) for certain.`);
  if (token.range) return fail(`The price for “${name}” is now a range (${token.raw}).`);
  if (block.tokens.length !== loc.count) return fail(`Another price appeared or disappeared next to the one for “${name}”, which may now be ${token.raw}.`);
  // New wording around an unchanged price raises nothing. A different number there
  // is only believed when everything else about the block is as it was.
  if (block.shape !== loc.shape && token.amount !== before.amount) {
    return fail(`The text around the price for “${name}” changed, so the new number (${token.raw}) may not be its price.`);
  }
  const around = readSurroundings(page.nodes, slot.node, name, compared);
  if (loc.around && token.amount !== before.amount) {
    const why = surroundingsChanged(loc.around, around);
    if (why) return fail(`The number for “${name}” changed to ${token.raw}, but ${why}, so it may not be the same price.`);
  }
  // Kept up to date with every price read, so only a sign that changes together with the number counts.
  return { ok: true, token, locator: JSON.stringify({ ...loc, around }) };
}

/** Find the confirmed item on a freshly fetched page. */
export function readItem(html: string, item: ItemColumns): ItemReading {
  const found = checkItem(html, item);
  return found.ok ? { ok: true, price: found.price } : found;
}

/** As readItem, with the locator to save for the next check. */
export function checkItem(html: string, item: ItemColumns): { ok: true; price: PriceValue; locator: string } | { ok: false; problem: string } {
  try {
    const found = locate(load(html), item);
    if (!found.ok) return found;
    return { ok: true, price: { currency: found.token.currency, amount: found.token.amount, text: found.token.raw }, locator: found.locator };
  } catch (err) {
    console.error('[item] could not read the page:', err);
    return { ok: false, problem: 'PagePulse could not read the item on this page.' };
  }
}
