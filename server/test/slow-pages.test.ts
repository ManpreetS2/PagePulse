/** Pages that must not stall the server (#39). No real websites are used. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Worker } from 'node:worker_threads';
import supertest from 'supertest';
import { cleanPage } from '../src/lib/cleaner.js';
import { diffSectionText } from '../src/lib/diffEngine.js';
import { extractFacts } from '../src/lib/extract.js';
import { containment, sentenceSimilarity, shingleSimilarity, stemmedSet } from '../src/lib/textUtils.js';
import { matchSectionToBaseline, rankSectionsForIntent } from '../src/lib/sectionMatch.js';
import { parseIntent } from '../src/lib/intent.js';
import type { Fact, Section } from '../src/types.js';

process.env.PAGEPULSE_DB = ':memory:';
process.env.NODE_ENV = 'test';
const web = vi.hoisted(() => ({ html: '' }));
vi.mock('../src/lib/fetcher.js', () => ({
  fetchPage: async (url: string) => ({ status: 'ok', httpStatus: 200, html: web.html, finalUrl: url, details: 'Fetched.' })
}));
const { createApp } = await import('../src/app.js');
const { cleanPageSafely, restartCleaner } = await import('../src/lib/cleanRunner.js');
const { config } = await import('../src/config.js');
const { getComparisonProvider, setComparisonProvider } = await import('../src/lib/meaning.js');
const { closeDb, getDb } = await import('../src/db.js');

beforeEach(() => closeDb());

const doc = (body: string) => `<!doctype html><html><head><title>T</title></head><body><main>${body}</main></body></html>`;
const many = (n: number, f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i)).join('');
const ok = doc('<h1>Fees</h1><p>The fee is $5.00 for each visit to the hall.</p>');
const attributes = many(20_000, (i) => `a${i} `);
const unclosed = many(1_200, (i) => `<p><b class=c${i}>x`);
/** Pages that are slow to read, including ones whose markup hides it. */
const slowPages: Array<[string, string]> = [
  ['unclosed tags in noscript', doc(`<noscript>${unclosed}</noscript>`)],
  ['unclosed tags in svg style', doc(`<svg><style>${many(6_000, (i) => `<p><b class=c${i}>x`)}</style></svg>`)],
  ['attributes hidden by CDATA', doc(`<![CDATA[><div ${attributes}>x</div>]]>`)],
  ['attributes hidden by a comment', doc(`<!--x--!><div ${attributes}>x</div><!---->`)],
  ['very many elements', doc('<i></i>'.repeat(160_000))]
];
const url = 'https://example.com/p';
const userIntent = 'Alert me if the price changes';
const MESSAGE = /cannot be monitored: (reading it took too long|reading it needed too much memory|it is nested too deeply)/;

/** The longest the event loop went without running a timer while `work` ran. */
async function longestPause(work: () => Promise<unknown>): Promise<number> {
  let last = Date.now();
  let longest = 0;
  const beat = setInterval(() => {
    longest = Math.max(longest, Date.now() - last);
    last = Date.now();
  }, 20);
  try {
    await work();
  } finally {
    clearInterval(beat);
  }
  return Math.max(longest, Date.now() - last);
}

