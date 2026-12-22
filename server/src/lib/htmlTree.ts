/**
 * A small element tree for locating a confirmed item on a page.
 *
 * Built on the htmlparser2 tokenizer with our own stack, so parsing is linear
 * and nothing here recurses: deeply nested or very large pages cannot
 * overflow. Page content is only ever read as text.
 */
import { Tokenizer } from 'htmlparser2';

export interface TreeNode {
  tag: string;
  classes: string[];
  id: string;
  itemprop: string;
  alt: string;
  parent: TreeNode | null;
  children: TreeNode[];
  parts: Array<string | TreeNode>;
  /** Position among all siblings. */
  index: number;
  depth: number;
  /** Not shown to a reader (script, hidden, …). */
  hidden: boolean;
  /** Struck through: an old price, never the current one. */
  struck: boolean;
  /** Closest heading element at or before this one. */
  heading: TreeNode | null;
  /** Visible, not struck-through text, collapsed and capped at TEXT_CAP + 1. */
  text: string;
}

/** Elements with more text than this are containers, never a name or a price. */
export const TEXT_CAP = 300;
const MAX_NODES = 150_000;
const ATTR_CAP = 200;

export class PageTooComplexError extends Error {
  constructor() {
    super('This page has too many elements to find an item on it.');
    this.name = 'PageTooComplexError';
  }
}

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr', 'param']);
const UNSHOWN = new Set(['script', 'style', 'noscript', 'template', 'svg', 'iframe', 'canvas', 'object']);
const STRUCK = new Set(['s', 'del', 'strike']);
const HEADING = /^h[1-6]$/;
const BLOCK = new Set([
  'address', 'article', 'aside', 'blockquote', 'br', 'dd', 'div', 'dl', 'dt', 'figure', 'figcaption', 'footer', 'form',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'li', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'table', 'td', 'th',
  'tr', 'ul', 'button', 'option'
]);
/** Opening one of these closes an open element of the listed kind. */
function impliedlyCloses(open: string, next: string): boolean {
  if (open === 'p') return BLOCK.has(next) && !['br', 'button', 'option', 'td', 'th', 'tr'].includes(next);
  if (open === 'li' || open === 'option' || open === 'tr') return next === open;
  if (open === 'td' || open === 'th') return next === 'td' || next === 'th' || next === 'tr';
  if (open === 'dt' || open === 'dd') return next === 'dt' || next === 'dd';
  return false;
}

function collapse(text: string): string {
  return text.replace(/[\t\n\f\r ]+/g, ' ');
}

/** Parse a page. The returned array is in document order; [0] is the root. */
export function parseTree(html: string): TreeNode[] {
  const root: TreeNode = {
    tag: '#root', classes: [], id: '', itemprop: '', alt: '', parent: null, children: [], parts: [],
    index: 0, depth: 0, hidden: false, struck: false, heading: null, text: ''
  };
  const nodes: TreeNode[] = [root];
  const stack: TreeNode[] = [root];
  const openCount = new Map<string, number>();
  let tag = '';
  let attrs = new Map<string, string>();
  let attrName = '';
  let attrValue = '';
  let lastHeading: TreeNode | null = null;

  const top = () => stack[stack.length - 1]!;
  const pop = () => {
    const node = stack.pop()!;
    openCount.set(node.tag, openCount.get(node.tag)! - 1);
  };
  const addText = (text: string) => {
    if (text) top().parts.push(text);
  };

  const open = () => {
    if (!tag) return;
    while (stack.length > 1 && impliedlyCloses(top().tag, tag)) pop();
    if (nodes.length >= MAX_NODES) throw new PageTooComplexError();
    const parent = top();
    const style = (attrs.get('style') ?? '').toLowerCase().replace(/\s/g, '');
    const node: TreeNode = {
      tag,
      classes: (attrs.get('class') ?? '').split(/\s+/).filter(Boolean).slice(0, 8),
      id: attrs.get('id') ?? '',
      itemprop: attrs.get('itemprop') ?? '',
      alt: collapse(attrs.get('alt') ?? '').trim(),
      parent,
      children: [],
      parts: [],
      index: parent.children.length,
      depth: parent.depth + 1,
      hidden:
        parent.hidden || UNSHOWN.has(tag) || attrs.has('hidden') || attrs.get('aria-hidden') === 'true' ||
        style.includes('display:none') || style.includes('visibility:hidden'),
      struck: parent.struck || STRUCK.has(tag) || style.includes('line-through'),
      heading: lastHeading,
      text: ''
    };
    if (HEADING.test(tag) && !node.hidden) {
      node.heading = node;
      lastHeading = node;
    }
    nodes.push(node);
    parent.children.push(node);
    parent.parts.push(node);
    if (!VOID.has(tag)) {
      stack.push(node);
      openCount.set(tag, (openCount.get(tag) ?? 0) + 1);
    }
    tag = '';
  };

  const tokenizer: Tokenizer = new Tokenizer(
    { decodeEntities: true },
    {
      onopentagname(start, end) {
        tag = html.slice(start, end).toLowerCase().slice(0, 40);
        attrs = new Map();
      },
      onattribname(start, end) {
        attrName = html.slice(start, end).toLowerCase().slice(0, 40);
        attrValue = '';
      },
      onattribdata(start, end) {
        if (attrValue.length < ATTR_CAP) attrValue += html.slice(start, Math.min(end, start + ATTR_CAP));
      },
      onattribentity(codepoint) {
        if (attrValue.length < ATTR_CAP) attrValue += String.fromCodePoint(codepoint);
      },
      onattribend() {
        if (['class', 'id', 'itemprop', 'alt', 'style', 'hidden', 'aria-hidden'].includes(attrName) && !attrs.has(attrName)) {
          attrs.set(attrName, attrValue);
        }
      },
      onopentagend: open,
      onselfclosingtag: open,
      onclosetag(start, end) {
        const name = html.slice(start, end).toLowerCase().slice(0, 40);
        if (!openCount.get(name)) return;
        // Each element is popped once, so this stays linear overall.
        while (stack.length > 1) {
          const closing = top().tag;
          pop();
          if (closing === name) break;
        }
      },
      ontext(start, end) {
        addText(html.slice(start, end));
      },
      ontextentity(codepoint) {
        addText(String.fromCodePoint(codepoint));
      },
      oncdata() {},
      oncomment() {},
      ondeclaration() {},
      onprocessinginstruction() {},
      onend() {}
    }
  );
  tokenizer.write(html);
  tokenizer.end();

  // Children come after their parent, so walking backwards builds text bottom-up.
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i]!;
    let text = '';
    for (const part of node.parts) {
      if (text.length > TEXT_CAP) break;
      if (typeof part === 'string') {
        text = collapse(text + part).replace(/^ /, '').slice(0, TEXT_CAP + 2);
      } else if (!part.hidden && (!part.struck || node.struck)) {
        let inner = part.text;
        // "$59<sup>00</sup>" is 59.00, not 5900.
        if (part.tag === 'sup' && /^\d\d$/.test(inner) && /\d$/.test(text)) inner = `.${inner}`;
        const gap = BLOCK.has(part.tag) ? ' ' : '';
        text = collapse(text + gap + inner + gap).replace(/^ /, '').slice(0, TEXT_CAP + 2);
      }
    }
    node.text = text.trimEnd().slice(0, TEXT_CAP + 1);
    node.parts = [];
  }
  return nodes;
}
