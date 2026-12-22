/**
 * With DATA_DIR unset, the database folder used to be `<start folder>/../data`.
 * It is now `<repo>/data`. Someone who started the server from the repo root has
 * their monitors in the old place, so say where they are instead of looking empty.
 * The new folder may already hold an empty database (`npm run db:init` made one),
 * so the test is "no monitors yet", not "no file".
 * This only reads; it never moves or deletes anything.
 */
import fs from 'node:fs';
import path from 'node:path';

export function oldDataNotice(options: {
  env: Record<string, string | undefined>;
  cwd: string;
  dataDir: string;
  monitorCount: number;
}): string | null {
  const { env, cwd, dataDir, monitorCount } = options;
  if (env.DATA_DIR !== undefined || env.PAGEPULSE_DB) return null;

  if (monitorCount > 0) return null;
  // Where this start would have looked before, and where `npm start` from the repo
  // root looked, so switching to `npm run dev` after upgrading still finds it.
  const oldDir = [path.resolve(cwd, '..', 'data'), path.resolve(dataDir, '..', '..', 'data')].find(
    (dir) => dir !== dataDir && fs.existsSync(path.join(dir, 'pagepulse.db'))
  );
  if (!oldDir) return null;

  return [
    'WARNING: this database has no monitors, but an older database exists.',
    `  Old folder: ${oldDir}`,
    `  New folder: ${dataDir}`,
    'To keep your monitors, stop the server, then either:',
    `  - set DATA_DIR="${oldDir}" every time you start it, or`,
    '  - set aside the pagepulse.db* files in the new folder, then copy every pagepulse.db* file',
    '    (the database and any -wal and -shm files) from the old folder into it.',
    'Nothing has been moved or deleted.'
  ].join('\n');
}