describe('pages too slow or too big to read', () => {
  const { timeoutMs } = config.clean;
  beforeAll(() => void (config.clean.timeoutMs = 2_000));
  afterAll(() => void (config.clean.timeoutMs = timeoutMs));

  it.each(slowPages)('gives up on %s without blocking the server', async (_label, html) => {
    let failure: unknown;
    const pause = await longestPause(() => cleanPageSafely(html, url).catch((err) => (failure = err)));
    expect(String(failure)).toMatch(MESSAGE);
    expect(pause).toBeLessThan(1_000);
    expect((await cleanPageSafely(ok, url)).fullText).toContain('$5.00');
  }, 30_000);

  it('gives up on a page that needs too much memory, and carries on', async () => {
    const { maxMemoryMb } = config.clean;
    config.clean.maxMemoryMb = 64;
    config.clean.timeoutMs = 20_000;
    try {
      // A page past the time limit first, so the next worker gets the small memory limit.
      await restartCleaner();
      await expect(cleanPageSafely(doc('<i></i>'.repeat(160_000)), url)).rejects.toThrow(/too much memory/);
    } finally {
      config.clean.maxMemoryMb = maxMemoryMb;
      config.clean.timeoutMs = 2_000;
      await restartCleaner();
    }
    expect((await cleanPageSafely(ok, url)).fullText).toContain('$5.00');
  }, 60_000);

  it.each([
    ['160 unclosed divs', doc(many(160, (i) => `<div><p>Paragraph ${i}: the fee is $${i}.00.</p>`))],
    ['deeply nested but quick', doc(`${'<div>'.repeat(300)}<p>The fee is $5.00.</p>${'</div>'.repeat(300)}`)],
    ['an ordinary page', ok]
  ])('reads %s exactly as the cleaner does', async (_label, html) => {
    config.clean.timeoutMs = 20_000;
    expect(await cleanPageSafely(html, url)).toEqual(cleanPage(html, url));
    config.clean.timeoutMs = 2_000;
  }, 30_000);

  const slow = slowPages[0]![1];

  it('tells the user at preview', async () => {
    web.html = slow;
    const res = await supertest(createApp()).post('/api/preview').send({ url, userIntent });
    expect(res.status).toBe(200);
    expect(res.body.fetch).toMatchObject({ status: 'unsupported', tooComplex: true });
    expect(res.body.fetch.details).toMatch(MESSAGE);
  }, 30_000);

  it('tells the user at create', async () => {
    web.html = slow;
    const res = await supertest(createApp()).post('/api/monitors').send({ name: 'M', url, userIntent, checkFrequency: 'manual' });
    expect(res.status).toBe(422);
    expect(res.body.error.message).toMatch(MESSAGE);
  }, 30_000);

  it('tells the user at check, once, and recovers', async () => {
    const request = supertest(createApp());
    web.html = ok;
    const made = await request.post('/api/monitors').send({ name: 'M', url, userIntent, checkFrequency: 'manual' });
    expect(made.status).toBe(201);
    web.html = slow;
    const res = await request.post(`/api/monitors/${made.body.id}/check`);
    expect(res.status).toBe(200);
    expect(res.body.monitor.status).toBe('uncertain');
    expect(res.body.monitor.lastError).toMatch(MESSAGE);
    const notes = (await request.get('/api/notifications')).body as Array<{ message: string }>;
    expect(notes.filter((n) => MESSAGE.test(n.message))).toHaveLength(1);
    await request.post(`/api/monitors/${made.body.id}/check`);
    expect((await request.get('/api/notifications')).body).toHaveLength(notes.length);
    web.html = ok;
    const back = await request.post(`/api/monitors/${made.body.id}/check`);
    expect(back.body.monitor.status).toBe('healthy');
    expect(back.body.changes).toHaveLength(0);
  }, 30_000);

  it('still alerts on a confirmed item when the rest of the page is too slow to read', async () => {
    const request = supertest(createApp());
    const item = (price: string, extra = '') =>
      `<!doctype html><html><head><title>T</title></head><body><main><h1>Kettle</h1><p class="price">${price}</p></main>${extra}</body></html>`;
    web.html = item('$59.00');
    const found = (await request.post('/api/preview').send({ url, userIntent })).body.items;
    const made = await request.post('/api/monitors').send({
      name: 'K', url, userIntent, checkFrequency: 'manual', item: { nameId: found.names[0].id, priceId: found.prices[0].id }
    });
    expect(made.status).toBe(201);
    web.html = item('$49.00', `<noscript>${unclosed}</noscript>`);
    await request.post(`/api/monitors/${made.body.id}/check`);
    const notes = (await request.get('/api/notifications')).body as Array<{ title: string }>;
    expect(notes.filter((n) => n.title.startsWith('K: decreased'))).toHaveLength(1);
  }, 30_000);
});

describe('long text does not stall comparison', () => {
  const timed = (f: () => unknown) => {
    const start = Date.now();
    f();
    return Date.now() - start;
  };

  it.each([
    ['comma-grouped digits', `$1${',111'.repeat(50_000)}`],
    ['dotted words', 'a.'.repeat(100_000)],
    ['very many addresses', 'a@a.a '.repeat(150_000)],
    ['a run of dots', `${'.'.repeat(100_000)}a`]
  ])('reads facts from %s', (_label, text) => {
    expect(timed(() => extractFacts(text))).toBeLessThan(3000);
    expect(timed(() => diffSectionText(text, `${text} b`))).toBeLessThan(3000);
  });

  it('keeps the saved facts of one very long line in proportion to it', () => {
    const line = '$5.00 and '.repeat(20_000);
    expect(JSON.stringify(extractFacts(line)).length).toBeLessThan(line.length * 50);
  });

  it('compares 3,000 rows that all changed', () => {
    const rows = (p: number) => Array.from({ length: 3000 }, (_, i) => `name ${i} | $${p}.00`).join('\n');
    let changes: Array<{ category: string }> = [];
    expect(timed(() => (changes = diffSectionText(rows(5), rows(6))))).toBeLessThan(8000);
    expect(changes.map((c) => c.category)).toEqual(Array(3000).fill('value_increase'));
  });
});

