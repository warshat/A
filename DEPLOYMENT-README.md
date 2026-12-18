# Warshat Cloud – deployment notes

**This package is still a test candidate, not a production cutover.** Do not replace the published site or apply these migrations to the production database until the live checklist below passes.

## Main files

- `index-fixed.html` – integrated accounting UI; after approval it becomes the Pages `index.html`.
- `neon-client.js` – browser auth/session/API client.
- `worker-index.js` – Cloudflare Worker API.
- `package.json`, `wrangler.toml` – Worker dependency and deployment configuration.
- `legacy-import.html` – owner-only legacy data import screen.
- `Code-Neon.gs` and `apps-script/` – Google Apps Script Drive bridge source and manifest.
- `010_...sql` through `017_...sql` – incremental migrations after the existing base schema.
- `FREE-PLAN-LIMITS.md` – free-plan limits and continuity risks.
- `HTML-NEON-MIGRATION-AUDIT.md` – remaining integration/regression work.

## Before any deployment

1. Keep the existing comprehensive ZIP backup offline.
2. Use the dedicated Neon test branch, not the production branch.
3. Confirm the target organization has no real data that would be overwritten.
4. Apply the base schema, `database/002-organization-state.sql`, `database/schema-v2.sql`, then migrations `010` through `017` in order.
5. Run all `*.check.mjs` tests locally.
6. Deploy the Worker only to the test Worker/environment first.

## Cloudflare Worker settings

The Worker name and entry point are in `wrangler.toml`. Required settings:

| Setting | Type | Purpose |
|---|---|---|
| `DATABASE_URL` | Secret | Neon pooled connection string for Worker runtime |
| `BOOTSTRAP_SECRET` | Secret | Owner bootstrap protection |
| `ALLOWED_ORIGINS` | Variable | Must include the exact GitHub Pages origin |
| `DRIVE_BRIDGE_URL` | Variable | Deployed Apps Script Web App `/exec` URL |
| `DRIVE_BRIDGE_SECRET` | Secret | Must match Apps Script `BRIDGE_SECRET` Script Property |

Never put database credentials or bridge secrets in HTML, GitHub, or a public environment variable.

## Google Apps Script Drive bridge

1. Create a standalone Apps Script project.
2. Copy `apps-script/Code.gs` into its code file and use `apps-script/appsscript.json` as the manifest.
3. In Project Settings, add Script Property `BRIDGE_SECRET` with a long random value.
4. Deploy as a Web App, execute as the script owner, and permit web access so the Worker can reach it. The shared secret is checked by every bridge request.
5. Put the deployed `/exec` URL in Cloudflare `DRIVE_BRIDGE_URL` and the same secret in Cloudflare `DRIVE_BRIDGE_SECRET`.
6. Test ping, 1 MB chunk upload, ranged download, copy, and delete against a dedicated test workshop folder.

The Apps Script free quota is finite; see `FREE-PLAN-LIMITS.md`. If Drive is unavailable, the UI can use the Neon-backed attachment fallback within its configured size/storage limits.

## GitHub Pages / Worker file placement

For the test branch, keep these files together at repository root:

- `index.html` (copy of approved `index-fixed.html` only after approval)
- `neon-client.js`
- `legacy-import.html`
- `worker-index.js`
- `package.json`
- `wrangler.toml`
- the migration SQL files and documentation

The API base is configured once in `index-fixed.html` as `WORKER_API_BASE`; the module bootstrap reads the same `window.WARSHAT_API_BASE` value.

## Importing the legacy data

1. Deploy the test Worker and complete owner setup.
2. Sign in as the owner.
3. Open `legacy-import.html` from the same GitHub Pages origin.
4. Select the sanitized `legacy-relational-import-preview.json` file from your local computer and review the summary. It is intentionally not included in the public deployment ZIP or GitHub repository because it contains business records.
5. Import only after confirming the destination is empty and the backup exists.
6. Verify workshops, all 190 movements, the zero-value entries, cashboxes, and teacher ledgers.

Do not commit the raw Firestore export or either import preview JSON file to a public repository. Keep them locally with the comprehensive backup.

The supplied Firestore export does not contain `workshops_files_store` or file blobs. The Drive account must be separately inspected and tested; do not assume old files were imported.

## Local verification

```sh
node --check worker-index.js
node --check neon-client.js
cp Code-Neon.gs /tmp/Code-Neon.js && node --check /tmp/Code-Neon.js
for f in *.check.mjs; do node "$f"; done
```

A passing local test suite is not a substitute for live tests. Before production cutover, test owner login, subaccount login, role restrictions, password recovery, workshop scoping, file scoping, uploads/downloads, reports, PDF/Excel, mobile layout, trash, and audit logs with at least two separate test accounts.
