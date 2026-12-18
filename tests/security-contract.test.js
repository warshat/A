import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const worker = await readFile(new URL('../worker-index.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const client = await readFile(new URL('../neon-client.js', import.meta.url), 'utf8');
const migration = await readFile(new URL('../database/migrations/018_login_rate_limits.sql', import.meta.url), 'utf8');

test('login attempts are persisted as hashed keys and throttled', () => {
  assert.match(worker, /sha256Hex\(`\$\{identifier\.toLowerCase\(\)\}\|\$\{clientIp\}`\)/);
  assert.match(worker, /auth_login_attempts/);
  assert.match(worker, /failed_attempts[\s\S]*>= 8/);
  assert.match(worker, /INTERVAL '15 minutes'/);
  assert.match(migration, /attempt_key CHAR\(64\) PRIMARY KEY/);
  assert.doesNotMatch(migration, /ip_address|login_identifier TEXT/i);
});

test('worker applies baseline HTTP security headers', () => {
  for (const header of ['x-content-type-options', 'x-frame-options', 'referrer-policy', 'strict-transport-security'])
    assert.ok(worker.includes(`"${header}"`), `missing ${header}`);
});

test('Firestore-compatible document reads and writes are permission checked', () => {
  assert.match(worker, /if \(!existing \|\| !\(await canReadDocument\(collection,documentId,existing\.fields\)\)\)/);
  assert.match(worker, /canWriteWorkshopDocument\(collection,documentId,existing\?\.fields \|\| null,fields,'PATCH'\)/);
  assert.match(worker, /canWriteWorkshopDocument\(collection,documentId,existing\.fields,null,'DELETE'\)/);
  assert.match(worker, /if \(await canReadDocument\(collection,row\.document_id,row\.fields\)\)/);
});

test('legacy import endpoint remains disabled', () => {
  assert.match(worker, /path === "\/api\/import\/legacy-disabled"/);
  assert.doesNotMatch(worker, /path === "\/api\/import\/legacy"/);
  assert.doesNotMatch(client, /importLegacy|\/api\/import\/legacy/);
});

test('browser uses the Cloud Worker API and does not call Firebase directly', () => {
  assert.match(html, /const WORKER_API_BASE = 'https:\/\/warshat-cloud-api-v2\.anass-star3\.workers\.dev'/);
  assert.match(html, /createNeonClient\(\{ apiBase/);
  assert.doesNotMatch(html, /https:\/\/firestore\.googleapis\.com/);
});