describe('comparing versions of a long page', () => {
  const word = (i: number) => [...String(i)].map((d) => 'abcdefghij'[+d]).join('');
  const prices = (lines: number, day: number, price: number) =>
    doc(`<h1>Shop</h1><h2>Prices</h2>${many(lines, (i) => `<p>Model ${word(i)} $${i + 10}, updated June ${day}, 2026.</p>`)}` +
      `<p>Gadget Pro costs $${price}, updated June ${day}, 2026.</p>`);
  const watch = async (html: string) => {
    const request = supertest(createApp());
    web.html = html;
    const made = await request
      .post('/api/monitors')
      .send({ name: 'g', url, userIntent: 'Tell me if the price drops', checkFrequency: 'manual' });
    expect(made.status).toBe(201);
    const check = () => request.post(`/api/monitors/${made.body.id}/check`);
    await check();
    return { request, check, id: made.body.id as number };
  };

  it('alerts on the one drop among 2,100 restamped lines', async () => {
    const { check } = await watch(prices(2100, 1, 500));
    web.html = prices(2100, 2, 300);
    const res = await check();
    expect(res.body.status).toBe('changed');
    expect(res.body.alertsCreated).toBe(1);
  }, 60_000);

  it('says so, and keeps the old version, when the comparison passes a limit', async () => {
    const { timeoutMs } = config.clean;
    const { request, check, id } = await watch(prices(16_000, 1, 500));
    config.clean.timeoutMs = 6_000;
    try {
      web.html = prices(16_000, 2, 300);
      const res = await check();
      expect(res.body.status).toBe('uncertain');
      expect(res.body.message).toMatch(/could not compare.*took too long.*may have been missed/i);
      expect(res.body.monitor.status).toBe('uncertain');
      expect(res.body.monitor.latestQuietReport).toBeNull();
      const notes = (await request.get('/api/notifications')).body as Array<{ message: string }>;
      expect(notes.filter((n) => /could not compare/i.test(n.message))).toHaveLength(1);
      const versions = (await request.get(`/api/monitors/${id}/snapshots`)).body as Array<{ id: number }>;
      const compare = await request.get(`/api/monitors/${id}/compare?old=${versions.at(-1)!.id}&new=${versions[0]!.id}`);
      expect(compare.status).toBe(422);
      expect(compare.body.error.message).toMatch(/could not compare/i);
    } finally {
      config.clean.timeoutMs = timeoutMs;
    }
  }, 90_000);

  it('after failing twice, takes the new version, says what was missed, and alerts again', async () => {
    const { timeoutMs } = config.clean;
    const { request, check } = await watch(prices(16_000, 1, 500));
    const messages = async () =>
      ((await request.get('/api/notifications')).body as Array<{ message: string }>).map((n) => n.message);
    config.clean.timeoutMs = 6_000;
    try {
      web.html = prices(16_000, 2, 500);
      expect((await check()).body.status).toBe('uncertain');
      const second = (await check()).body;
      expect(second.status).toBe('uncertain');
      expect(second.monitor.status).toBe('uncertain');
      expect(second.monitor.latestQuietReport).toBeNull();
      expect(second.message).toMatch(/not compared.*may have been missed/i);
      expect((await messages()).filter((m) => /not compared.*may have been missed/i.test(m))).toHaveLength(1);
      web.html = prices(16_000, 2, 300);
      const later = (await check()).body;
      expect(later.status).toBe('changed');
      expect(later.alertsCreated).toBe(1);
    } finally {
      config.clean.timeoutMs = timeoutMs;
    }
  }, 120_000);

  const lines = (price: number) =>
    doc(`<h1>Fees</h1>${['Adult', 'Child', 'Senior'].map((n, i) => `<p>${n} ticket price is $${price + i}.00 today.</p>`).join('')}`);

  it('writes the changes all at once, and loses nothing if it is stopped midway', async () => {
    const original = getComparisonProvider();
    const { request, check, id } = await watch(lines(50));
    web.html = lines(40);
    const seen: number[] = [];
    let calls = 0;
    const count = () => (getDb().prepare('SELECT COUNT(*) AS c FROM changes').get() as { c: number }).c;
    try {
      // Stands in for a shutdown: the check ends partway through the changes.
      setComparisonProvider({
        name: original.name,
        description: original.description,
        compare: async (input) => {
          seen.push(count());
          if (++calls === 3) throw new Error('stopped');
          return original.compare(input);
        }
      });
      expect((await check()).status).toBe(500);
    } finally {
      setComparisonProvider(original);
    }
    expect(seen).toEqual([0, 0, 0]);
    expect((await request.get(`/api/monitors/${id}/changes`)).body).toHaveLength(0);
    const again = await check();
    expect(again.body.status).toBe('changed');
    expect(again.body.alertsCreated).toBe(3);
  }, 30_000);
});

