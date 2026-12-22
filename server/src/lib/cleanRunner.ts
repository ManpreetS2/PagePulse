/**
 * Run the cleaner and the diff in a worker thread with a time and memory limit.
 *
 * Both are synchronous and some pages make them run for minutes or use all the
 * memory, in ways that cannot be predicted beforehand. So the limit is on the
 * work itself: a worker that passes it is stopped and replaced, while the
 * server keeps answering. One warm worker takes jobs one at a time.
 *
 * The memory limit is watched from here. A worker's resourceLimits are ignored
 * when Node runs with --max-old-space-size (often set through NODE_OPTIONS).
 */
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { config } from '../config.js';
import { unpackPage, type PackedPage } from './pageTransfer.js';
import type { CleanedPage, DetectedChange } from '../types.js';

type Problem = 'time' | 'memory' | 'depth';

const READING: Record<Problem, string> = {
  time: 'reading it took too long',
  memory: 'reading it needed too much memory',
  depth: 'it is nested too deeply to read'
};

export class PageTooComplexToReadError extends Error {
  constructor(problem: Problem) {
    super(`This page cannot be monitored: ${READING[problem]}.`);
    this.name = 'PageTooComplexToReadError';
  }
}

export class VersionsTooBigToCompareError extends Error {
  constructor(problem: Problem) {
    const why = problem === 'time' ? 'took too long' : 'needed too much memory';
    super(`PagePulse could not compare this page with the last version: comparing it ${why}. Changes may have been missed, so check the page yourself.`);
    this.name = 'VersionsTooBigToCompareError';
  }
}

class LimitPassed extends Error {
  constructor(readonly problem: Problem) {
    super(problem);
  }
}

export type Job = { kind: 'clean'; html: string; finalUrl: string } | { kind: 'compare' | 'summarize'; oldText: string; newText: string };

export type Reply = { ok: true; value: unknown } | { ok: false; name: string; message: string };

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
  /** Jobs this worker has been given. */
  jobs: number;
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
  const reader = { worker, ready, jobs: 0 };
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

async function attempt(reader: Reader, job: Job): Promise<unknown> {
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
        // Do not keep a worker that is left holding a lot of memory.
        void heapMb(worker).then((used) => {
          if (used > config.clean.maxMemoryMb / 2) discard(reader);
          else worker.unref();
          settle();
        });
      }
    };
    const breach = (problem: Problem) => finish(true, () => reject(new LimitPassed(problem)));
    const onMessage = (reply: Reply) =>
      finish(false, () => {
        if (reply.ok) resolve(reply.value);
        // A stack overflow from very deep nesting, or a list past what can be held.
        else if (reply.name === 'RangeError') reject(new LimitPassed('depth'));
        else reject(new Error(reply.message));
      });
    const onError = (err: Error & { code?: string }) => {
      if (err.code === 'ERR_WORKER_OUT_OF_MEMORY') breach('memory');
      else finish(true, () => reject(err));
    };
    const onExit = () => finish(true, () => reject(new Error('The page reader stopped unexpectedly.')));
    const timer = setTimeout(() => breach('time'), config.clean.timeoutMs);
    const watch = setInterval(() => {
      void heapMb(worker).then((used) => {
        if (used > config.clean.maxMemoryMb) breach('memory');
      });
    }, WATCH_MS);
    worker.on('message', onMessage).on('error', onError).on('exit', onExit);
    worker.postMessage(job);
  });
}

async function run(job: Job): Promise<unknown> {
  const reader = (warm ??= start());
  const used = reader.jobs++ > 0;
  try {
    return await attempt(reader, job);
  } catch (err) {
    // Garbage from earlier jobs counts towards the limit, so ask a fresh worker once.
    if (!(used && err instanceof LimitPassed && err.problem === 'memory')) throw err;
    const fresh = (warm ??= start());
    fresh.jobs++;
    return attempt(fresh, job);
  }
}

let queue: Promise<unknown> = Promise.resolve();

function enqueue(job: Job): Promise<unknown> {
  const result = queue.then(() => run(job));
  queue = result.catch(() => {});
  return result;
}

/** cleanPage, off the main thread and within the limits. */
export async function cleanPageSafely(html: string, finalUrl: string): Promise<CleanedPage> {
  try {
    return unpackPage((await enqueue({ kind: 'clean', html, finalUrl })) as PackedPage);
  } catch (err) {
    throw err instanceof LimitPassed ? new PageTooComplexToReadError(err.problem) : err;
  }
}

/** diffSectionText, off the main thread and within the same limits. */
export async function diffSectionTextSafely(oldText: string, newText: string): Promise<DetectedChange[]> {
  try {
    return (await enqueue({ kind: 'compare', oldText, newText })) as DetectedChange[];
  } catch (err) {
    throw err instanceof LimitPassed ? new VersionsTooBigToCompareError(err.problem) : err;
  }
}

/** summarizeLineChanges, likewise. Null if it could not be done: it is only an addition to a notice. */
export async function summarizeLineChangesSafely(oldText: string, newText: string): Promise<string | null> {
  try {
    return (await enqueue({ kind: 'summarize', oldText, newText })) as string;
  } catch (err) {
    console.error('[compare] line count failed:', err instanceof Error ? err.message : err);
    return null;
  }
}
