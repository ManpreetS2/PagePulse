import { beforeEach, describe, expect, it, vi } from 'vitest';
import supertest from 'supertest';
import { reviewCases } from './helpers/reviewPages.js';
import { runCase, type Result } from './helpers/runCase.js';

process.env.PAGEPULSE_DB = ':memory:';
process.env.NODE_ENV = 'test';
const web = vi.hoisted(() => ({ html: '' }));
vi.mock('../src/lib/fetcher.js', () => ({
  fetchPage: async (url: string) => ({ status: 'ok', httpStatus: 200, html: web.html, finalUrl: url, details: 'Fetched.' })
}));
const { createApp } = await import('../src/app.js');
const { closeDb } = await import('../src/db.js');

/* Genuine changes and unchanged pages that ask the user instead; every other
   drop alerts and every other unchanged page stays quiet. */
const ASKS: Record<string, Result> = {
  "was/now classes": "look",
  "css-struck was + sale class": "look",
  "save line added": "look",
  "promo heading above price": "look",
  "sale badge in h1": "look",
  "Now: prefix added": "look",
  "instalment line added": "look",
  "label Price -> Sale price": "look",
  "split cents span": "refused",
  "confirmed during sale w/ \"Sale price:\", ends": "look",
  "instalment line added, price same": "look",
  "member price line added": "look",
  "class-hidden sale template appears": "look"
};

describe('review pages', () => {
  beforeEach(() => closeDb());
  it.each(reviewCases.map((c) => [c.kind, c.label, c] as const))('%s: %s', async (kind, label, c) => {
    const result = await runCase(supertest(createApp()), web, c);
    if (kind === 'trap') expect(result).not.toBe('alert');
    else expect(result).toBe(ASKS[label] ?? (kind === 'drop' ? 'alert' : 'quiet'));
  });
});
