/** A monitor's confirmed item: confirm, confirm again, or stop tracking it. */
import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { del, formatApiError, post } from '../lib/api';
import type { ItemCandidates, ItemChoice, Monitor } from '../lib/types';
import { Button, Card, ErrorBanner } from './ui';
import { ItemPicker } from './ItemPicker';

const NONE: ItemChoice = { nameId: '', priceId: '' };

export function ItemPanel({ monitor, onSaved }: { monitor: Monitor; onSaved: (message: string) => Promise<void> }) {
  const [items, setItems] = useState<ItemCandidates | null>(null);
  const [choice, setChoice] = useState<ItemChoice>(NONE);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const item = monitor.item;

  const run = async (action: string, work: () => Promise<void>) => {
    setBusy(action);
    setError('');
    try {
      await work();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusy('');
    }
  };

  const find = () =>
    run('find', async () => {
      setChoice(NONE);
      setItems(await post<ItemCandidates>(`/api/monitors/${monitor.id}/item/candidates`));
    });

  const save = () =>
    run('save', async () => {
      await post(`/api/monitors/${monitor.id}/item`, choice);
      setItems(null);
      await onSaved('Item and price confirmed.');
    });

  const forget = () =>
    run('forget', async () => {
      await del(`/api/monitors/${monitor.id}/item`);
      await onSaved('Item no longer tracked.');
    });

  return (
    <Card className={`space-y-3 p-4 ${item?.problem ? 'border-amber-400 dark:border-amber-700' : ''}`}>
      <h2 className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Item and price</h2>
      {item ? (
        <>
          {item.problem && (
            <div className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <p className="min-w-0 break-words">
                <strong>Needs a look.</strong> {item.problem} No price alert was sent. Confirm the item and price again.
              </p>
            </div>
          )}
          <p className="break-words text-sm">
            <span className="font-medium">{item.name}</span> — {item.problem ? 'last confirmed price ' : ''}
            <span className="font-medium">{item.price}</span>
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">Price alerts compare only this item. Other page changes are reported as usual.</p>
        </>
      ) : (
        <p className="text-sm text-zinc-600 dark:text-zinc-300">
          Watching a price? Confirm which item and price you mean, so price alerts compare only those.
        </p>
      )}

      {error && <ErrorBanner message={error} onDismiss={() => setError('')} />}

      {items === null ? (
        <div className="flex flex-wrap gap-2">
          <Button onClick={find} busy={busy === 'find'}>
            {item ? 'Confirm again' : 'Confirm item and price'}
          </Button>
          {item && (
            <Button variant="ghost" onClick={forget} busy={busy === 'forget'}>
              Stop tracking this item
            </Button>
          )}
        </div>
      ) : (
        <>
          {items.prices.length > 0 ? (
            <ItemPicker items={items} value={choice} onChange={setChoice} />
          ) : (
            <p className="text-sm text-zinc-600 dark:text-zinc-300">No prices were found on the page right now.</p>
          )}
          <div className="flex flex-wrap gap-2">
            {items.prices.length > 0 && (
              <Button variant="primary" onClick={save} busy={busy === 'save'} disabled={!choice.nameId || !choice.priceId}>
                Save item and price
              </Button>
            )}
            <Button onClick={() => setItems(null)}>Cancel</Button>
          </div>
        </>
      )}
    </Card>
  );
}
