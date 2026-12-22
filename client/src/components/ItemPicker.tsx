/** Pick the name and price of the item a monitor is about. */
import { useState } from 'react';
import type { ItemCandidate, ItemCandidates, ItemChoice } from '../lib/types';

const SHOWN = 6;

function Choices({
  legend,
  group,
  options,
  selected,
  onSelect
}: {
  legend: string;
  group: string;
  options: ItemCandidate[];
  selected: string;
  onSelect: (id: string) => void;
}) {
  const [all, setAll] = useState(false);
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1 text-sm font-medium">{legend}</legend>
      <div className="max-h-72 space-y-1.5 overflow-y-auto">
        {(all ? options : options.slice(0, SHOWN)).map((o) => (
          <label
            key={o.id}
            className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2 text-sm ${
              selected === o.id
                ? 'border-sky-500 bg-sky-50/60 dark:border-sky-500 dark:bg-sky-950/40'
                : 'border-zinc-200 hover:border-zinc-300 dark:border-zinc-700 dark:hover:border-zinc-600'
            }`}
          >
            <input type="radio" name={group} checked={selected === o.id} onChange={() => onSelect(o.id)} className="mt-1 accent-sky-600" />
            <span className="min-w-0 break-words">
              <span className="block font-medium">{o.text}</span>
              {o.context && o.context !== o.text && <span className="block text-xs text-zinc-500 dark:text-zinc-400">{o.context}</span>}
            </span>
          </label>
        ))}
      </div>
      {options.length > SHOWN && (
        <button type="button" onClick={() => setAll((v) => !v)} className="mt-1 text-sm font-medium text-sky-700 hover:underline dark:text-sky-400">
          {all ? 'Show fewer' : `Show all ${options.length}`}
        </button>
      )}
    </fieldset>
  );
}

export function ItemPicker({
  items,
  value,
  onChange
}: {
  items: ItemCandidates;
  value: ItemChoice;
  onChange: (value: ItemChoice) => void;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {items.cut && (
        <p className="text-sm text-amber-700 dark:text-amber-400 sm:col-span-2" role="status">
          This page has more names or prices than are listed here ({items.prices.length} prices, {items.names.length} names). If yours is missing, skip, or
          monitor the item's own page.
        </p>
      )}
      <Choices legend="Item name" group="itemName" options={items.names} selected={value.nameId} onSelect={(nameId) => onChange({ ...value, nameId })} />
      <Choices legend="Its price" group="itemPrice" options={items.prices} selected={value.priceId} onSelect={(priceId) => onChange({ ...value, priceId })} />
    </div>
  );
}
