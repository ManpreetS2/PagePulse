/**
 * A database made by main (before confirmed items) opens with every row
 * unchanged. fixtures/main-database.sql was written by running main's own code.
 */
import { afterAll, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pagepulse-migrate-'));
const file = path.join(dir, 'main.db');
process.env.PAGEPULSE_DB = file;
process.env.NODE_ENV = 'test';

const { getDb, closeDb } = await import('../src/db.js');

afterAll(() => {
  closeDb();
  fs.rmSync(dir, { recursive: true, force: true });
});

const NEW_COLUMNS = ['itemName', 'itemNameLocator', 'itemPriceLocator', 'itemPrice', 'itemProblem'];

function everything(db: Database.Database) {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as Array<{ name: string }>;
  return Object.fromEntries(tables.map((t) => [t.name, db.prepare(`SELECT * FROM ${t.name} ORDER BY rowid`).all()]));
}

it('adds only nullable columns and leaves every row as it was', () => {
  const old = new Database(file);
  old.exec(fs.readFileSync(new URL('./fixtures/main-database.sql', import.meta.url), 'utf8'));
  const before = everything(old) as Record<string, Array<Record<string, unknown>>>;
  old.close();
  for (const table of ['monitors', 'snapshots', 'changes', 'notifications']) expect(before[table]!.length).toBeGreaterThan(0);

  const empty = Object.fromEntries(NEW_COLUMNS.map((c) => [c, null]));
  const expected = { ...before, monitors: before.monitors!.map((row) => ({ ...row, ...empty })) };
  expect(everything(getDb())).toEqual(expected);
  const columns = getDb().prepare('PRAGMA table_info(monitors)').all() as Array<{ name: string; notnull: number }>;
  expect(columns.filter((c) => NEW_COLUMNS.includes(c.name)).map((c) => c.notnull)).toEqual([0, 0, 0, 0, 0]);

  // Opening it again changes nothing.
  closeDb();
  expect(everything(getDb())).toEqual(expected);
});