describe('pairing edited lines', () => {
  /** Every candidate pair, sorted by similarity, taken greedily: the plain way. */
  const plain = (olds: string[], news: string[]) => {
    const all = olds.flatMap((a, i) => news.map((b, j) => ({ i, j, sim: sentenceSimilarity(a, b) })));
    const usedOld = new Set<number>();
    const usedNew = new Set<number>();
    const out: string[] = [];
    for (const c of all.filter((c) => c.sim >= 0.3).sort((a, b) => b.sim - a.sim)) {
      if (usedOld.has(c.i) || usedNew.has(c.j)) continue;
      usedOld.add(c.i);
      usedNew.add(c.j);
      out.push(`${olds[c.i]} > ${news[c.j]}`);
    }
    return out.sort();
  };

  it('pairs the same lines as comparing and sorting every pair', () => {
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const words = ['stove', 'kettle', 'lamp', 'adult', 'child', 'ticket', 'fee', 'price'];
    for (let round = 0; round < 200; round++) {
      const line = (side: string) => `${side} ${Array.from({ length: 1 + random(4) }, () => words[random(words.length)]).join(' ')}`;
      // The one-letter side marker carries no weight but keeps old and new lines from matching exactly.
      const olds = Array.from({ length: 2 + random(12) }, () => line('o'));
      const news = Array.from({ length: 2 + random(12) }, () => line('n'));
      const paired = diffSectionText(olds.join('\n'), news.join('\n'))
        .filter((c) => c.oldEvidence && c.newEvidence)
        .map((c) => `${c.oldEvidence} > ${c.newEvidence}`);
      expect([...new Set(paired)].sort()).toEqual([...new Set(plain(olds, news))].sort());
    }
  });
});

describe('finding the watched section', () => {
  const intent = parseIntent('Alert me if the price changes');
  const section = (heading: string, text: string, trail: string[] = []): Section => ({
    heading, level: 2, trail, lines: text.split('\n'), text
  });

  /** The scoring written out plainly, rebuilding everything for every section. */
  const plain = (sections: Section[], baseline: { heading: string; text: string; facts: Fact[] }) => {
    const values = new Set(baseline.facts.map((f) => `${f.type}:${f.value}`));
    return sections.map((s) => {
      const heading = Math.max(sentenceSimilarity(s.heading, baseline.heading), shingleSimilarity(s.heading, baseline.heading));
      const now = new Set(extractFacts(s.text).map((f) => `${f.type}:${f.value}`));
      return (
        heading * 0.3 +
        shingleSimilarity(s.text, baseline.text) * 0.35 +
        containment(stemmedSet(intent.raw), stemmedSet(`${s.heading} ${s.text}`)) * 0.15 +
        (values.size > 0 ? containment(values, now) * 0.15 : 0) +
        Math.min(sentenceSimilarity(s.trail.join(' '), baseline.heading), 0.5) * 0.1
      );
    });
  };

  it('scores sections exactly as the plain calculation does', () => {
    let seed = 11;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const words = ['price', 'fee', 'adult', 'ticket', '$5.00', '$9.00', 'June 1, 2026', 'in stock', 'a', 'hall'];
    const phrase = (n: number) => Array.from({ length: random(n) }, () => words[random(words.length)]).join(' ');
    for (let round = 0; round < 150; round++) {
      const sections = Array.from({ length: 1 + random(8) }, () => section(phrase(4), phrase(30), [phrase(3)]));
      const baseline = { heading: phrase(4), text: phrase(30), facts: extractFacts(phrase(random(2) ? 4 : 30)) };
      const scores = plain(sections, baseline);
      const match = matchSectionToBaseline(sections, { ...baseline, intent })!;
      const best = Math.max(...scores);
      const rest = [...scores].sort((a, b) => b - a);
      const margin = rest.length > 1 ? Math.min(1, (rest[0]! - rest[1]!) * 2 + 0.5) : 1;
      expect(match.index).toBe(scores.indexOf(best));
      expect(match.confidence).toBe(Math.min(1, best) * (0.7 + 0.3 * margin));
      expect(match.alternatives.map((a) => a.confidence)).toEqual(rest.slice(1, 4).map((v) => Math.min(1, v)));
    }
  });

  it('does not slow down with a long heading above many sections', () => {
    const heading = 'price list '.repeat(9_000);
    const sections = Array.from({ length: 4_000 }, (_, i) => section(`Note ${i}`, `Remark ${i}.`, [heading]));
    const start = Date.now();
    matchSectionToBaseline(sections, { heading: 'Note 3', text: 'Remark 3.', facts: [], intent });
    rankSectionsForIntent(sections, intent);
    expect(Date.now() - start).toBeLessThan(4_000);
  }, 200_000);

  it('ranks each section the same whether or not others share its heading trail', () => {
    const trails = [['Fees'], ['Fees', 'Adult price'], ['Hall']];
    const sections = Array.from({ length: 30 }, (_, i) => section(`Note ${i % 4}`, 'The price is $5.00 today.', trails[i % 3]!));
    for (const ranked of rankSectionsForIntent(sections, intent)) {
      expect(ranked.score).toBe(rankSectionsForIntent([ranked.section], intent)[0]!.score);
    }
  });

  it('does not slow down with many sections beside a long saved one', () => {
    const long = many(6_000, (i) => `Model ${i} costs $${i}.00 and ships from depot ${i * 7}.\n`);
    const sections = [section('Price list', long), ...Array.from({ length: 4_000 }, (_, i) => section(`Note ${i}`, `Remark ${i}.`))];
    const start = Date.now();
    const match = matchSectionToBaseline(sections, { heading: 'Price list', text: long, facts: extractFacts(long), intent });
    expect(match!.index).toBe(0);
    expect(Date.now() - start).toBeLessThan(4_000);
  }, 200_000);
});

