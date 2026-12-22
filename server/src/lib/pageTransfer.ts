/**
 * Sending a cleaned page between threads. A thread copy repeats a string every
 * time it appears, and every section lists the headings above it, so one long
 * heading over many sections would be copied thousands of times. Send each
 * heading once.
 */
import type { CleanedPage, Section } from '../types.js';

export interface PackedPage extends Omit<CleanedPage, 'sections'> {
  headings: string[];
  sections: Array<Omit<Section, 'trail'> & { trail: number[] }>;
}

export function packPage(page: CleanedPage): PackedPage {
  const ids = new Map<string, number>();
  const headings: string[] = [];
  const id = (heading: string) => {
    let n = ids.get(heading);
    if (n === undefined) ids.set(heading, (n = headings.push(heading) - 1));
    return n;
  };
  return { ...page, headings, sections: page.sections.map((s) => ({ ...s, trail: s.trail.map(id) })) };
}

export function unpackPage({ headings, sections, ...page }: PackedPage): CleanedPage {
  return { ...page, sections: sections.map((s) => ({ ...s, trail: s.trail.map((n) => headings[n]!) })) };
}
