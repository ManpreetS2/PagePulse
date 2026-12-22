# Which item does a price belong to? (issue #35)

Status: design note. No code change. Two automatic approaches were built and rejected.

## The problem

- A price alone on its line never alerts.
- On `main`, `Price: $50` becoming `$10` alerts even when the product in that slot was swapped.
- The page cleaner drops names held in `div`, `span` and image alt text, so a swap and a real
  price drop can store exactly the same text.

## What was tried

| Approach | Real price drops reported | Swaps that wrongly alert |
| --- | --- | --- |
| `main` | 51 of 51, and 10 of 10 new pages | 3 of 3, and 11 of 11 new pages |
| Fingerprint all text above the price | 14 of 51 | not measured again |
| Fingerprint only the item's name area, ignoring known "notice" wording | 53 of 53, but 1 of 10 new pages | 0 of 3, but 11 of 11 new pages |

The test pages are made up, not real sites. The second approach's good score came from fitting
its rules to those pages.

Both fail for one reason: the HTML does not say which text is the item's name. Keeping less text
lets swaps through. Keeping more silences real drops on any stock count, date or sale label.

## Ways that could work

1. **The user says which item it is (recommended).** When creating a monitor they confirm the name
   and price elements. A check compares only those two, and if either cannot be found it raises no
   price alert and asks for review.
   - Saved data: two new nullable columns on the monitor, for where to find each element, plus the
     confirmed name.
   - Old monitors keep today's behaviour until the user confirms once. Saved snapshots are not
     changed.
2. **Use the page's own product data** (JSON-LD `Product` and `Offer` with a name or SKU) where it
   exists. Not measured: how many monitored pages have it.
3. **Judge any automatic rule against saved real pages** that the rule was not written from.

## Until then

Behaviour stays as on `main`.
