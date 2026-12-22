/**
 * For two versions too big to compare: how many lines are on one side only,
 * with a few examples. Lines are matched by exact text and nothing is paired,
 * so it stays linear in the length of the two texts.
 */

const EXAMPLES = 2;
const EXAMPLE_LENGTH = 80;
/** Characters shown ahead of the difference in a long line. */
const LEAD = 20;

/** A line as a reader would see it: without differences that do not show. */
function visible(line: string): string {
  // Control and direction characters could also disguise what the notice says.
  return line
    .normalize('NFC')
    .replace(/[\p{Cf}\p{Cs}\p{Default_Ignorable_Code_Point}]/gu, '')
    .replace(/[\s\p{Cc}]+/gu, ' ')
    .trim();
}

/** A short excerpt, starting near where the line differs from the other one. */
function quote(line: string, other = ''): string {
  let differs = 0;
  while (differs < line.length && line[differs] === other[differs]) differs++;
  let start = differs < EXAMPLE_LENGTH - LEAD ? 0 : differs - LEAD;
  // Do not start in the middle of a character.
  if (/[\udc00-\udfff]/.test(line.charAt(start))) start--;
  const piece = line.slice(start, start + EXAMPLE_LENGTH * 4);
  const chars = Array.from(piece);
  const cut = chars.length > EXAMPLE_LENGTH || start + piece.length < line.length;
  return `“${start ? '…' : ''}${chars.slice(0, EXAMPLE_LENGTH).join('')}${cut ? '…' : ''}”`;
}

/** Excerpts for both sides, leaving out any that would read the same as another. */
function examples(added: string[], removed: string[]): { added: string[]; removed: string[] } {
  const news = added.map(visible);
  const olds = removed.map(visible);
  const newQuotes = new Set(news.flatMap((line, i) => (line ? [quote(line, olds[i])] : [])));
  const oldQuotes = new Set(olds.flatMap((line, i) => (line ? [quote(line, news[i])] : [])));
  return {
    added: [...newQuotes].filter((q) => !oldQuotes.has(q)),
    removed: [...oldQuotes].filter((q) => !newQuotes.has(q))
  };
}

export function summarizeLineChanges(oldText: string, newText: string): string {
  const oldLines = oldText.split('\n');
  /** Old lines not yet matched by a new one. */
  const left = new Map<string, number>();
  for (const line of oldLines) left.set(line, (left.get(line) ?? 0) + 1);

  let added = 0;
  const newExamples: string[] = [];
  for (const line of newText.split('\n')) {
    const count = left.get(line);
    if (count) {
      left.set(line, count - 1);
      continue;
    }
    added++;
    if (newExamples.length < EXAMPLES) newExamples.push(line);
  }

  let removed = 0;
  for (const count of left.values()) removed += count;
  const oldExamples: string[] = [];
  for (const line of oldLines) {
    if (oldExamples.length === Math.min(EXAMPLES, removed)) break;
    if (left.get(line)) oldExamples.push(line);
  }

  if (!added && !removed) return 'no lines were added or removed (their order or the heading may differ).';
  const shown = examples(newExamples, oldExamples);
  return (
    `${added} ${added === 1 ? 'line appears' : 'lines appear'} only in the new version and ${removed} only in the old` +
    ' (an edited line counts once in each).' +
    (shown.added.length ? ` New: ${shown.added.join('; ')}.` : '') +
    (shown.removed.length ? ` Old: ${shown.removed.join('; ')}.` : '')
  );
}
