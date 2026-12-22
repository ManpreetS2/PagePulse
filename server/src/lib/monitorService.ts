/**
 * Monitor creation and preview logic shared by the HTTP API and the
 * Evaluation Lab runner.
 */
import { getDb } from '../db.js';
import type { CheckFrequency, CleanedPage, MonitorRow, ParsedIntent, TargetType } from '../types.js';
import { fetchPage, type FetchResult } from './fetcher.js';
import { cleanPageSafely, PageTooComplexToReadError } from './cleanRunner.js';
import { parseIntent } from './intent.js';
import { rankSectionsForIntent, type RankedSection } from './sectionMatch.js';
import { extractFacts, summarizeFacts } from './extract.js';
import { computeNextCheck } from './checkRunner.js';
import { sha256 } from './textUtils.js';
import { confirmItem, findItemCandidates, ItemSelectionError, type ItemCandidates, type ItemColumns } from './item.js';

export class MonitorCreationError extends Error {
  constructor(message: string, public readonly fetchStatus: string) {
    super(message);
    this.name = 'MonitorCreationError';
  }
}

export interface PreviewResult {
  fetch: Pick<FetchResult, 'status' | 'httpStatus' | 'finalUrl' | 'details'> & {
    /** Fetched, but refused because reading it passed a limit. */
    tooComplex?: boolean;
  };
  retrievalTime: string;
  page: CleanedPage;
  intent: ParsedIntent;
  ranked: Array<Pick<RankedSection, 'index' | 'confidence' | 'reason'>>;
  /** Names and prices the user can confirm; empty when the page shows no price. */
  items: ItemCandidates;
}

const NO_ITEMS: ItemCandidates = { names: [], prices: [], cut: false };

/** Item detection is optional: a page it cannot read can still be monitored. */
export function itemCandidates(html: string): ItemCandidates {
  try {
    return findItemCandidates(html);
  } catch (err) {
    console.error('[item] could not list candidates:', err);
    return NO_ITEMS;
  }
}

/** Step 2 + 3 of the wizard: fetch, clean, and rank sections for the intent. */
export async function previewUrl(url: string, userIntent: string): Promise<PreviewResult> {
  const fetchResult = await fetchPage(url);
  const retrievalTime = new Date().toISOString();
  if (fetchResult.status !== 'ok') {
    return {
      fetch: fetchResult,
      retrievalTime,
      page: { title: '', finalUrl: fetchResult.finalUrl, sections: [], fullText: '' },
      intent: parseIntent(userIntent),
      ranked: [],
      items: NO_ITEMS
    };
  }
  let page: CleanedPage;
  try {
    page = await cleanPageSafely(fetchResult.html, fetchResult.finalUrl);
  } catch (err) {
    if (!(err instanceof PageTooComplexToReadError)) throw err;
    return {
      fetch: { status: 'unsupported', httpStatus: fetchResult.httpStatus, finalUrl: fetchResult.finalUrl, details: err.message, tooComplex: true },
      retrievalTime,
      page: { title: '', finalUrl: fetchResult.finalUrl, sections: [], fullText: '' },
      intent: parseIntent(userIntent),
      ranked: [],
      items: NO_ITEMS
    };
  }
  const intent = parseIntent(userIntent);
  const ranked = rankSectionsForIntent(page.sections, intent);
  return {
    fetch: { status: fetchResult.status, httpStatus: fetchResult.httpStatus, finalUrl: fetchResult.finalUrl, details: fetchResult.details },
    retrievalTime,
    page,
    intent,
    ranked: ranked.map(({ index, confidence, reason }) => ({ index, confidence, reason })),
    items: itemCandidates(fetchResult.html)
  };
}

export interface CreateMonitorInput {
  name: string;
  url: string;
  userIntent: string;
  checkFrequency: CheckFrequency;
  /** Preferred section heading (from the preview step). */
  sectionHeading?: string;
  /** Fallback section index when headings are ambiguous. */
  sectionIndex?: number;
  relevanceThreshold?: number;
  /** The confirmed name and price, by candidate id. Omitted when skipped. */
  item?: { nameId: string; priceId: string };
  /** User-reviewed structured interpretation overrides. */
  intentOverrides?: Partial<Pick<ParsedIntent, 'field' | 'variant' | 'trigger' | 'subject' | 'keywords'>>;
}

/**
 * Create a monitor: fetch the page fresh, select the section, save the
 * monitor plus its baseline snapshot. Throws MonitorCreationError when the
 * page cannot be monitored (with an honest reason).
 */
