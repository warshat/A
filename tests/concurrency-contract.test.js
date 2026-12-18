import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const worker = await readFile(new URL('../worker-index.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const migration = await readFile(new URL('../database/migrations/019_legacy_document_revisions.sql', import.meta.url), 'utf8');

test('accounting documents expose monotonic revision tokens', () => {
  assert.match(migration, /revision BIGINT NOT NULL DEFAULT 1/);
  assert.match(worker, /updateTime: String\(updatedAt\)/);
  assert.match(worker, /SELECT document_id,fields,revision FROM legacy_cloud_documents/);
});

test('accounting writes use atomic compare-and-swap', () => {
  assert.match(worker, /A document version precondition is required/);
  assert.match(worker, /AND revision=\$\{expectedUpdateTime\}::bigint RETURNING fields,revision/);
  assert.match(worker, /revision=revision\+1/);
  assert.match(worker, /ON CONFLICT \(organization_id,collection_name,document_id\) DO NOTHING RETURNING fields,revision/);
  assert.match(worker, /AND revision=\$\{expectedUpdateTime\}::bigint RETURNING document_id/);
  assert.match(worker, /access-control-allow-headers[^\n]*if-match, if-none-match/);
});

test('browser sends document revisions and preserves local state after a conflict', () => {
  assert.match(html, /cloudDocVersions\.get\(versionedDocId\)/);
  assert.match(html, /headers\.set\('If-Match'/);
  assert.match(html, /headers\.set\('If-None-Match', '\*'\)/);
  assert.match(html, /cloudDocVersions\.set\(docId, String\(doc\.updateTime\)\)/);
  assert.match(html, /cloudWriteConflict = true/);
  assert.match(html, /const primaryWrite = requests\.shift\(\)/);
});

test('revision migration is idempotent for existing installations', () => {
  assert.match(migration, /ADD COLUMN IF NOT EXISTS revision BIGINT NOT NULL DEFAULT 1/);
  assert.match(migration, /CHECK \(revision >= 1\)/);
});

test('legacy bulk import remains disabled', () => {
  assert.match(worker, /Legacy import is intentionally disabled/);
  assert.match(worker, /Legacy import is permanently disabled.*410/s);
  assert.doesNotMatch(worker, /path === "\/api\/import\/legacy"/);
});

test('new workshop creation cannot overwrite a simultaneous creation', () => {
  assert.match(worker, /ON CONFLICT \(organization_id,legacy_id\) WHERE legacy_id IS NOT NULL DO NOTHING/);
  assert.match(worker, /ON CONFLICT \(organization_id,collection_name,document_id\) DO NOTHING\s+RETURNING fields,revision/);
});

test('non-accounting file documents retain normal upsert behavior', () => {
  assert.match(worker, /ON CONFLICT \(organization_id,collection_name,document_id\) DO UPDATE[\s\S]{0,180}revision=legacy_cloud_documents\.revision\+1/);
});
