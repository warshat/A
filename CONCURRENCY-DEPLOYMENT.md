# Warshat document concurrency update

This update adds atomic optimistic concurrency to the existing Firestore-compatible Neon document bridge. It does not move accounting data or change the accounting data model.

## Required deployment order

1. In the Neon SQL Editor, run `database/migrations/019_legacy_document_revisions.sql` once. It is safe to run again.
2. Replace the repository-root `worker-index.js` and `index.html` with the versions in this package.
3. Add `database/migrations/019_legacy_document_revisions.sql` to the repository at the same path.
4. Deploy the Cloudflare Worker after the migration succeeds, then allow GitHub Pages to publish the updated `index.html`.

Do not deploy the Worker before applying migration 019: the updated Worker reads the new `revision` column.

## Expected behavior

- Every accounting document read returns a revision token.
- Updates and deletes succeed only if the document still has the revision last read by that browser.
- A stale save returns HTTP 409 rather than silently replacing another user's newer document.
- A browser receiving a conflict pauses further background overwrites and preserves its current in-memory edits until the user saves a copy and reloads.
- New documents use create-only semantics, so two simultaneous creations with the same ID cannot overwrite each other.

This is per-document concurrency protection, not a multi-document database transaction. If a large save spans multiple workshop documents and one later document conflicts, earlier successful document writes may already have committed; no stale document is silently overwritten.

## Verification

The package includes a static contract test at `tests/concurrency-contract.test.js`. Syntax checks and the contract tests should pass before deployment. A live two-session test is still required after deployment.