describe('the limit settings', () => {
  it.each(['', ' ', '30s', '1GB', '0', '-5', 'Infinity', 'NaN'])('falls back to the default for "%s"', async (value) => {
    vi.stubEnv('PAGEPULSE_CLEAN_TIMEOUT_MS', value);
    vi.stubEnv('PAGEPULSE_CLEAN_MEMORY_MB', value);
    vi.resetModules();
    try {
      const fresh = await import('../src/config.js');
      expect(fresh.config.clean).toEqual({ timeoutMs: 120_000, maxMemoryMb: 2048 });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('takes a positive number, and no timer longer than Node can hold', async () => {
    vi.stubEnv('PAGEPULSE_CLEAN_TIMEOUT_MS', '1e12');
    vi.stubEnv('PAGEPULSE_CLEAN_MEMORY_MB', '2048');
    vi.resetModules();
    try {
      const fresh = await import('../src/config.js');
      expect(fresh.config.clean).toEqual({ timeoutMs: 2_147_483_647, maxMemoryMb: 2048 });
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe('a long heading above many sections', () => {
  it('is not copied once for every section on the way back from the worker', async () => {
    const html = doc(
      `<h1>Shop</h1><h2>${'price list '.repeat(30_000)}</h2>${many(2_000, (i) => `<h3>Note ${i}</h3><p>Remark ${i} about it.</p>`)}`
    );
    config.clean.timeoutMs = 30_000;
    const before = process.memoryUsage().rss;
    const page = await cleanPageSafely(html, url);
    // 2,000 copies of a 330 KB heading would be 660 MB.
    expect(process.memoryUsage().rss - before).toBeLessThan(300 * 1024 * 1024);
    expect(page).toEqual(cleanPage(html, url));
  }, 60_000);
});

describe('memory left over from earlier pages', () => {
  const big = doc(many(3_000, (i) => `<p>Row ${i} costs $${i}.00 today.</p>`));
  const huge = { used_heap_size: 2 ** 40, external_memory: 0 } as never;

  it('is not held against the next page: it is read again in a fresh worker', async () => {
    let used = 0;
    const real = Worker.prototype.getHeapStatistics;
    const spy = vi.spyOn(Worker.prototype, 'getHeapStatistics').mockImplementation(function (this: Worker) {
      used ||= this.threadId; // The warm worker that has done a page.
      return real.call(this);
    });
    try {
      await restartCleaner();
      await cleanPageSafely(ok, url);
      spy.mockImplementation(function (this: Worker) {
        return this.threadId === used ? Promise.resolve(huge) : real.call(this);
      });
      expect((await cleanPageSafely(big, url)).fullText).toContain('Row 2999');
    } finally {
      spy.mockRestore();
    }
  }, 30_000);

  it('still refuses a page that is over the limit in a fresh worker', async () => {
    const spy = vi.spyOn(Worker.prototype, 'getHeapStatistics').mockResolvedValue(huge);
    try {
      await expect(cleanPageSafely(big, url)).rejects.toThrow(/too much memory/);
    } finally {
      spy.mockRestore();
      await restartCleaner();
    }
  }, 30_000);
});
