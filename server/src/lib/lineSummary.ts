/**
 * For two versions too big to compare: how many lines are on one side only,
 * with a few examples. Lines are matched by exact text and nothing is paired,
 * so it stays linear in the length of the two texts.
 */

const EXAMPLES = 2;
const EXAMPLE_LENGTH = 80;

function quote(line: string): string {
  // Control and direction characters could disguise what the notice says.
  const chars = Array.from(line.slice(0, EXAMPLE_LENGTH * 4).replace(/[\p{Cc}\p{Cf}\p{Cs}]/gu, ''));
  const cut = chars.length > EXAMPLE_LENGTH || line.length > EXAMPLE_LENGTH * 4;
  return `“${chars.slice(0, EXAMPLE_LENGTH).join('')}${cut ? '…' : ''}”`;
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
    if (newExamples.length < EXAMPLES) newExamples.push(quote(line));
  }

  let removed = 0;
  for (const count of left.values()) removed += count;
  const oldExamples: string[] = [];
  for (const line of oldLines) {
    if (oldExamples.length === Math.min(EXAMPLES, removed)) break;
    if (left.get(line)) oldExamples.push(quote(line));
  }

  if (!added && !removed) return 'no lines were added or removed (their order or the heading may differ).';
  return (
    `${added} ${added === 1 ? 'line appears' : 'lines appear'} only in the new version and ${removed} only in the old` +
    ' (an edited line counts once in each).' +
    (added ? ` New: ${newExamples.join('; ')}.` : '') +
    (removed ? ` Old: ${oldExamples.join('; ')}.` : '')
  );
}
