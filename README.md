# Warshat – accounting system

This repository contains the workshop accounting UI, Neon-backed Cloudflare Worker API, the legacy data import screen, and the optional Google Drive bridge.

## Read first

- `DEPLOYMENT-README.md` – deployment and test sequence.
- `FREE-PLAN-LIMITS.md` – free-tier quotas, suspension behavior, and backup risks.
- `HTML-NEON-MIGRATION-AUDIT.md` – current integration status and remaining regression tests.
- `ACCOUNT-MANAGEMENT-STAGE.md` – database migrations, import mapping, and security details.

## Data privacy

Do not commit the raw Firestore export or import-preview JSON files to a public repository. Keep those files locally with the offline backup; `legacy-import.html` lets the owner select the preview from the local computer.

## Important status

The current integration is a local/test candidate. Do not replace the published site or apply migrations to the production database until live Neon, Cloudflare, Apps Script, and full accounting regression tests pass.
