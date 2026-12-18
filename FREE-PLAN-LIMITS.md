# Free-tier limits and continuity risks

These are the published limits checked on 18 December 2026. Free plans are not a service-level guarantee; providers can change quotas or availability. Keep independent backups and do not treat any provider's restore window as your only backup.

## Neon Free

- $0/month.
- 1 GB PostgreSQL storage per project; 20 GB total across the account.
- 100 compute-unit hours per project each month.
- 5 GB public network transfer per project each month.
- Compute automatically scales to zero after 5 minutes of inactivity and resumes on the next query.
- Instant restore history is up to 6 hours (up to 1 GB of change history); it is not a replacement for a separate backup.
- If compute-hours or network transfer are exhausted, compute is suspended until the next billing period or an upgrade. If storage is full, writes that increase storage fail; Neon states that Free-plan overages are not billed automatically.

## Cloudflare Workers Free

- $0/month.
- 100,000 incoming Worker requests per day across the account's Worker scripts.
- 10 milliseconds of CPU time per invocation.
- Exceeding the free allowance can cause requests to be limited/interrupted until the quota resets. Keep Worker handlers bounded and batch database/Drive calls.

## Google Apps Script + personal Google Drive

- Consumer Apps Script accounts have 20,000 URL Fetch calls per day.
- Each Apps Script execution is limited to 6 minutes.
- URL Fetch request and response sizes are limited to 50 MB per call.
- A personal Google account has up to 15 GB shared among Drive, Gmail, and Photos. If the account is full, Drive uploads stop. Google says content may be deleted if the account remains over quota for 2 years.
- The bridge uses 1 MB upload chunks, but total Drive capacity remains the account's shared 15 GB and Apps Script quotas still apply.

## What this means for this app

- Accounting records and metadata stay in Neon; large attachments use the user's Google Drive account through Apps Script.
- Neon Free is the hard limit for database rows and metadata: 1 GB/project and 5 GB/month outbound transfer.
- Cloudflare Free is the request/CPU limit for the API: 100k requests/day and 10 ms CPU/request.
- Drive is the attachment-capacity limit: 15 GB shared with the same Google account's Gmail and Photos.
- The free tiers do not guarantee permanent availability, and access from the user's actual network/region must be tested before production use.
- Keep the comprehensive ZIP backup offline and create periodic database exports. The Neon 6-hour restore history is too short to be the only backup.

## Official references

- Neon Free limits: https://github.com/neondatabase/website/blob/main/content/faqs/free-plan-limits-and-quotas.md
- Cloudflare Workers pricing/limits: https://developers.cloudflare.com/workers/platform/pricing/
- Apps Script quotas: https://developers.google.com/apps-script/guides/services/quotas
- Google Drive storage policy: https://support.google.com/drive/answer/6374270
