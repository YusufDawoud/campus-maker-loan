# Verification

## Online deployment update

The project has been uploaded to GitHub and deployed to Render at
https://campus-maker-loan-api.onrender.com/api. The health endpoint reports the
database connected. Four sample accounts, four equipment items and four lab bays
were verified directly in Atlas. Borrower, attendant and admin sign-ins and session
restoration through `/me` passed against the live API, with all test sessions logged
out afterward. Borrower availability, attendant inventory and the admin directory
each returned four equipment items. Flutter now defaults to this URL and passes
static analysis. No physical phone was connected for UI or notification testing.

The original pre-deployment verification record below is retained for context;
GitHub upload, hosting and database seeding are now complete.

Checked on December 28, 2026.

## Passed

- `backend`: `npm test` — 7 scheduling and demo-route tests.
- `backend`: `npm run test:mongo` — 9 tests against actual Express routes and an
  isolated MongoDB 7.0.14 replica set. No Atlas data is used or modified.
- `frontend`: `flutter analyze --no-pub` — no issues.
- `frontend`: `flutter test --no-pub` — 2 tests: loan display states and preserving
  multiple availability windows in the equipment editor.
- `frontend`: JavaScript web compilation — successful. Mobile notification delivery
  is not covered by this build.

The MongoDB suite verifies borrower overlap, adjacent windows, personalized
availability, parallel stock and shared-bay reservations, same-borrower races across
equipment, stock-edit/booking races, protected stock/capacity/window/movement edits,
role and ownership authorization, overdue checkout visibility, checkout timing,
admin station filters and analytics, CAPTCHA enforcement/reuse, OTP account creation,
24-hour JWT lifetime and revoked sessions. The full registration/login test replaces
only the email transport; real email delivery remains a deployment check.

The official MongoDB test executable is cached locally under the ignored
`backend/.test-mongodb/` directory. The test runner automatically uses it on this
computer. A fresh checkout downloads the test binary or uses `MONGOMS_SYSTEM_BINARY`.

## Still required

- Create/connect GitHub and hosting accounts; configure Atlas and private email
  settings; publish the API. No deployed URL or GitHub repository was created.
- Send a real verification email with the selected provider.
- Finish the Android build after Gradle dependencies download. The online build
  stalled; an offline diagnostic confirmed missing AGP 9.1.0, Kotlin plugin 2.4.0,
  bundletool and related artifacts. No new Android APK was produced or verified.
- Run on a physical phone and verify secure session restoration, notification
  permissions, one-hour alerts for both roles, and reminder restoration after reboot.
- For attendants, open/refresh loans after remote bookings to schedule local alerts.

Use the main README for setup, commands, routes, schemas and the demonstration
checklist. The project is prepared for online deployment; it is not deployed yet.
