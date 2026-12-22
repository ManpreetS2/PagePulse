/**
 * Pause, delete and edit requests that arrive while a check is in flight (#2).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import supertest from 'supertest';

process.env.PAGEPULSE_DB = ':memory:';
process.env.NODE_ENV = 'test';

/** Each fetch waits on `gate` (when set) before returning `page`. */
const fetchControl = vi.hoisted(() => ({
  gate: null as Promise<void> | null,
  started: null as (() => void) | null,
  page: '',
  status: 'ok' as 'ok' | 'http_error'
}));

vi.mock('../src/lib/fetcher.js', () => ({
  fetchPage: async (url: string) => {
    fetchControl.started?.();
    if (fetchControl.gate) await fetchControl.gate;
    return {
      status: fetchControl.status,
      html: fetchControl.status === 'ok' ? fetchControl.page : '',
      finalUrl: url,
      details: fetchControl.status === 'ok' ? 'Fetched.' : 'HTTP 500.'
    };
  }
}));

const { createApp } = await import('../src/app.js');
const { getDb, closeDb } = await import('../src/db.js');
const { getComparisonProvider } = await import('../src/lib/meaning.js');
const { schedulerTick } = await import('../src/scheduler.js');
const { recoverStuckCheckingMonitors } = await import('../src/lib/stuckChecks.js');
const { runScenario } = await import('../src/lab/evalRunner.js');
const { EVAL_SCENARIOS } = await import('../src/lab/scenarios.js');

const page = (gpa: string) =>
  `<html><body><main><h2>Transfer requirements</h2><p>The minimum transfer GPA is ${gpa} for all applicants to the college.</p></main></body></html>`;

let request: ReturnType<typeof supertest>;

beforeEach(() => {
  closeDb();
  request = supertest(createApp());
  fetchControl.gate = null;
  fetchControl.started = null;
  fetchControl.status = 'ok';
  fetchControl.page = page('3.20');
});

afterEach(() => {
  vi.restoreAllMocks();
  closeDb();
});

/** A monitor with a saved 3.20 baseline. */
async function monitorWithBaseline(): Promise<number> {
  const id = Number(
    getDb()
      .prepare(
        `INSERT INTO monitors (name, url, userIntent, selectedSectionHeading, checkFrequency)
         VALUES ('GPA', 'https://example.com/', 'Alert me if the minimum GPA changes', 'Transfer requirements', 'hourly')`
      )
      .run().lastInsertRowid
  );
  const baseline = await request.post(`/api/monitors/${id}/check`);
  expect(baseline.body.message).toBe('Baseline saved.');
  return id;
}

/** Start a check and stop it inside fetch. Call `finish` to let it complete. */
async function startHeldCheck(id: number) {
  let release!: () => void;
  fetchControl.gate = new Promise<void>((resolve) => (release = resolve));
  const started = new Promise<void>((resolve) => (fetchControl.started = resolve));
  const response = request.post(`/api/monitors/${id}/check`).then((r) => r);
  await started;
  return {
    finish: () => {
      release();
      return response;
    }
  };
}

const row = (id: number) =>
  getDb().prepare('SELECT * FROM monitors WHERE id = ?').get(id) as {
    status: string;
    nextCheckAt: string | null;
    failureCount: number;
  };

