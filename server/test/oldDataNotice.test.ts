/**
 * Upgrading must not look like data loss: point at a database left in the old default folder.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { oldDataNotice } from '../src/lib/oldDataNotice.js';

let root: string;
let repo: string;
let newDir: string;
let oldDir: string;

const putDatabase = (dir: string, content = 'db') => {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'pagepulse.db'), content);
};
const notice = (env: Record<string, string | undefined> = {}, cwd = repo, monitorCount = 0) =>
  oldDataNotice({ env, cwd, dataDir: newDir, monitorCount });

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'pagepulse-notice-'));
  repo = path.join(root, 'repo');
  newDir = path.join(repo, 'data');
  oldDir = path.join(root, 'data');
  fs.mkdirSync(path.join(repo, 'server'), { recursive: true });
});

afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('old data folder notice', () => {
  it('names both folders and how to keep the old data', () => {
    putDatabase(oldDir);
    const text = notice();
    expect(text).toContain(oldDir);
    expect(text).toContain(newDir);
    expect(text).toContain(`DATA_DIR="${oldDir}"`);
    expect(text).toContain('-wal');
  });

  it('still warns when db:init already made an empty database in the new folder', () => {
    putDatabase(oldDir);
    putDatabase(newDir);
    expect(notice()).toContain(oldDir);
  });

  it('says nothing once the new database has monitors', () => {
    putDatabase(oldDir);
    putDatabase(newDir);
    expect(notice({}, repo, 3)).toBeNull();
  });

  it('says nothing when there is no old database', () => {
    expect(notice()).toBeNull();
  });

  it('says nothing when the data folder was chosen explicitly', () => {
    putDatabase(oldDir);
    expect(notice({ DATA_DIR: newDir })).toBeNull();
    expect(notice({ PAGEPULSE_DB: ':memory:' })).toBeNull();
  });

  it('says nothing when the only database is the one in use', () => {
    putDatabase(newDir);
    expect(notice({}, path.join(repo, 'server'))).toBeNull();
  });

  it('still finds the repo-root data after switching to a start from server/', () => {
    putDatabase(oldDir);
    expect(notice({}, path.join(repo, 'server'))).toContain(oldDir);
  });

  it('does not move, change or create anything', () => {
    putDatabase(oldDir, 'precious');
    notice();
    expect(fs.readFileSync(path.join(oldDir, 'pagepulse.db'), 'utf8')).toBe('precious');
    expect(fs.existsSync(newDir)).toBe(false);
  });
});
