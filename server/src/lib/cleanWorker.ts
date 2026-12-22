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
    // Sent ahead of the comparison, so it is at hand if that passes a limit.
    if (job.kind === 'compare') port.postMessage({ lineSummary: summarizeLineChanges(job.oldText, job.newText) });
    const value = job.kind === 'clean' ? packPage(cleanPage(job.html, job.finalUrl)) : diffSectionText(job.oldText, job.newText);
    reply = { ok: true, value };
  } catch (err) {
    const e = err as Error;
    reply = { ok: false, name: e.name, message: e.message };
  }
  port.postMessage(reply);
});
port.postMessage('ready');