export async function createMonitor(input: CreateMonitorInput): Promise<MonitorRow> {
  const fetchResult = await fetchPage(input.url);
  if (fetchResult.status !== 'ok') {
    throw new MonitorCreationError(
      `This page cannot be monitored: ${fetchResult.details}`,
      fetchResult.status
    );
  }
  let item: ItemColumns | null = null;
  if (input.item) {
    try {
      item = confirmItem(fetchResult.html, input.item);
    } catch (err) {
      if (err instanceof ItemSelectionError) throw new MonitorCreationError(err.message, 'item');
      throw err;
    }
  }

  let page: CleanedPage;
  try {
    page = await cleanPageSafely(fetchResult.html, fetchResult.finalUrl);
  } catch (err) {
    if (err instanceof PageTooComplexToReadError) throw new MonitorCreationError(err.message, 'unsupported');
    throw err;
  }
  if (page.sections.length === 0) {
    throw new MonitorCreationError(
      'This page cannot be monitored: no readable text sections were found. PagePulse supports server-rendered pages with readable text (not script-only apps or file downloads).',
      'unsupported'
    );
  }

  const intent = applyOverrides(parseIntent(input.userIntent), input.intentOverrides);

  // Section selection: explicit heading → explicit index → best-ranked.
  let sectionIdx = -1;
  if (input.sectionHeading) {
    sectionIdx = page.sections.findIndex((s) => s.heading === input.sectionHeading);
  }
  if (sectionIdx === -1 && typeof input.sectionIndex === 'number' && page.sections[input.sectionIndex]) {
    sectionIdx = input.sectionIndex;
  }
  if (sectionIdx === -1) {
    const ranked = rankSectionsForIntent(page.sections, intent);
    sectionIdx = ranked[0]?.index ?? 0;
  }
  const section = page.sections[sectionIdx]!;
  const facts = extractFacts(section.text);
  const targetType: TargetType = intent.field;

  const db = getDb();
  const nowIso = new Date().toISOString();
  const result = db
    .prepare(
      `INSERT INTO monitors (name, url, userIntent, intentJson, selectedSectionHeading, selectedSectionText,
        extractedTargetType, extractedTargetDescription, checkFrequency, relevanceThreshold, status, lastCheckedAt, nextCheckAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'healthy', ?, ?)`
    )
    .run(
      input.name,
      input.url,
      input.userIntent,
      JSON.stringify(intent),
      section.heading,
      section.text,
      targetType,
      summarizeFacts(facts) || intent.subject,
      input.checkFrequency,
      input.relevanceThreshold ?? 0.55,
      nowIso,
      computeNextCheck(input.checkFrequency)
    );
  const monitorId = Number(result.lastInsertRowid);
  db.prepare("UPDATE monitors SET lastCheckSummary = 'baseline', lastFetchDurationMs = ? WHERE id = ?").run(0, monitorId);

  if (item) saveItem(monitorId, item);

  db.prepare(
    `INSERT INTO snapshots (monitorId, retrievalTime, pageTitle, finalUrl, sectionHeading, cleanedSectionText,
      normalizedText, extractedFacts, contentHash, fetchStatus, fetchDetails, sectionMatchConfidence)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ok', ?, 1.0)`
  ).run(
    monitorId,
    nowIso,
    page.title,
    fetchResult.finalUrl,
    section.heading,
    section.text,
    section.text.toLowerCase(),
    JSON.stringify(facts),
    sha256(`${section.heading}\n${section.text}`),
    `Baseline saved. ${fetchResult.details}`
  );

  return db.prepare('SELECT * FROM monitors WHERE id = ?').get(monitorId) as MonitorRow;
}

/** Save (or with null, forget) the confirmed item and clear any "needs a look". */
export function saveItem(monitorId: number, item: ItemColumns | null): void {
  getDb()
    .prepare(
      `UPDATE monitors SET itemName = ?, itemNameLocator = ?, itemPriceLocator = ?, itemPrice = ?,
         status = CASE WHEN itemProblem IS NOT NULL AND status = 'uncertain' THEN 'healthy' ELSE status END,
         lastCheckSummary = CASE WHEN itemProblem IS NOT NULL AND lastCheckSummary = 'uncertain' THEN 'no_change' ELSE lastCheckSummary END,
         itemProblem = NULL, updatedAt = datetime('now') WHERE id = ?`
    )
    .run(item?.itemName ?? null, item?.itemNameLocator ?? null, item?.itemPriceLocator ?? null, item?.itemPrice ?? null, monitorId);
}

export function applyOverrides(intent: ParsedIntent, overrides?: CreateMonitorInput['intentOverrides']): ParsedIntent {
  if (!overrides) return intent;
  return {
    ...intent,
    ...(overrides.field ? { field: overrides.field } : {}),
    ...(overrides.subject ? { subject: overrides.subject } : {}),
    ...(overrides.trigger ? { trigger: overrides.trigger } : {}),
    ...(overrides.keywords && overrides.keywords.length ? { keywords: overrides.keywords } : {}),
    variant: overrides.variant !== undefined ? overrides.variant : intent.variant
  };
}
