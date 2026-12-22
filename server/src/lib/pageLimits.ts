/**
 * Refuse pages that would stall the server before the slow steps see them.
 * Cleaning is synchronous, and its cost grows much faster than the page does
 * with deep nesting, very many elements, or very many attributes on one tag.
 */
import { Tokenizer } from 'htmlparser2';
import { parse, type TreeAdapter } from 'parse5';
import { adapter, type Htmlparser2TreeAdapterMap } from 'parse5-htmlparser2-tree-adapter';

const MAX_DEPTH = 150;
const MAX_ELEMENTS = 100_000;
/** The depths of all elements added together: catches many deep branches. */
const MAX_TOTAL_DEPTH = 1_500_000;
const MAX_ATTRIBUTES = 1_000;

type Problem = 'its content is nested too deeply' | 'it is built from too many elements' | 'one tag has too many attributes';

export class PageTooComplexToReadError extends Error {
  constructor(problem: Problem) {
    super(`This page cannot be monitored: ${problem} for PagePulse to read safely.`);
    this.name = 'PageTooComplexToReadError';
  }
}

/** The parser compares each new attribute with all earlier ones, so count them first. */
function assertFewAttributes(html: string): void {
  let attributes = 0;
  const ignore = () => {};
  const tokenizer = new Tokenizer(
    { decodeEntities: false },
    {
      onopentagname: () => void (attributes = 0),
      onclosetag: () => void (attributes = 0),
      onattribname: () => {
        if (++attributes > MAX_ATTRIBUTES) throw new PageTooComplexToReadError('one tag has too many attributes');
      },
      onattribdata: ignore, onattribentity: ignore, onattribend: ignore, onopentagend: ignore, onselfclosingtag: ignore,
      ontext: ignore, ontextentity: ignore, oncdata: ignore, oncomment: ignore, ondeclaration: ignore,
      onprocessinginstruction: ignore, onend: ignore
    }
  );
  tokenizer.write(html);
  tokenizer.end();
}

type Node = Htmlparser2TreeAdapterMap['node'];

/**
 * Parse once with the parser the cleaner uses, stopping as soon as a limit is
 * passed: unclosed formatting tags make it create elements without end.
 */
function parseWithLimits(html: string): Node {
  let elements = 0;
  const limited: TreeAdapter<Htmlparser2TreeAdapterMap> = {
    ...adapter,
    createElement(tagName, namespace, attrs) {
      if (++elements > MAX_ELEMENTS) throw new PageTooComplexToReadError('it is built from too many elements');
      return adapter.createElement(tagName, namespace, attrs);
    },
    onItemPush(item) {
      let depth = 0;
      for (let node: Node['parent'] = item; node && depth <= MAX_DEPTH + 1; node = node.parent) depth++;
      // The chain ends at the document, which is not an element.
      if (depth > MAX_DEPTH + 1) throw new PageTooComplexToReadError('its content is nested too deeply');
    }
  };
  return parse(html, { treeAdapter: limited });
}

export function assertReadable(html: string): void {
  assertFewAttributes(html);
  // Walk without recursion; this also covers elements that were never open, such as <img>.
  const stack: Array<[Node, number]> = [[parseWithLimits(html), 0]];
  let totalDepth = 0;
  while (stack.length) {
    const [node, depth] = stack.pop()!;
    if ('attribs' in node) {
      totalDepth += depth;
      if (depth > MAX_DEPTH || totalDepth > MAX_TOTAL_DEPTH) {
        throw new PageTooComplexToReadError('its content is nested too deeply');
      }
    }
    if ('children' in node) for (const child of node.children) stack.push([child, depth + 1]);
  }
}
