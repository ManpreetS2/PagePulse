/** Worker thread side of cleanRunner: clean one page per message. */
import { parentPort } from 'node:worker_threads';
import { cleanPage } from './cleaner.js';
import type { CleanReply } from './cleanRunner.js';

const port = parentPort!;

port.on('message', ({ html, finalUrl }: { html: string; finalUrl: string }) => {
  let reply: CleanReply;
  try {
    reply = { ok: true, page: cleanPage(html, finalUrl) };
  } catch (err) {
    const e = err as Error;
    reply = { ok: false, name: e.name, message: e.message };
  }
  port.postMessage(reply);
});
port.postMessage('ready');
