/** Worker thread side of cleanRunner: one job per message. */
import { parentPort } from 'node:worker_threads';
import { cleanPage } from './cleaner.js';
import { diffSectionText } from './diffEngine.js';
import { summarizeLineChanges } from './lineSummary.js';
import { packPage } from './pageTransfer.js';
import type { Job, Reply } from './cleanRunner.js';

const port = parentPort!;

port.on('message', (job: Job) => {
  let reply: Reply;
  try {
    const value =
      job.kind === 'clean'
        ? packPage(cleanPage(job.html, job.finalUrl))
        : job.kind === 'compare'
          ? diffSectionText(job.oldText, job.newText)
          : summarizeLineChanges(job.oldText, job.newText);
    reply = { ok: true, value };
  } catch (err) {
    const e = err as Error;
    reply = { ok: false, name: e.name, message: e.message };
  }
  port.postMessage(reply);
});
port.postMessage('ready');
