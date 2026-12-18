# Accounting UI → Neon / Cloudflare migration audit

## Local implementation status

The local `index-fixed.html` has now been switched to the Neon browser client for:

- Login by owner email or account login name.
- Bearer-session restore/logout and selected-organization persistence (no password or recovery code is stored in browser storage).
- Firestore-compatible accounting requests routed through the Cloudflare Worker with `Authorization` and `X-Organization-ID` headers.
- Account creation, editing, and soft-disable through the Neon member API.
- Own-profile and password changes through `/api/auth/profile`.
- Current-password confirmation through `/api/auth/verify`.
- One-time recovery-code creation and password recovery through `/api/auth/recovery-code` and `/api/auth/recover`.
- Drive file operations through `/api/drive`; the old browser-to-Apps-Script Firebase-token flow has been replaced by the server bridge client.

The local Worker also contains the tenant-scoped Firestore compatibility bridge, legacy import route, account-management routes, Drive proxy, and account recovery routes. `Code-Neon.gs` is the matching Apps Script bridge. The UI and Worker have not been deployed from these local files.

## Important remaining work before cutover

1. **Live database and Worker verification**
   - Apply migrations 010–017 to the designated Neon test branch, in the documented order.
   - Deploy the Worker to the test Worker/environment and configure `DATABASE_URL`, `BOOTSTRAP_SECRET`, `DRIVE_BRIDGE_URL`, and `DRIVE_BRIDGE_SECRET` correctly.
   - Deploy `Code-Neon.gs`, set its `BRIDGE_SECRET` Script Property to the same secret, and verify ping/upload/download/delete with a real test file.
   - Verify login, session restore, profile changes, recovery, account permissions, and audit records against Neon.

2. **Legacy data import**
   - Use the sanitized relational preview and owner-only import page only after confirming the target organization is empty and a fresh backup exists.
   - The supplied Firestore export does not contain the `workshops_files_store` collection or actual file blobs. Existing Drive files therefore cannot be claimed as imported from that export; the Drive index/file discovery path must be checked against the real Google Drive account.

3. **Full accounting regression**
   - Test workshop creation/edit/disable/delete, cashboxes, USD/SYP transfers, income/expenses, zero-value rows, teachers/kiyal ledgers, reports, PDF/Excel, trash retention, audit log, file manager, mobile menus, and multi-user workshop/file permissions.
   - Confirm the existing PDF/Excel layouts and image exclusions remain intact.

4. **Deployment cutover**
   - Keep `main` and the currently published GitHub Pages site unchanged until all live checks pass.
   - The local files are not yet a production-ready replacement. No production deployment or live Neon migration has been performed by this development step.

## Security notes

- Browser session storage contains only the opaque session token, organization selection, and active workshop selection; it never stores a password or recovery code.
- Account passwords and recovery codes are hashed in PostgreSQL with `pgcrypto` bcrypt.
- Recovery codes are one-time, expire after 180 days, and repeated failed attempts are throttled.
- Existing Drive file IDs are checked against their workshop folder before they are registered or served; the Worker does not blindly trust file IDs copied into a client-side index.
- Drive resumable session URLs remain in Neon and are not returned to the browser.