const count = (table: 'snapshots' | 'changes' | 'notifications') =>
  (getDb().prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

describe('pause during a check', () => {
  const cases: Array<[string, () => void]> = [
    ['unchanged page', () => {}],
    ['changed page', () => (fetchControl.page = page('3.40'))],
    ['failed fetch', () => (fetchControl.status = 'http_error')],
    ['no readable sections', () => (fetchControl.page = '<html><body></body></html>')],
    [
      'unrecognised section',
      () => (fetchControl.page = '<html><body><h2>Cafeteria menu</h2><p>Soup and sandwiches are served on weekdays.</p></body></html>')
    ]
  ];

  it.each(cases)('stays paused: %s', async (_name, arrange) => {
    const id = await monitorWithBaseline();
    arrange();
    const check = await startHeldCheck(id);
    expect((await request.post(`/api/monitors/${id}/pause`)).status).toBe(200);
    expect((await check.finish()).status).toBe(200);
    expect(row(id)).toMatchObject({ status: 'paused', nextCheckAt: null });
  });

  it('stays paused when paused during the comparison step', async () => {
    const id = await monitorWithBaseline();
    fetchControl.page = page('3.40');
    const provider = getComparisonProvider();
    const compare = provider.compare.bind(provider);
    vi.spyOn(provider, 'compare').mockImplementation(async (input) => {
      await request.post(`/api/monitors/${id}/pause`);
      return compare(input);
    });
    await request.post(`/api/monitors/${id}/check`);
    expect(row(id)).toMatchObject({ status: 'paused', nextCheckAt: null });
  });

  it('stays paused: first check, before a baseline exists', async () => {
    const id = await monitorWithBaseline();
    getDb().prepare('DELETE FROM snapshots').run();
    const check = await startHeldCheck(id);
    await request.post(`/api/monitors/${id}/pause`);
    expect((await check.finish()).body.message).toBe('Baseline saved.');
    expect(row(id)).toMatchObject({ status: 'paused', nextCheckAt: null });
  });

  it('a paused monitor stays paused when its manual check crashes', async () => {
    const id = await monitorWithBaseline();
    await request.post(`/api/monitors/${id}/pause`);
    fetchControl.page = page('3.40');
    vi.spyOn(getComparisonProvider(), 'compare').mockRejectedValue(new Error('provider down'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await request.post(`/api/monitors/${id}/check`)).status).toBe(500);
    getDb().prepare("UPDATE monitors SET updatedAt = datetime('now', '-10 minutes')").run();
    recoverStuckCheckingMonitors();
    expect(row(id)).toMatchObject({ status: 'paused', nextCheckAt: null });
  });

  it('the scheduler skips a monitor paused earlier in the same tick', async () => {
    const first = await monitorWithBaseline();
    const second = await monitorWithBaseline();
    getDb().prepare("UPDATE monitors SET url = 'https://example.org/' WHERE id = ?").run(second);
    getDb().prepare("UPDATE monitors SET nextCheckAt = '2000-01-01T00:00:00.000Z' WHERE id = ?").run(first);
    getDb().prepare("UPDATE monitors SET nextCheckAt = '2000-01-02T00:00:00.000Z' WHERE id = ?").run(second);
    fetchControl.page = page('3.40');
    fetchControl.started = () => {
      getDb().prepare("UPDATE monitors SET status = 'paused', nextCheckAt = NULL WHERE id = ?").run(second);
    };
    await schedulerTick();
    const alerted = getDb().prepare('SELECT DISTINCT monitorId FROM notifications').all();
    expect(alerted).toEqual([{ monitorId: first }]);
  });

  it('a manual check of a paused monitor leaves it paused, even if the fetch fails', async () => {
    const id = await monitorWithBaseline();
    await request.post(`/api/monitors/${id}/pause`);
    fetchControl.status = 'http_error';
    await request.post(`/api/monitors/${id}/check`);
    expect(row(id)).toMatchObject({ status: 'paused', nextCheckAt: null });
  });

  it('resume during a check of a paused monitor wins', async () => {
    const id = await monitorWithBaseline();
    await request.post(`/api/monitors/${id}/pause`);
    const check = await startHeldCheck(id);
    await request.post(`/api/monitors/${id}/resume`);
    await check.finish();
    expect(row(id).status).toBe('healthy');
    expect(row(id).nextCheckAt).not.toBeNull();
  });
});

describe('delete during a check', () => {
  it.each([
    ['changed page', 'ok', '3.40'],
    ['failed fetch', 'http_error', '3.20']
  ] as const)('ends cleanly and writes nothing: %s', async (_name, status, gpa) => {
    const id = await monitorWithBaseline();
    fetchControl.status = status;
    fetchControl.page = page(gpa);
    const check = await startHeldCheck(id);
    expect((await request.delete(`/api/monitors/${id}`)).status).toBe(200);
    expect((await check.finish()).status).toBe(404);
    expect([count('snapshots'), count('changes'), count('notifications')]).toEqual([0, 0, 0]);
  });

  it('ends cleanly when deleted during the comparison step', async () => {
    const id = await monitorWithBaseline();
    fetchControl.page = page('3.40');
    const provider = getComparisonProvider();
    const compare = provider.compare.bind(provider);
    vi.spyOn(provider, 'compare').mockImplementation(async (input) => {
      await request.delete(`/api/monitors/${id}`);
      return compare(input);
    });
    expect((await request.post(`/api/monitors/${id}/check`)).status).toBe(404);
    expect([count('snapshots'), count('changes'), count('notifications')]).toEqual([0, 0, 0]);
  });
});

describe('guided demo and evaluation run with a deleted monitor', () => {
  /** Delete the monitor from inside its next check. */
  const deleteDuringNextFetch = () => {
    fetchControl.started = () => {
      fetchControl.started = null;
      getDb().prepare('DELETE FROM monitors').run();
    };
  };

  it('a demo step fails instead of saving progress for the deleted monitor', async () => {
    fetchControl.page = page('3.20');
    await request.post('/api/demo/start');
    deleteDuringNextFetch();
    expect((await request.post('/api/demo/continue')).status).toBe(409);
  });

  it('an evaluation scenario is graded as an error', async () => {
    const quiet = EVAL_SCENARIOS.find((s) => s.expected === 'no_alert')!;
    const provider = vi.spyOn(getComparisonProvider(), 'compare');
    let fetches = 0;
    fetchControl.started = () => {
      // The first fetch saves the baseline; the second is the graded check.
      if (++fetches === 2) getDb().prepare('DELETE FROM monitors').run();
    };
    const result = await runScenario(quiet, 'test');
    expect(result).toMatchObject({ actual: 'error', correct: false });
    provider.mockRestore();
  });
});

describe('edit during a check', () => {
  it('schedules the next check with the new frequency', async () => {
    const id = await monitorWithBaseline();
    const check = await startHeldCheck(id);
    await request.patch(`/api/monitors/${id}`).send({ checkFrequency: 'manual' });
    await check.finish();
    expect(row(id).nextCheckAt).toBeNull();
  });

  it('judges the change against the new instruction', async () => {
    const id = await monitorWithBaseline();
    fetchControl.page = page('3.40');
    const check = await startHeldCheck(id);
    await request.patch(`/api/monitors/${id}`).send({ userIntent: 'Alert me if the application deadline changes' });
    const res = await check.finish();
    expect(res.body.alertsCreated).toBe(0);
  });

  it('judges against an instruction edited during the comparison step', async () => {
    const id = await monitorWithBaseline();
    fetchControl.page = page('3.40');
    const provider = getComparisonProvider();
    const compare = provider.compare.bind(provider);
    vi.spyOn(provider, 'compare').mockImplementation(async (input) => {
      await request.patch(`/api/monitors/${id}`).send({ userIntent: 'Alert me if the application deadline changes' });
      return compare(input);
    });
    expect((await request.post(`/api/monitors/${id}/check`)).body.alertsCreated).toBe(0);
  });

  it('puts the new name on the alert', async () => {
    const id = await monitorWithBaseline();
    fetchControl.page = page('3.40');
    const check = await startHeldCheck(id);
    await request.patch(`/api/monitors/${id}`).send({ name: 'Renamed' });
    await check.finish();
    const titles = getDb().prepare('SELECT title FROM notifications').all() as Array<{ title: string }>;
    expect(titles.map((t) => t.title.split(':')[0])).toEqual(['Renamed']);
  });
});
