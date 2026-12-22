/**
 * Check runner: the end-to-end pipeline for a single monitor check.
 *
 * fetch → clean → match section → snapshot → diff → meaning → intent →
 * alert. Also maintains monitor status, failure counts, and next-check
 * scheduling. A per-process lock prevents the same monitor from being
 * checked twice concurrently.
 *
 * The monitor can be paused, edited, or deleted while a check is waiting on
 * the network or the comparison provider, so the row is re-read after every
 * wait, before anything is written.
 */
import { getDb } from '../db.js';
import { config } from '../config.js';
import type { ChangeRow, CheckFrequency, CleanedPage, DetectedChange, Fact, MeaningResult, MonitorRow, ParsedIntent, SnapshotRow } from '../types.js';
import { fetchPage } from './fetcher.js';
import { cleanPageSafely, diffSectionTextSafely, summarizeLineChangesSafely, PageTooComplexToReadError, VersionsTooBigToCompareError } from './cleanRunner.js';
import { extractFacts, summarizeFacts } from './extract.js';
import { matchSectionToBaseline, SECTION_MATCH_MIN_CONFIDENCE } from './sectionMatch.js';
import { getComparisonProvider } from './meaning.js';
import { matchIntent, parseIntent } from './intent.js';
import { sha256 } from './textUtils.js';
import { createNotification } from './notify.js';
import { buildQuietReport, type QuietReport } from './quietReport.js';
import { checkConfirmedItem, isPagePriceChange, itemKey, type ItemCheck } from './itemCheck.js';

export type { QuietReport, QuietReportItem } from './quietReport.js';

const runningMonitors = new Set<number>();

/** True while runCheck is in flight for this monitor in the current process. */
export function isMonitorCheckRunning(monitorId: number): boolean {
  return runningMonitors.has(monitorId);
}

/** Test-only: mark a monitor as running so recovery can be asserted against it. */
export function markMonitorCheckRunningForTests(monitorId: number): void {
  runningMonitors.add(monitorId);
}

/** Test-only: clear the in-memory running flag. */
export function clearMonitorCheckRunningForTests(monitorId: number): void {
  runningMonitors.delete(monitorId);
}

export const FREQUENCY_MINUTES: Record<CheckFrequency, number | null> = {
  '15min': 15,
  hourly: 60,
  '6hours': 360,
  daily: 1440,
  manual: null
};

export function computeNextCheck(frequency: CheckFrequency, from = new Date()): string | null {
  const minutes = FREQUENCY_MINUTES[frequency];
  if (minutes === null) return null;
  return new Date(from.getTime() + minutes * 60_000).toISOString();
}

export interface CheckOutcome {
  status: MonitorRow['status'];
  snapshotId: number | null;
  changes: ChangeRow[];
  alertsCreated: number;
  message: string;
  /** Present when the check found page changes but created no alerts. */
  quietReport: QuietReport | null;
  /** Set when the monitor was deleted while the check ran; nothing was written after that. */
  monitorDeleted?: true;
}

function emptyOutcome(
  status: MonitorRow['status'],
  message: string,
  extras: Partial<Pick<CheckOutcome, 'snapshotId' | 'changes' | 'alertsCreated' | 'quietReport'>> = {}
): CheckOutcome {
  return {
    status,
    snapshotId: extras.snapshotId ?? null,
    changes: extras.changes ?? [],
    alertsCreated: extras.alertsCreated ?? 0,
    message,
    quietReport: extras.quietReport ?? null
  };
}

function readMonitor(id: number): MonitorRow | undefined {
  return getDb().prepare('SELECT * FROM monitors WHERE id = ?').get(id) as MonitorRow | undefined;
}

function deletedOutcome(): CheckOutcome {
  return { ...emptyOutcome('failed', 'Monitor not found.'), monitorDeleted: true };
}

/** A pause made before or during the check wins over its result. */
function scheduleAfterCheck(monitor: MonitorRow): { paused: boolean; nextCheckAt: string | null } {
  const paused = monitor.status === 'paused';
  return { paused, nextCheckAt: paused ? null : computeNextCheck(monitor.checkFrequency) };
}

