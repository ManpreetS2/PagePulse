/**
 * The part of a check that compares the confirmed item: its name and price,
 * nothing else. Runs synchronously, after the check's last wait.
 */
import { getDb } from '../db.js';
import type { ChangeRow, DetectedChange, MonitorRow } from '../types.js';
import { checkItem, type ItemColumns, type PriceValue } from './item.js';
import { matchIntent, parseIntent } from './intent.js';
import { findPrices } from './priceText.js';
import { createNotification } from './notify.js';

export interface ItemCheck {
  changes: ChangeRow[];
  alertsCreated: number;
  problem: string | null;
}

/** Identifies the confirmation a check started with. */
export function itemKey(m: MonitorRow): string {
  return JSON.stringify([m.itemName, m.itemNameLocator, m.itemPriceLocator, m.itemPrice]);
}

/** Is this line-level page change about a price? Those are not alerted for a confirmed item. */
export function isPagePriceChange(change: DetectedChange): boolean {
  if (change.factType === 'price') return true;
  // Typed facts such as dates and stock states are reported as before.
  if (change.factType !== null && change.factType !== 'number') return false;
  const prices = (text: string) => findPrices(text).map((p) => `${p.currency}${p.amount}`).join('|');
  return prices(change.oldEvidence) !== prices(change.newEvidence);
}

export function checkConfirmedItem(
  monitor: MonitorRow,
  keyAtStart: string,
  html: string,
  oldSnapshotId: number,
  newSnapshotId: number
): ItemCheck {
  const nothing = { changes: [], alertsCreated: 0, problem: null };
  if (!monitor.itemName) return nothing;
  if (itemKey(monitor) !== keyAtStart) return { ...nothing, problem: monitor.itemProblem };

  const db = getDb();
  const reading = checkItem(html, monitor as MonitorRow & ItemColumns);
  if (!reading.ok) {
    db.prepare("UPDATE monitors SET itemProblem = ?, updatedAt = datetime('now') WHERE id = ?").run(reading.problem, monitor.id);
    // Tell the user once, not on every check while it stays that way, but again
    // when the held-back number (part of the text) moves: it may be a real drop.
    const newNumber = reading.problem !== monitor.itemProblem && findPrices(reading.problem.replace(monitor.itemName, '')).length > 0;
    if (!monitor.itemProblem || newNumber) {
      createNotification(monitor.id, null, `Needs a look: ${monitor.name}`, `${reading.problem} No price alert was sent. Confirm the item and price again.`);
    }
    return { ...nothing, problem: reading.problem };
  }

  const before = JSON.parse(monitor.itemPrice!) as PriceValue;
  const now = reading.price;
  db.prepare("UPDATE monitors SET itemProblem = NULL, itemPrice = ?, itemPriceLocator = ?, updatedAt = datetime('now') WHERE id = ?").run(
    JSON.stringify(now),
    reading.locator,
    monitor.id
  );
  if (now.amount === before.amount) return nothing;

  const change: DetectedChange = {
    category: now.amount < before.amount ? 'value_decrease' : 'value_increase',
    oldValue: before.text,
    newValue: now.text,
    oldEvidence: `${monitor.itemName} — price ${before.text}`,
    newEvidence: `${monitor.itemName} — price ${now.text}`,
    factType: 'price',
    context: null
  };
  let intent = parseIntent(monitor.userIntent);
  try {
    intent = { ...intent, ...(JSON.parse(monitor.intentJson) as object) };
  } catch {
    /* keep the parsed instruction */
  }
  // A size named in the instruction does not apply: the user picked this exact price.
  const match = matchIntent(change, { ...intent, variant: null }, 'Price');
  // Someone watching prices, or everything, hears about any move in the direction they asked for.
  const wrongWay =
    (intent.trigger === 'decrease' && change.category === 'value_increase') ||
    (intent.trigger === 'increase' && change.category === 'value_decrease');
  const alerts = !wrongWay && (intent.field === 'price' || intent.field === 'general' || match.matched);
  const explanation = `The price of “${monitor.itemName}” changed from ${before.text} to ${now.text}.`;

  const result = db
    .prepare(
      `INSERT INTO changes (monitorId, oldSnapshotId, newSnapshotId, category, oldValue, newValue, oldEvidence,
        newEvidence, sectionHeading, meaningful, intentMatched, sectionConfidence, meaningConfidence, intentConfidence, explanation, detectedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 1, 1, ?, ?, ?)`
    )
    .run(
      monitor.id, oldSnapshotId, newSnapshotId, change.category, change.oldValue, change.newValue, change.oldEvidence,
      change.newEvidence, 'Confirmed item', alerts ? 1 : 0, match.confidence,
      alerts ? explanation : `${explanation} ${match.reason}`, new Date().toISOString()
    );
  const changeId = Number(result.lastInsertRowid);
  if (alerts) {
    const verb = change.category === 'value_decrease' ? 'decreased' : 'increased';
    createNotification(monitor.id, changeId, `${monitor.name}: ${verb} (${before.text} → ${now.text})`, explanation);
  }
  return {
    changes: [db.prepare('SELECT * FROM changes WHERE id = ?').get(changeId) as ChangeRow],
    alertsCreated: alerts ? 1 : 0,
    problem: null
  };
}
