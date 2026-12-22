/**
 * Run the cleaner in a worker thread with a time and memory limit.
 *
 * Cleaning is synchronous and some pages make it run for minutes or use all
 * the memory, in ways that cannot be predicted from the HTML. So the limit is
 * on the work itself: a worker that passes it is stopped and replaced, while
 * the server keeps answering. One warm worker takes pages one at a time.
 *
 * The memory limit is watched from here. A worker's resourceLimits are ignored
 * when Node runs with --max-old-space-size (often set through NODE_OPTIONS).
 */
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { config } from '../config.js';
import type { CleanedPage } from '../types.js';

const PROBLEMS = {
  time: 'reading it took too long',
  memory: 'reading it needed too much memory',
  depth: 'it is nested too deeply to read'
};

export class PageTooComplexToReadError extends Error {
  constructor(problem: keyof typeof PROBLEMS) {
    super(`This page cannot be monitored: ${PROBLEMS[problem]}.`);
    this.name = 'PageTooComplexToReadError';
  }
}

export type CleanReply = { ok: true; page: CleanedPage } | { ok: false; name: string; message: string };

// Plain JavaScript, so it starts the same way from source and from the build.
// From source (dev, tests) the worker needs tsx to load TypeScript.
const BOOT = `
const { workerData } = require('node:worker_threads');
(async () => {
  if (workerData.tsx) (await import(workerData.tsx)).register();
  await import(workerData.entry);
})();`;

interface Reader {
  worker: Worker;
  ready: Promise<void>;
}

let warm: Reader | null = null;

/** How often the worker's memory use is looked at. */
const WATCH_MS = 100;

async function heapMb(worker: Worker): Promise<number> {
  try {
    const stats = await worker.getHeapStatistics();
    return (stats.used_heap_size + stats.external_memory) / 1024 / 1024;
  } catch {
    return 0; // The worker is gone; its exit is handled elsewhere.
  }
}

function discard(reader: Reader): void {
  if (warm === reader) warm = null;
  void reader.worker.terminate();
  warmCleaner();
}

function start(): Reader {
  const fromSource = import.meta.url.endsWith('.ts');
  const worker = new Worker(BOOT, {
    eval: true,
    workerData: {
      entry: new URL(fromSource ? './cleanWorker.ts' : './cleanWorker.js', import.meta.url).href,
      tsx: fromSource ? pathToFileURL(createRequire(import.meta.url).resolve('tsx/esm/api')).href : null
    },
    // The stack matches the main thread's, so deep pages clean the same as they did there.
    resourceLimits: { maxOldGenerationSizeMb: config.clean.maxMemoryMb, stackSizeMb: 1 }
  });
  const ready = new Promise<void>((resolve, reject) => {
    worker.once('message', () => resolve());
    worker.once('error', reject);
    worker.once('exit', () => reject(new Error('The page reader did not start.')));
  });
  ready.catch(() => {}); // Reported to whoever is waiting for this worker.
  const reader = { worker, ready };
  // Without a listener, an error in an idle worker would end the server.
  worker.on('error', () => {});
  worker.on('exit', () => {
    if (warm === reader) warm = null;
  });
  worker.unref(); // An idle worker must not keep the process alive.
  return reader;
}

/** Start the worker ahead of the first page. */
export function warmCleaner(): void {
  warm ??= start();
}

/** Stop the worker; the next page starts one with the current limits. */
export async function restartCleaner(): Promise<void> {
  const old = warm;
  warm = null;
  await old?.worker.terminate();
}

async function run(html: string, finalUrl: string): Promise<CleanedPage> {
  const reader = (warm ??= start());
  const { worker } = reader;
  worker.ref();
  try {
    await reader.ready;
  } catch (err) {
    if (warm === reader) warm = null;
    throw err;
  }
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (broken: boolean, settle: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearInterval(watch);
      worker.off('message', onMessage).off('error', onError).off('exit', onExit);
      if (broken) {
        discard(reader);
        settle();
      } else {
        // A worker left holding a lot of memory would count it against the next page.
        void heapMb(worker).then((used) => {
          if (used > config.clean.maxMemoryMb / 2) discard(reader);
          else worker.unref();
          settle();
        });
      }
    };
    const onMessage = (reply: CleanReply) =>
      finish(false, () => {
        if (reply.ok) resolve(reply.page);
        // A stack overflow from very deep nesting.
        else if (reply.name === 'RangeError') reject(new PageTooComplexToReadError('depth'));
        else reject(new Error(reply.message));
      });
    const onError = (err: Error & { code?: string }) =>
      finish(true, () => reject(err.code === 'ERR_WORKER_OUT_OF_MEMORY' ? new PageTooComplexToReadError('memory') : err));
    const onExit = () => finish(true, () => reject(new Error('The page reader stopped unexpectedly.')));
    const timer = setTimeout(() => finish(true, () => reject(new PageTooComplexToReadError('time'))), config.clean.timeoutMs);
    const watch = setInterval(() => {
      void heapMb(worker).then((used) => {
        if (used > config.clean.maxMemoryMb) finish(true, () => reject(new PageTooComplexToReadError('memory')));
      });
    }, WATCH_MS);
    worker.on('message', onMessage).on('error', onError).on('exit', onExit);
    worker.postMessage({ html, finalUrl });
  });
}

let queue: Promise<unknown> = Promise.resolve();

/** cleanPage, off the main thread and within the limits. */
export function cleanPageSafely(html: string, finalUrl: string): Promise<CleanedPage> {
  const result = queue.then(() => run(html, finalUrl));
  queue = result.catch(() => {});
  return result;
}
