-- A database written by main at 4223a1d, before the confirmed-item columns.
CREATE TABLE monitors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  userIntent TEXT NOT NULL,
  intentJson TEXT NOT NULL DEFAULT '{}',
  selectedSectionHeading TEXT NOT NULL DEFAULT '',
  selectedSectionText TEXT NOT NULL DEFAULT '',
  extractedTargetType TEXT NOT NULL DEFAULT 'general',
  extractedTargetDescription TEXT NOT NULL DEFAULT '',
  checkFrequency TEXT NOT NULL DEFAULT 'daily',
  relevanceThreshold REAL NOT NULL DEFAULT 0.55,
  status TEXT NOT NULL DEFAULT 'healthy',
  pausedBeforeFailure TEXT,
  failureCount INTEGER NOT NULL DEFAULT 0,
  lastCheckedAt TEXT,
  nextCheckAt TEXT,
  lastError TEXT,
  lastFetchDurationMs INTEGER,
  lastCheckSummary TEXT NOT NULL DEFAULT 'never',
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT INTO monitors (id, name, url, userIntent, intentJson, selectedSectionHeading, selectedSectionText, extractedTargetType, extractedTargetDescription, checkFrequency, relevanceThreshold, status, pausedBeforeFailure, failureCount, lastCheckedAt, nextCheckAt, lastError, lastFetchDurationMs, lastCheckSummary, createdAt, updatedAt) VALUES (1, 'GPA watch', 'http://127.0.0.1:42271/lab-pages/college-admissions', 'Alert me if the minimum transfer GPA changes.', '{"subject":"minimum transfer GPA","field":"requirement","variant":null,"trigger":"any_change","keywords":["minimum","transfer","gpa"],"raw":"Alert me if the minimum transfer GPA changes."}', 'Transfer Admission Requirements', 'Transfer applicants must have a minimum cumulative GPA of 3.40 in transferable coursework.
A minimum of 60 transferable quarter units completed before the term of entry.
Completion of college-level English composition and mathematics with a grade of C or better.
Official transcripts from every college or university attended.', 'requirement', 'GPA: 3.20', 'daily', 0.55, 'changed', NULL, 0, '2026-12-22T06:37:27.944Z', '2026-12-23T06:37:27.975Z', NULL, 3, 'alert', '2026-12-22 06:37:27', '2026-12-22 06:37:27');
INSERT INTO monitors (id, name, url, userIntent, intentJson, selectedSectionHeading, selectedSectionText, extractedTargetType, extractedTargetDescription, checkFrequency, relevanceThreshold, status, pausedBeforeFailure, failureCount, lastCheckedAt, nextCheckAt, lastError, lastFetchDurationMs, lastCheckSummary, createdAt, updatedAt) VALUES (2, 'Paused one', 'http://127.0.0.1:42271/lab-pages/college-admissions', 'Alert me if the application fee changes.', '{"subject":"application fee","field":"general","variant":null,"trigger":"any_change","keywords":["application","fee"],"raw":"Alert me if the application fee changes."}', 'Fees', 'A non-refundable application fee of $70 is required at the time of submission. Fee waivers are available for eligible students.', 'general', 'Prices: $70 · Availability: available', 'manual', 0.55, 'paused', 'healthy', 0, '2026-12-22T06:37:28.008Z', NULL, NULL, 0, 'baseline', '2026-12-22 06:37:28', '2026-12-22 06:37:28');
CREATE TABLE snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  monitorId INTEGER NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
  retrievalTime TEXT NOT NULL DEFAULT (datetime('now')),
  pageTitle TEXT NOT NULL DEFAULT '',
  finalUrl TEXT NOT NULL DEFAULT '',
  sectionHeading TEXT NOT NULL DEFAULT '',
  cleanedSectionText TEXT NOT NULL DEFAULT '',
  normalizedText TEXT NOT NULL DEFAULT '',
  extractedFacts TEXT NOT NULL DEFAULT '[]',
  contentHash TEXT NOT NULL DEFAULT '',
  fetchStatus TEXT NOT NULL DEFAULT 'ok',
  fetchDetails TEXT NOT NULL DEFAULT '',
  sectionMatchConfidence REAL NOT NULL DEFAULT 1.0
);
INSERT INTO snapshots (id, monitorId, retrievalTime, pageTitle, finalUrl, sectionHeading, cleanedSectionText, normalizedText, extractedFacts, contentHash, fetchStatus, fetchDetails, sectionMatchConfidence) VALUES (1, 1, '2026-12-22T06:37:27.929Z', 'Transfer Admissions | Westfield State University', 'http://127.0.0.1:42271/lab-pages/college-admissions', 'Transfer Admission Requirements', 'Transfer applicants must have a minimum cumulative GPA of 3.20 in transferable coursework.
A minimum of 60 transferable quarter units completed before the term of entry.
Completion of college-level English composition and mathematics with a grade of C or better.
Official transcripts from every college or university attended.', 'transfer applicants must have a minimum cumulative gpa of 3.20 in transferable coursework.
a minimum of 60 transferable quarter units completed before the term of entry.
completion of college-level english composition and mathematics with a grade of c or better.
official transcripts from every college or university attended.', '[{"type":"gpa","raw":"3.20","value":"3.20","sortKey":3.2,"context":null,"sentence":"Transfer applicants must have a minimum cumulative GPA of 3.20 in transferable coursework."}]', 'e176e09f53e92800ac1f397f921216712b99e81fefb72fa8a78a9a3a21751870', 'ok', 'Baseline saved. Fetched 1,923 bytes (HTTP 200).', 1);
INSERT INTO snapshots (id, monitorId, retrievalTime, pageTitle, finalUrl, sectionHeading, cleanedSectionText, normalizedText, extractedFacts, contentHash, fetchStatus, fetchDetails, sectionMatchConfidence) VALUES (2, 1, '2026-12-22T06:37:27.972Z', 'Transfer Admissions | Westfield State University', 'http://127.0.0.1:42271/lab-pages/college-admissions', 'Transfer Admission Requirements', 'Transfer applicants must have a minimum cumulative GPA of 3.40 in transferable coursework.
A minimum of 60 transferable quarter units completed before the term of entry.
Completion of college-level English composition and mathematics with a grade of C or better.
Official transcripts from every college or university attended.', 'transfer applicants must have a minimum cumulative gpa of 3.40 in transferable coursework.
a minimum of 60 transferable quarter units completed before the term of entry.
completion of college-level english composition and mathematics with a grade of c or better.
official transcripts from every college or university attended.', '[{"type":"gpa","raw":"3.40","value":"3.40","sortKey":3.4,"context":null,"sentence":"Transfer applicants must have a minimum cumulative GPA of 3.40 in transferable coursework."}]', '824cdf5fb2fc01831c9660011de2330c1620ce1b565c81787cb027a9de275035', 'ok', 'Fetched 1,923 bytes (HTTP 200). Section match: the heading is nearly identical; the content closely matches the saved baseline.', 0.7898916967509025);
INSERT INTO snapshots (id, monitorId, retrievalTime, pageTitle, finalUrl, sectionHeading, cleanedSectionText, normalizedText, extractedFacts, contentHash, fetchStatus, fetchDetails, sectionMatchConfidence) VALUES (3, 2, '2026-12-22T06:37:28.008Z', 'Transfer Admissions | Westfield State University', 'http://127.0.0.1:42271/lab-pages/college-admissions', 'Fees', 'A non-refundable application fee of $70 is required at the time of submission. Fee waivers are available for eligible students.', 'a non-refundable application fee of $70 is required at the time of submission. fee waivers are available for eligible students.', '[{"type":"price","raw":"$70","value":"70.00","sortKey":70,"context":null,"sentence":"A non-refundable application fee of $70 is required at the time of submission."},{"type":"availability","raw":"available","value":"available","sortKey":1,"context":null,"sentence":"Fee waivers are available for eligible students."}]', 'b5de5ad3638fb57a8cd3c309fe80f1e1a08b42089726b90e12329206bcf7989b', 'ok', 'Baseline saved. Fetched 1,923 bytes (HTTP 200).', 1);
CREATE TABLE changes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  monitorId INTEGER NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
  oldSnapshotId INTEGER NOT NULL,
  newSnapshotId INTEGER NOT NULL,
  category TEXT NOT NULL DEFAULT 'text_change',
  oldValue TEXT NOT NULL DEFAULT '',
  newValue TEXT NOT NULL DEFAULT '',
  oldEvidence TEXT NOT NULL DEFAULT '',
  newEvidence TEXT NOT NULL DEFAULT '',
  sectionHeading TEXT NOT NULL DEFAULT '',
  meaningful INTEGER NOT NULL DEFAULT 0,
  intentMatched INTEGER NOT NULL DEFAULT 0,
  sectionConfidence REAL NOT NULL DEFAULT 0,
  meaningConfidence REAL NOT NULL DEFAULT 0,
  intentConfidence REAL NOT NULL DEFAULT 0,
  explanation TEXT NOT NULL DEFAULT '',
  detectedAt TEXT NOT NULL DEFAULT (datetime('now')),
  feedback TEXT
);
INSERT INTO changes (id, monitorId, oldSnapshotId, newSnapshotId, category, oldValue, newValue, oldEvidence, newEvidence, sectionHeading, meaningful, intentMatched, sectionConfidence, meaningConfidence, intentConfidence, explanation, detectedAt, feedback) VALUES (1, 1, 1, 2, 'requirement_tightened', '3.20', '3.40', 'Transfer applicants must have a minimum cumulative GPA of 3.20 in transferable coursework.', 'Transfer applicants must have a minimum cumulative GPA of 3.40 in transferable coursework.', 'Transfer Admission Requirements', 1, 1, 0.7898916967509025, 0.95, 0.6499999999999999, 'The underlying gpa changed from “3.20” to “3.40”. Wording similarity does not override a changed value. Matched because change type (requirement tightened) matches what you asked to watch; the evidence overlaps your instruction''s keywords (100%).', '2026-12-22T06:37:27.944Z', NULL);
CREATE TABLE notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  monitorId INTEGER NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
  changeId INTEGER REFERENCES changes(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  read INTEGER NOT NULL DEFAULT 0,
  createdAt TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT INTO notifications (id, monitorId, changeId, title, message, read, createdAt) VALUES (1, 1, 1, 'GPA watch: became stricter (3.20 → 3.40)', 'The underlying gpa changed from “3.20” to “3.40”. Wording similarity does not override a changed value. Matched because change type (requirement tightened) matches what you asked to watch; the evidence overlaps your instruction''s keywords (100%).', 0, '2026-12-22 06:37:27');
CREATE TABLE evaluation_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  suiteId TEXT NOT NULL DEFAULT '',
  scenarioId TEXT NOT NULL,
  scenarioName TEXT NOT NULL DEFAULT '',
  expectedResult TEXT NOT NULL,
  actualResult TEXT NOT NULL,
  correct INTEGER NOT NULL DEFAULT 0,
  sectionMatched INTEGER NOT NULL DEFAULT 0,
  intentMatched INTEGER NOT NULL DEFAULT 0,
  evidenceAccurate INTEGER NOT NULL DEFAULT 0,
  details TEXT NOT NULL DEFAULT '{}',
  createdAt TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE lab_page_state (
  slug TEXT PRIMARY KEY,
  activeMutations TEXT NOT NULL DEFAULT '[]',
  updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT INTO lab_page_state (slug, activeMutations, updatedAt) VALUES ('college-admissions', '["gpa-increase"]', '2026-12-22 06:37:27');
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE INDEX idx_snapshots_monitor ON snapshots(monitorId, retrievalTime);
CREATE INDEX idx_changes_monitor ON changes(monitorId, detectedAt);
