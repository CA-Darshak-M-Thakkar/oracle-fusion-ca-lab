# Vercel access gate (batch codes)

- `gate/` - public pages only: sign-in, one-time registration form, tutor admin page. No lab screens.
- `api/` - Vercel functions. `api/lab.js` serves the lab bundle (`private/lab`, built by `npm run build:vercel`) only to a signed-in admin or approved student. The bundle is never in the public output.
- `access/OracleLabAccess.gs` - Apps Script bound to the private "Oracle Lab Access" sheet (Students, Codes, Login Log). Called only by the Vercel server with a shared secret.
- `npm run test:gate` - end-to-end tests (Google keys and the Apps Script runtime are mocked; everything else is real).

Vercel env vars: GOOGLE_CLIENT_ID, ADMIN_EMAILS, SESSION_SECRET, APPS_SCRIPT_URL, APPS_SCRIPT_SECRET, SHEET_URL.
Batch codes and student data live only in the Google Sheet, never in this repo.
The GitHub Pages build (`npm run build`) is unchanged.

## Redeploy the Apps Script (same URL)

A merge does not update the script in the tutor's Google account. After a change to `access/OracleLabAccess.gs`:

1. Open the Oracle Lab Access sheet, then Extensions, then Apps Script.
2. Select all of the old code, delete it, paste the whole file, and Save.
3. Deploy, then Manage deployments.
4. On the existing Web app row, click the pencil. Do not create a new deployment.
5. Version: New version. Description: what changed. Execute as: Me. Who has access: Anyone.
6. Deploy. The URL ending in `/exec` stays the same, so Vercel is left as it is.

Until that new version is deployed, the admin page says "Update the Apps Script first" instead of deleting anything.
