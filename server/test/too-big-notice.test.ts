/** The notice for two versions too big to compare also counts the lines. No real websites are used. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import supertest from 'supertest';

process.env.PAGEPULSE_DB = ':memory:';
process.env.NODE_ENV = 'test';
const web = vi.hoisted(() => ({ html: '' }));
vi.mock('../src/lib/fetcher.js', () => ({
  fetchPage: async (url: string) => ({ status: 'ok', httpStatus: 200, html: web.html, finalUrl: url, details: 'Fetched.' })
}));
// The comparison itself always passes its limit here, so no huge page is needed.
vi.mock('../src/lib/cleanRunner.js', async (original) => {
  const real = await original<typeof import('../src/lib/cleanRunner.js')>();
  return {
    ...real,
    diffSectionTextSafely: async () => {
      throw new real.VersionsTooBigToCompareError('time');
    }
  };
});
const { createApp } = await import('../src/app.js');
const { closeDb, getDb } = await import('../src/db.js');
const { summarizeLineChanges } = await import('../src/lib/lineSummary.js');

beforeEach(() => closeDb());

const page = (lines: string[]) =>
  `<!doctype html><html><head><title>T</title></head><body><main><h1>Fees</h1>${lines.map((l) => `<p>${l}</p>`).join('')}</main></body></html>`;
const fees = (price: number, extra: string[] = []) =>
  page(['Adult ticket price', `The adult fee is $${price}.00 today`, 'Open every day of the week', ...extra]);

describe('line summary', () => {
  it('counts lines on one side only, keeping repeats and ignoring moves', () => {
    expect(summarizeLineChanges('a\nb\nb\nc', 'c\nb\na\nd\nd')).toBe(
      '2 lines appear only in the new version and 1 only in the old (an edited line counts once in each). New: “d”; “d”. Old: “b”.'
    );
    expect(summarizeLineChanges('a\nb', 'b\na')).toBe('no lines were added or removed (their order or the heading may differ).');
    expect(summarizeLineChanges('a', 'a\n<b>x</b>')).toBe(
      '1 line appears only in the new version and 0 only in the old (an edited line counts once in each). New: “<b>x</b>”.'
    );
  });

  it('keeps examples few, short and free of control characters', () => {
    const long = (p: string) => Array.from({ length: 50 }, (_, i) => `${p}${i} \u202e${'😀'.repeat(500)}`).join('\n');
    const text = summarizeLineChanges(long('o'), long('n'));
    expect(text).toContain('50 lines appear only in the new version and 50 only in the old');
    expect(text.match(/“/g)).toHaveLength(4);
    expect(Array.from(text).length).toBeLessThan(600);
    expect(text).not.toContain('\u202e');
    expect(encodeURIComponent(text)).toBeTruthy(); // Throws on half an emoji.
  });

  it('takes a moment on text as large as a page can be', () => {
    const big = (p: string) => Array.from({ length: 200_000 }, (_, i) => `${p} ${i}`).join('\n');
    const start = Date.now();
    expect(summarizeLineChanges(big('old'), big('new'))).toContain('200000 lines appear');
    expect(Date.now() - start).toBeLessThan(3000);
  });
});

describe('the notice for versions too big to compare', () => {
  const watch = async () => {
    const request = supertest(createApp());
    web.html = fees(5);
    const made = await request
      .post('/api/monitors')
      .send({ name: 'F', url: 'https://example.com/p', userIntent: 'Alert me if the price changes', checkFrequency: 'manual' });
    expect(made.status).toBe(201);
    const check = async () => (await request.post(`/api/monitors/${made.body.id}/check`)).body;
    await check();
    const notes = async () => (await request.get('/api/notifications')).body as Array<{ message: string }>;
    return { check, notes };
  };

  it('says how many lines changed, then still spots the second failure', async () => {
    const { check, notes } = await watch();
    web.html = fees(9);
    const first = await check();
    expect(first.message).toMatch(/^PagePulse could not compare/);
    expect(first.message).toContain('1 line appears only in the new version and 1 only in the old');
    expect(first.message).toContain('New: “The adult fee is $9.00 today”. Old: “The adult fee is $5.00 today”.');
    expect((await notes())[0]!.message).toBe(first.message);
    const second = await check();
    expect(second.message).toMatch(/happened twice in a row.*A simple line count was still possible: 1 line /);
    expect(await notes()).toHaveLength(2);
  }, 30_000);

  it('does not notify again when only the counts differ', async () => {
    const { check, notes } = await watch();
    web.html = fees(9);
    const first = await check();
    // Stop the failed version counting as one, so the next failure is a "first" one again.
    getDb().prepare("UPDATE snapshots SET fetchDetails = '' WHERE fetchStatus = 'unsupported'").run();
    web.html = fees(9, ['A new notice about parking']);
    const again = await check();
    expect(again.message).not.toBe(first.message);
    expect(again.monitor.lastError).toBe(again.message);
    expect(await notes()).toHaveLength(1);
  }, 30_000);
});
