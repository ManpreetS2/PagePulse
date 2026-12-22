import { beforeEach, describe, expect, it, vi } from 'vitest';
import supertest from 'supertest';
import { ownTraps } from './helpers/ownTraps.js';
import { runCase } from './helpers/runCase.js';

process.env.PAGEPULSE_DB = ':memory:';
process.env.NODE_ENV = 'test';
const web = vi.hoisted(() => ({ html: '' }));
vi.mock('../src/lib/fetcher.js', () => ({
  fetchPage: async (url: string) => ({ status: 'ok', httpStatus: 200, html: web.html, finalUrl: url, details: 'Fetched.' })
}));
const { createApp } = await import('../src/app.js');
const { closeDb } = await import('../src/db.js');

beforeEach(() => closeDb());

describe('second trap set', () => {
  it.each(ownTraps.filter((t) => !t.known).map((t) => [t.label, t] as const))('no alert: %s', async (_label, t) => {
    const result = await runCase(supertest(createApp()), web, t);
    expect(result).not.toBe('alert');
  });
  it.each(ownTraps.filter((t) => t.known).map((t) => [t.label, t] as const))('KNOWN LIMIT, still alerts: %s', async (_label, t) => {
    expect(await runCase(supertest(createApp()), web, t)).toBe('alert');
  });
});
