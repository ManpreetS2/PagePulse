/**
 * Prices of 1000 or more written without a thousands separator.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import supertest from 'supertest';

process.env.PAGEPULSE_DB = ':memory:';
process.env.NODE_ENV = 'test';

const pageControl = vi.hoisted(() => ({ page: '' }));

vi.mock('../src/lib/fetcher.js', () => ({
  fetchPage: async (url: string) => ({ status: 'ok', html: pageControl.page, finalUrl: url, details: 'Fetched.' })
}));

const { createApp } = await import('../src/app.js');
const { getDb, closeDb } = await import('../src/db.js');
const { diffSectionText } = await import('../src/lib/diffEngine.js');

const page = (price: string) =>
  `<html><body><main><h2>Laptop price</h2><p>The laptop price is ${price} including free shipping to all addresses.</p></main></body></html>`;

let request: ReturnType<typeof supertest>;

beforeEach(() => {
  closeDb();
  request = supertest(createApp());
});

afterEach(() => closeDb());

async function checkPriceChange(intent: string, before: string, after: string) {
  const id = Number(
    getDb()
      .prepare(
        `INSERT INTO monitors (name, url, userIntent, selectedSectionHeading, checkFrequency)
         VALUES ('Laptop', 'https://example.com/', ?, 'Laptop price', 'manual')`
      )
      .run(intent).lastInsertRowid
  );
  pageControl.page = page(before);
  await request.post(`/api/monitors/${id}/check`);
  pageControl.page = page(after);
  return (await request.post(`/api/monitors/${id}/check`)).body;
}

const summary = (changes: Array<{ category: string; oldValue: string; newValue: string }>) =>
  changes.map((c) => [c.category, c.oldValue, c.newValue]);

describe('prices of 1000 or more without a thousands separator', () => {
  it('alerts on a drop from $1099 to $999', async () => {
    const outcome = await checkPriceChange('Alert me if the price drops', '$1099', '$999');
    expect(summary(outcome.changes)).toEqual([['value_decrease', '$1099', '$999']]);
    expect(outcome.alertsCreated).toBe(1);
  });

  it('does not report a rise from $999 to $1000 as a drop', async () => {
    const outcome = await checkPriceChange('Alert me if the price drops', '$999', '$1000');
    expect(summary(outcome.changes)).toEqual([['value_increase', '$999', '$1000']]);
    expect(outcome.alertsCreated).toBe(0);
  });

  it('reads the whole number when there is no currency symbol', () => {
    expect(summary(diffSectionText('Total: 999', 'Total: 1000'))).toEqual([['value_increase', '999', '1000']]);
  });

  it('does not report a change in value when only the separator goes away', () => {
    for (const [before, after] of [['Price: $1,000', 'Price: $1000'], ['Total: 1,000', 'Total: 1000']]) {
      expect(diffSectionText(before!, after!).map((c) => c.category)).toEqual(['text_change']);
    }
  });
});
