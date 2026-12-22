/**
 * The default database folder is the repo's `data/`, wherever the server starts from.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const startedIn = process.cwd();

afterEach(() => {
  process.chdir(startedIn);
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('default data directory', () => {
  it.each(['.', 'server'])('is the same when started from %s', async (dir) => {
    vi.stubEnv('DATA_DIR', undefined);
    process.chdir(path.join(repoRoot, dir));
    const { config } = await import('../src/config.js');
    expect(config.dataDir).toBe(path.join(repoRoot, 'data'));
  });
});
