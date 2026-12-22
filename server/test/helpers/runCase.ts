/** Confirm on `before`, check `after`, and say what the user would get. */
import type supertest from 'supertest';

export type Result = 'alert' | 'look' | 'quiet' | 'refused';

export async function runCase(
  request: ReturnType<typeof supertest>,
  web: { html: string },
  o: { before: string; after: string; name: string; price: string }
): Promise<Result> {
  const url = 'https://example.com/p';
  const userIntent = 'Alert me if the price changes';
  web.html = o.before;
  const preview = (await request.post('/api/preview').send({ url, userIntent })).body;
  const name = preview.items.names.find((c: { text: string }) => c.text === o.name);
  const price = preview.items.prices.find((c: { text: string }) => c.text.replace(/\u00a0/g, ' ') === o.price);
  if (!name || !price) return 'refused';
  const made = await request
    .post('/api/monitors')
    .send({ name: 'Item', url, userIntent, checkFrequency: 'manual', item: { nameId: name.id, priceId: price.id } });
  if (made.status === 422) return 'refused';
  web.html = o.after;
  const out = (await request.post(`/api/monitors/${made.body.id}/check`)).body;
  const notes: Array<{ title: string }> = (await request.get('/api/notifications')).body;
  // Only an alert about the item's price counts; section notices are the monitor's ordinary behaviour.
  if (notes.some((n) => n.title.startsWith('Item: decreased') || n.title.startsWith('Item: increased'))) return 'alert';
  return out.monitor.item.problem ? 'look' : 'quiet';
}