function parseIntentJson(monitor: MonitorRow): ParsedIntent {
  try {
    const parsed = JSON.parse(monitor.intentJson) as ParsedIntent;
    if (parsed && parsed.raw) return parsed;
  } catch {
    /* fall through */
  }
  return parseIntent(monitor.userIntent);
}

function lastGoodSnapshot(monitorId: number): SnapshotRow | undefined {
  return getDb()
    .prepare("SELECT * FROM snapshots WHERE monitorId = ? AND fetchStatus = 'ok' ORDER BY id DESC LIMIT 1")
    .get(monitorId) as SnapshotRow | undefined;
}

/** Was a comparison with this version already given up on? */
function failedComparisonSince(monitorId: number, snapshotId: number): boolean {
  return Boolean(
    getDb()
      .prepare(
        `SELECT 1 FROM snapshots WHERE monitorId = ? AND id > ? AND fetchStatus = 'unsupported'
         AND fetchDetails LIKE 'PagePulse could not compare%' LIMIT 1`
      )
      .get(monitorId, snapshotId)
  );
}

/** Starts the part of a notice that differs from one check to the next. */
const LINE_COUNT = ' A simple line count was still possible: ';

function saveSnapshot(s: Omit<SnapshotRow, 'id' | 'retrievalTime'>): number {
  const result = getDb()
    .prepare(
      `INSERT INTO snapshots (monitorId, retrievalTime, pageTitle, finalUrl, sectionHeading, cleanedSectionText,
        normalizedText, extractedFacts, contentHash, fetchStatus, fetchDetails, sectionMatchConfidence)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      s.monitorId,
      new Date().toISOString(),
      s.pageTitle,
      s.finalUrl,
      s.sectionHeading,
      s.cleanedSectionText,
      s.normalizedText,
      s.extractedFacts,
      s.contentHash,
      s.fetchStatus,
      s.fetchDetails,
      s.sectionMatchConfidence
    );
  return Number(result.lastInsertRowid);
}

function updateMonitor(id: number, fields: Record<string, string | number | null>): void {
  const keys = Object.keys(fields);
  const sql = `UPDATE monitors SET ${keys.map((k) => `${k} = ?`).join(', ')}, updatedAt = datetime('now') WHERE id = ?`;
  getDb().prepare(sql).run(...keys.map((k) => fields[k] ?? null), id);
}

/** Finish a check whose watched section did not change, after the item check. */
function finishUnchanged(
  monitorId: number,
  paused: boolean,
  snapshotId: number,
  message: string,
  item: ItemCheck
): CheckOutcome {
  if (item.problem) {
    updateMonitor(monitorId, { status: paused ? 'paused' : 'uncertain', lastCheckSummary: 'uncertain' });
    return emptyOutcome('uncertain', `Needs a look: ${item.problem}`, { snapshotId });
  }
  if (item.changes.length === 0) return emptyOutcome('healthy', message, { snapshotId });
  const alerted = item.alertsCreated > 0;
  updateMonitor(monitorId, {
    status: paused ? 'paused' : alerted ? 'changed' : 'healthy',
    lastCheckSummary: alerted ? 'alert' : 'irrelevant_change'
  });
  return emptyOutcome(alerted ? 'changed' : 'healthy', alerted ? 'The price of your item changed.' : message, {
    snapshotId,
    changes: item.changes,
    alertsCreated: item.alertsCreated,
    quietReport: alerted ? null : buildQuietReport(item.changes)
  });
}

/**
 * Run a full check for one monitor. Returns the outcome; never throws for
 * expected failures (they are recorded on the monitor instead).
 */
export async function runCheck(monitorId: number): Promise<CheckOutcome> {
  const db = getDb();
  let monitor = readMonitor(monitorId);
  if (!monitor) return emptyOutcome('failed', 'Monitor not found.');

  if (runningMonitors.has(monitorId)) {
    return emptyOutcome(monitor.status, 'A check is already running for this monitor.');
  }
  runningMonitors.add(monitorId);
  const startedAt = Date.now();
  // A page fetched before the user (re)confirmed must not be compared with the new item.
  const itemAtStart = itemKey(monitor);
  try {
    // A paused monitor stays marked paused, so a crash here cannot resume it.
    if (monitor.status !== 'paused') updateMonitor(monitorId, { status: 'checking' });

    // ---- Fetch (with limited retries for transient failures) ----
    let fetchResult = await fetchPage(monitor.url);
    for (let attempt = 0; attempt < config.scheduler.retriesPerCheck; attempt++) {
      if (fetchResult.status !== 'network_error' && fetchResult.status !== 'timeout') break;
      await new Promise((r) => setTimeout(r, 500 * Math.pow(2, attempt)));
      fetchResult = await fetchPage(monitor.url);
    }

    // A page too complex to clean has no readable sections. A confirmed item is
    // still checked: it is read by its own parser, which stays fast.
    let cleanedPage: CleanedPage | null = null;
    let tooComplex: string | null = null;
    if (fetchResult.status === 'ok') {
      try {
        cleanedPage = await cleanPageSafely(fetchResult.html, fetchResult.finalUrl);
      } catch (err) {
        if (!(err instanceof PageTooComplexToReadError)) throw err;
        tooComplex = err.message;
        cleanedPage = { title: '', finalUrl: fetchResult.finalUrl, sections: [], fullText: '' };
      }
    }

    monitor = readMonitor(monitorId);
    if (!monitor) return deletedOutcome();
    let { paused, nextCheckAt } = scheduleAfterCheck(monitor);

    const now = new Date().toISOString();
    const durationMs = Date.now() - startedAt;

    if (fetchResult.status !== 'ok') {
      const failureCount = monitor.failureCount + 1;
      const isBlocked = fetchResult.status === 'blocked' || fetchResult.status === 'unsupported';
      const shouldPause = failureCount >= config.scheduler.maxConsecutiveFailuresBeforePause;
      const status = paused || shouldPause ? 'paused' : isBlocked ? 'blocked' : 'failed';
      const snapshotId = saveSnapshot({
        monitorId,
        pageTitle: '',
        finalUrl: fetchResult.finalUrl,
        sectionHeading: monitor.selectedSectionHeading,
        cleanedSectionText: '',
        normalizedText: '',
        extractedFacts: '[]',
        contentHash: '',
        fetchStatus: fetchResult.status,
        fetchDetails: fetchResult.details,
        sectionMatchConfidence: 0
      });
      updateMonitor(monitorId, {
        status,
        failureCount,
        lastCheckedAt: now,
        nextCheckAt: shouldPause ? null : nextCheckAt,
        lastError: fetchResult.details,
        lastFetchDurationMs: durationMs,
        lastCheckSummary: isBlocked ? 'blocked' : 'failed'
      });
      if (failureCount === 1 || shouldPause) {
        createNotification(
          monitorId,
          null,
          shouldPause ? `Monitor paused after repeated failures: ${monitor.name}` : `Check failed: ${monitor.name}`,
          `${fetchResult.details}${shouldPause ? ` The monitor was paused after ${failureCount} consecutive failures. Resume it once the page is reachable.` : ''}`
        );
      }
      return emptyOutcome(status, fetchResult.details, { snapshotId });
    }

    // ---- Clean + match section ----
    const cleaned = cleanedPage!;
    let intent = parseIntentJson(monitor);
    const previous = lastGoodSnapshot(monitorId);
    const baselineFacts: Fact[] = previous ? safeParseFacts(previous.extractedFacts) : [];

    const match = matchSectionToBaseline(cleaned.sections, {
      heading: monitor.selectedSectionHeading,
      text: previous?.cleanedSectionText || monitor.selectedSectionText,
      facts: baselineFacts,
      intent
    });

    if (!match || cleaned.sections.length === 0) {
      updateMonitor(monitorId, {
        status: paused ? 'paused' : 'uncertain',
        failureCount: 0,
        lastCheckedAt: now,
        nextCheckAt,
        lastError: tooComplex ?? 'No readable sections were found on the page.',
        lastFetchDurationMs: durationMs,
        lastCheckSummary: 'uncertain'
      });
      const snapshotId = saveSnapshot({
        monitorId,
        pageTitle: cleaned.title,
        finalUrl: fetchResult.finalUrl,
        sectionHeading: '',
        cleanedSectionText: '',
        normalizedText: '',
        extractedFacts: '[]',
        contentHash: sha256(cleaned.fullText),
        // Not 'ok' when refused, so it never becomes the version later checks compare with.
        fetchStatus: tooComplex ? 'unsupported' : 'ok',
        fetchDetails: tooComplex ?? 'Page fetched, but no readable sections were found.',
        sectionMatchConfidence: 0
      });
      // A page that stays too complex is reported once, not at every check.
      if (!tooComplex || monitor.lastError !== tooComplex) {
        createNotification(
          monitorId,
          null,
          `Needs review: ${monitor.name}`,
          tooComplex ?? 'The page was fetched but PagePulse could not find readable sections to compare. Review the monitor.'
        );
      }
      const item = checkConfirmedItem(monitor, itemAtStart, fetchResult.html, previous?.id ?? snapshotId, snapshotId);
      return emptyOutcome('uncertain', tooComplex ?? 'No readable sections found.', { snapshotId, ...item });
    }

    const sectionText = match.section.text;
    const facts = extractFacts(sectionText);
    const contentHash = sha256(`${match.section.heading}\n${sectionText}`);
    const snapshot = {
      monitorId,
      pageTitle: cleaned.title,
      finalUrl: fetchResult.finalUrl,
      sectionHeading: match.section.heading,
      cleanedSectionText: sectionText,
      normalizedText: sectionText.toLowerCase(),
      extractedFacts: JSON.stringify(facts),
      contentHash,
      fetchStatus: 'ok' as const,
      fetchDetails: `${fetchResult.details} Section match: ${match.reason}.`,
      sectionMatchConfidence: match.confidence
    };

    // ---- Low-confidence section match → uncertain, no confident alerts ----
    if (match.confidence < SECTION_MATCH_MIN_CONFIDENCE) {
      const snapshotId = saveSnapshot(snapshot);
      updateMonitor(monitorId, {
        status: paused ? 'paused' : 'uncertain',
        failureCount: 0,
        lastCheckedAt: now,
        nextCheckAt,
        lastError: `Could not confidently find the monitored section (best guess: “${match.section.heading}”, confidence ${(match.confidence * 100).toFixed(0)}%).`,
        lastFetchDurationMs: durationMs,
        lastCheckSummary: 'uncertain'
      });
      createNotification(
        monitorId,
        null,
        `Needs review: ${monitor.name}`,
        `PagePulse could not confidently locate the monitored section “${monitor.selectedSectionHeading}” on the page anymore (best candidate: “${match.section.heading}”, confidence ${(match.confidence * 100).toFixed(0)}%). Review the monitor and re-select the section if the page was reorganized.`
      );
      const item = checkConfirmedItem(monitor, itemAtStart, fetchResult.html, previous?.id ?? snapshotId, snapshotId);
      return emptyOutcome('uncertain', 'Section match confidence too low; monitor marked uncertain.', { snapshotId, ...item });
    }

    // ---- First check ever (baseline just saved at creation) ----
    if (!previous) {
      const snapshotId = saveSnapshot(snapshot);
      updateMonitor(monitorId, {
        status: paused ? 'paused' : 'healthy',
        failureCount: 0,
        lastCheckedAt: now,
        nextCheckAt,
        lastError: null,
        selectedSectionHeading: match.section.heading,
        selectedSectionText: sectionText,
        lastFetchDurationMs: durationMs,
        lastCheckSummary: 'baseline'
      });
      const item = checkConfirmedItem(monitor, itemAtStart, fetchResult.html, snapshotId, snapshotId);
      return finishUnchanged(monitorId, paused, snapshotId, 'Baseline saved.', item);
    }

    // ---- Nothing changed at all ----
    if (previous.contentHash === contentHash) {
      const snapshotId = saveSnapshot(snapshot);
      updateMonitor(monitorId, {
        status: paused ? 'paused' : 'healthy',
        failureCount: 0,
        lastCheckedAt: now,
        nextCheckAt,
        lastError: null,
        lastFetchDurationMs: durationMs,
        lastCheckSummary: 'no_change'
      });
      const item = checkConfirmedItem(monitor, itemAtStart, fetchResult.html, previous.id, snapshotId);
      return finishUnchanged(monitorId, paused, snapshotId, 'No changes detected.', item);
    }

    // ---- Diff + meaning + intent ----
    // Nothing is written until all of it is worked out, so a shutdown meanwhile
    // leaves the old version in place and the next check compares again.
    let detected: DetectedChange[] = [];
    let notCompared: string | null = null;
    let lineSummary: string | null = null;
    try {
      detected = await diffSectionTextSafely(previous.cleanedSectionText, sectionText);
    } catch (err) {
      if (!(err instanceof VersionsTooBigToCompareError)) throw err;
      notCompared = err.message;
      lineSummary = await summarizeLineChangesSafely(previous.cleanedSectionText, sectionText);
    }
    // Deleting a monitor also deletes its snapshots, so there is nothing left to write.
    monitor = readMonitor(monitorId);
    if (!monitor) return deletedOutcome();
    intent = parseIntentJson(monitor);

    if (notCompared) {
      const current = monitor;
      // Once may be bad luck, so the old version is kept. Twice, and keeping it
      // would stop all alerts, so move on and say what was skipped.
      const again = failedComparisonSince(monitorId, previous.id);
      const notice = again
        ? `${notCompared} This happened twice in a row, so PagePulse now compares with the current version. Changes between the two versions were not compared and may have been missed.`
        : notCompared;
      const message = lineSummary ? `${notice}${LINE_COUNT}${lineSummary}` : notice;
      return db.transaction(() => {
        // Not 'ok' the first time: the next check compares with the old version again.
        const snapshotId = saveSnapshot(again ? snapshot : { ...snapshot, fetchStatus: 'unsupported', fetchDetails: message });
        const schedule = scheduleAfterCheck(current);
        updateMonitor(monitorId, {
          status: schedule.paused ? 'paused' : 'uncertain',
          failureCount: 0,
          lastCheckedAt: now,
          nextCheckAt: schedule.nextCheckAt,
          lastError: message,
          lastFetchDurationMs: durationMs,
          lastCheckSummary: 'uncertain',
          ...(again ? { selectedSectionHeading: snapshot.sectionHeading, selectedSectionText: snapshot.cleanedSectionText } : {})
        });
        // The counts alone changing is not news.
        if (current.lastError?.split(LINE_COUNT)[0] !== notice) createNotification(monitorId, null, `Needs review: ${current.name}`, message);
        const item = checkConfirmedItem(current, itemAtStart, fetchResult.html, previous.id, snapshotId);
        return emptyOutcome('uncertain', message, { snapshotId, ...item });
      })();
    }

    const provider = getComparisonProvider();
    const meanings: MeaningResult[] = [];
    for (const change of detected) {
      const pending = provider.compare({ change, intent, sectionHeading: match.section.heading });
      meanings.push(pending instanceof Promise ? await pending : pending);
      // A provider that waits lets the monitor be edited or deleted meanwhile.
      if (pending instanceof Promise) {
        monitor = readMonitor(monitorId);
        if (!monitor) return deletedOutcome();
        intent = parseIntentJson(monitor);
      }
    }

    // One transaction and no waits: other requests see all of this or none of it.
    const current = monitor;
    return db.transaction((): CheckOutcome => {
      const snapshotId = saveSnapshot(snapshot);
      const monitor = current;
      const savedChanges: ChangeRow[] = [];
      let alertsCreated = 0;
      // The same value change can appear in several places (a sentence and a
      // table row). Alert once per unique (category, old, new) triple.
      const notified = new Set<string>();

      for (const [index, change] of detected.entries()) {
        const meaning = meanings[index]!;
        const intentResult = matchIntent(change, intent, match.section.heading);
        // With a confirmed item, price alerts come only from that item.
        const otherPrice = Boolean(monitor.itemName) && isPagePriceChange(change);
        const qualifies =
          !otherPrice && meaning.meaningful && intentResult.matched && intentResult.confidence >= monitor.relevanceThreshold - 0.15;

        const explanation = otherPrice
          ? 'A price changed on the page. This monitor alerts only on the price of the item you confirmed.'
          : `${meaning.explanation} ${intentResult.reason}`;
        const result = db
          .prepare(
            `INSERT INTO changes (monitorId, oldSnapshotId, newSnapshotId, category, oldValue, newValue, oldEvidence,
              newEvidence, sectionHeading, meaningful, intentMatched, sectionConfidence, meaningConfidence, intentConfidence, explanation, detectedAt)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            monitorId,
            previous.id,
            snapshotId,
            change.category,
            change.oldValue,
            change.newValue,
            change.oldEvidence,
            change.newEvidence,
            match.section.heading,
            meaning.meaningful ? 1 : 0,
            qualifies ? 1 : 0,
            match.confidence,
            meaning.confidence,
            intentResult.confidence,
            explanation,
            now
          );
        const changeId = Number(result.lastInsertRowid);
        savedChanges.push(db.prepare('SELECT * FROM changes WHERE id = ?').get(changeId) as ChangeRow);

        if (qualifies) {
          const key = `${change.category}|${change.oldValue}|${change.newValue}`;
          if (!notified.has(key)) {
            notified.add(key);
            alertsCreated++;
            createNotification(
              monitorId,
              changeId,
              alertTitle(
                // With a confirmed item, this must not read like a change of its price.
                monitor.itemName ? `${monitor.name}: another change on the page, not your item’s price` : monitor.name,
                change.category,
                change.oldValue,
                change.newValue
              ),
              `${meaning.explanation} ${intentResult.reason}`
            );
          }
        }
      }

      const item = checkConfirmedItem(monitor, itemAtStart, fetchResult.html, previous.id, snapshotId);
      savedChanges.push(...item.changes);
      alertsCreated += item.alertsCreated;
      const meaningfulMatched = alertsCreated > 0;
      // "Needs a look" is the message then, not "quiet on purpose".
      const quietReport = meaningfulMatched || item.problem ? null : buildQuietReport(savedChanges);
      // No waits since the last re-read, so this is the current pause and frequency.
      ({ paused, nextCheckAt } = scheduleAfterCheck(monitor));
      updateMonitor(monitorId, {
        status: paused ? 'paused' : meaningfulMatched ? 'changed' : item.problem ? 'uncertain' : 'healthy',
        failureCount: 0,
        lastCheckedAt: now,
        nextCheckAt,
        lastError: null,
        // Track drift: the newly matched section becomes the reference.
        selectedSectionHeading: match.section.heading,
        selectedSectionText: sectionText,
        lastFetchDurationMs: durationMs,
        lastCheckSummary: meaningfulMatched
          ? 'alert'
          : item.problem
            ? 'uncertain'
            : detected.length > 0 || savedChanges.length > 0
              ? 'irrelevant_change'
              : 'no_change'
      });

      return {
        status: meaningfulMatched ? 'changed' : item.problem ? 'uncertain' : 'healthy',
        snapshotId,
        changes: savedChanges,
        alertsCreated,
        quietReport,
        message: meaningfulMatched
          ? `${alertsCreated} meaningful change${alertsCreated === 1 ? '' : 's'} matched your instruction.`
          : item.problem
            ? `Needs a look: ${item.problem}`
          : quietReport
            ? quietReport.summary
            : 'No changes detected.'
      };
    })();
  } finally {
    runningMonitors.delete(monitorId);
  }
}

function safeParseFacts(json: string): Fact[] {
  try {
    return JSON.parse(json) as Fact[];
  } catch {
    return [];
  }
}

function alertTitle(monitorName: string, category: string, oldValue: string, newValue: string): string {
  const nice: Record<string, string> = {
    value_increase: 'increased',
    value_decrease: 'decreased',
    date_moved_earlier: 'moved earlier',
    date_moved_later: 'moved later',
    became_available: 'is now available',
    became_unavailable: 'is no longer available',
    requirement_tightened: 'became stricter',
    requirement_relaxed: 'was relaxed',
    schedule_changed: 'schedule changed',
    location_changed: 'location changed',
    contact_changed: 'contact info changed',
    addition: 'new information added',
    removal: 'information removed',
    text_change: 'content changed'
  };
  const verb = nice[category] ?? 'changed';
  if (oldValue && newValue) return `${monitorName}: ${verb} (${oldValue} → ${newValue})`;
  return `${monitorName}: ${verb}`;
}
