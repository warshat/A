# Warshat – secure cloud migration development stage

Status: **local development only**. The published site and `main` have not been changed. No migrations have been applied to Neon and no Worker has been deployed from these local files.

## Local implementation

- `worker-index.js`: Neon-backed login, `/api/auth/me`, profile/password update and verification routes, one-time recovery codes, tenant-scoped member list/create/update/disable routes, tenant-scoped Firestore-compatible document APIs, the one-time legacy import endpoint, and a Google Drive proxy. Passwords and recovery codes are hashed in PostgreSQL; session tokens are opaque and stored hashed server-side.
- `neon-client.js`: browser-side session/API client. It stores only the bearer token and organization selection in `sessionStorage`; it never stores passwords. It supports login, membership refresh, organization selection, logout, raw authenticated Firestore REST calls, profile updates, recovery, and legacy role/workshop mapping.
- `neon-members-client.js`: standalone browser adapter for account management.
- `index-fixed.html`: local accounting UI integration with Neon login, Bearer + `X-Organization-ID` Firestore-compatible calls, Neon account/profile/recovery APIs, and the Worker-based Drive client. It has not been deployed or browser-tested against live services.
- `legacy-import.html`: separate owner-only upload page for the signed relational import preview.
- `Code-Neon.gs`: Google Apps Script Drive bridge. It authenticates requests using a server-side script property, supports resumable 1MB upload chunks and ranged downloads, and verifies that files belong to the requested workshop folder.
- `package.json` and `wrangler.toml`: Worker deployment metadata and pinned dependencies.

## Database migrations

Apply the existing base schema and migrations only to the designated Neon test branch, after confirming the target is empty and taking a fresh backup:

1. Existing base schema from the repository.
2. `database/002-organization-state.sql`.
3. `database/schema-v2.sql`.
4. `database/migrations/010_account_login_names.sql` – case-insensitive login names and password-change timestamp.
5. `database/migrations/011_subaccounts_email_nullable.sql` – username-only subaccounts and optional phone.
6. `database/migrations/012_zero_value_transactions.sql` – preserves valid zero-value income rows.
7. `database/migrations/013_cross_identity_uniqueness.sql` – prevents collisions between owner emails and subaccount login names.
8. `database/migrations/014_zero_value_exchanges.sql` – permits zero-value legacy exchange entries.
9. `database/migrations/015_legacy_document_store.sql` – tenant-scoped Firestore-compatible document store and one-time import guard.
10. `database/migrations/016_drive_bridge_registry.sql` – server-side resumable Drive sessions and workshop-bound file registry.
11. `database/migrations/017_auth_recovery_codes.sql` – hashed one-time recovery codes and hashed-identifier attempt throttling.

## Legacy export preflight

The sanitized import preview validates:

- 9 active workshops and 1 deleted workshop.
- 190 movements: 46 income, 133 expense, 11 currency exchanges.
- 2 zero-value income movements and 2 zero-value currency exchanges, retained with their original IDs.
- 3 subaccounts; credentials were redacted and must be reset/recreated. No old passwords are imported.
- 1 workshop teacher ledger and 1 external ledger containing 4 items.
- No transaction photos and no `workshops_files_store` collection/file blobs in the supplied export. Those files cannot be claimed as migrated from this export.
- No duplicate transaction IDs in the movement set.

Exchange movements map to `cash_transfers`, not `financial_transactions`.

## Member API

- `GET /api/orgs/{organizationId}/members`
- `POST /api/orgs/{organizationId}/members`
- `PATCH /api/orgs/{organizationId}/members/{memberId}`
- `DELETE /api/orgs/{organizationId}/members/{memberId}` (soft-disable membership)

All routes require a bearer session and organization membership. Only owners can create/manage managers. Managers can manage regular users only. Passwords are never returned. New account passwords must be at least 12 characters.

## Drive bridge setup (not yet live)

- Deploy `Code-Neon.gs` as an Apps Script Web App.
- Add Script Property `BRIDGE_SECRET`.
- In Cloudflare Worker settings, add `DRIVE_BRIDGE_URL` as a variable and `DRIVE_BRIDGE_SECRET` as a secret with the same value as the Apps Script property.
- Do not put either secret in HTML, GitHub, or a public file.
- The existing Drive account and folder contents must be tested; the Firestore export supplied here contains no file index/blob collection.

## Local checks

Run from this folder:

```sh
node --check worker-index.js
node --check neon-client.js
cp Code-Neon.gs /tmp/Code-Neon.js && node --check /tmp/Code-Neon.js
for f in *.check.mjs; do node "$f"; done
```

These are static checks and mocked runtime tests. They are not live Neon, Cloudflare, Apps Script, browser, or real multi-user tests.

## Not yet complete

The integration is still **not ready for production cutover**. Live migrations, Worker deployment, Apps Script setup, legacy import, real Drive tests, and full regression tests remain outstanding. Do not replace the published site or upload this as the final production version yet.
