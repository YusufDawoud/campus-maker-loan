# Campus Lab Equipment & Maker-Space Loan System

CSCI 410 Project 2: Flutter mobile app + Node.js/Express API + MongoDB Atlas.
The instructor-approved Node.js substitution is used. The supplied PDF originally
specifies PHP/MySQL; this implementation follows your explicit MongoDB/Mongoose request.
Confirm the replacement for the PDF's SQL-file submission with your instructor.
Online hosting and an actual-phone demonstration are still required.

## Simple architecture

`frontend/lib/screens/` contains one folder per role: `borrower`, `attendant`, and
`admin`, plus `auth`. Shared HTTP, secure token storage and reminders are under
`frontend/lib/core/`. There is one API `baseUrl` in `core/api.dart`.

`backend/src/` contains Express routes, Mongoose models, authentication middleware,
loan conflict middleware, and small scheduling/email/CAPTCHA services. Categories
and lab names are editable strings; availability windows are embedded in equipment.
There are no microservices or background queue requirements.

## Run the submitted app in Chrome

The backend and Atlas database are already online. From the `frontend` directory:

```sh
flutter pub get
flutter run -d chrome
```

Sign in as `student@example.edu`, `attendant@example.edu`, or `admin@example.edu`
using the corresponding seed password supplied privately by the project owner.
Complete the CAPTCHA on the login screen. No backend startup or database seeding
is needed to use this deployed instance. Chrome does not deliver mobile reminders.
See `VERIFICATION.md` for completed checks and the remaining mobile verification.

## MongoDB collections and schemas

| Collection | Main fields |
| --- | --- |
| users | name, unique email, passwordHash, role (borrower/attendant/admin) |
| equipment | name, description/specs, category, labName, bayName, attendant reference, stock, windows[{startsAt, endsAt}] |
| labbays | unique labName + bayName pair, capacity |
| loans | borrower/equipment/attendant references, startsAt, endsAt, status (upcoming/active/completed) |
| verificationchallenges | email, hashed OTP, pending account details, attempt count, expiration |
| captchachallenges | hashed answer, expiration |
| revokedtokens | hashed JWT, expiration |

Users are created only after email verification; the seed script deliberately
creates demonstration accounts. Passwords are hashed with bcrypt. Expiring records
have TTL indexes, with expiration also checked during authentication.

Each request reserves **one unit**. Windows use `[start, end)`: 10:00-11:00 and
11:00-12:00 do not overlap. A loan must fit wholly inside one availability window.
Peak simultaneous occupancy, rather than the total number of intersecting bookings,
is used for stock and shared-bay capacity. MongoDB transactions update scheduling
versions on the borrower, item and bay so simultaneous requests cannot overbook.
Inventory edits use the same guards and protect reservations and active checkouts.
Use an Atlas replica set; standalone MongoDB cannot run these transactions.

Bookings reserve their scheduled intervals. Overdue checkouts remain visible until
returned; they do not automatically extend the reserved interval. Attendants should
resolve late returns before handing out equipment. Checkout is allowed only during
the booked interval. Return is explicitly recorded by the managing attendant.

## Express routes

All paths below start with `/api`. Protected requests use `Authorization: Bearer <JWT>`.

| Method and path | Access | Purpose |
| --- | --- | --- |
| GET /health | Public | Database health |
| GET /auth/captcha | Public | Short-lived math CAPTCHA |
| POST /auth/register | Public + CAPTCHA | Send verification email; no user created yet |
| POST /auth/verify-email | Public | Consume OTP, create account, issue 24-hour JWT |
| POST /auth/login | Public + CAPTCHA | Sign in |
| POST /auth/logout | Signed in | Revoke session |
| GET /me | Signed in | Restore session |
| GET /equipment/availability | Signed in | Filter by startsAt, endsAt, optional category/labName; exclude borrower conflicts |
| GET /borrower/loans | Borrower | Own upcoming/active/returned loans |
| POST /borrower/loans | Borrower | Reserve equipmentId for startsAt/endsAt |
| GET /attendant/equipment | Attendant | Owned inventory with bay capacity |
| POST /attendant/equipment | Attendant | Register item and bay |
| PUT /attendant/equipment/:id | Owner attendant | Edit specs, stock, category, lab/bay, windows |
| PUT /attendant/bays/:id/capacity | Managing attendant | Change capacity safely |
| GET /attendant/loans | Attendant | Managed unreturned loans, including overdue |
| PATCH /attendant/loans/:id/status | Owner attendant | upcoming -> active -> completed |
| GET /admin/directory | Admin | All attendants and equipment, stock and windows |
| GET /admin/loans | Admin | Full history; optional from/to pickup dates, category, labName, bayName |
| GET /admin/analytics | Admin | Top borrowers and equipment for fl_chart |

Equipment create/update body:

```json
{
  "name": "Digital Oscilloscope",
  "description": "Two channels, 100 MHz",
  "category": "Electronics",
  "labName": "Engineering Lab",
  "bayName": "E-01",
  "stock": 4,
  "bayCapacity": 8,
  "windows": [
    {"startsAt": "2027-01-01T08:00:00Z", "endsAt": "2027-02-01T18:00:00Z"}
  ]
}
```

Adjust example dates to the future. Empty windows temporarily close an item to new
loans; conflicting edits return HTTP 409. Invalid inputs return 400, unauthenticated
requests 401, and unauthorized roles 403.

## Backend first

1. Install Node.js 20.19+ and copy `backend/.env.example` to `backend/.env`.
2. Set `DATABASE_MODE=mongo`, your Atlas `MONGO_URI`, distinct random `JWT_SECRET`,
   `CAPTCHA_SECRET`, `EMAIL_OTP_SECRET`, and email settings. Never commit `.env`.
3. For SMTP use `EMAIL_PROVIDER=smtp` and Nodemailer `EMAIL_HOST`, `EMAIL_PORT`,
   `EMAIL_SECURE`, `EMAIL_USER`, `EMAIL_PASSWORD`, `EMAIL_FROM`.
   For HTTPS delivery use `EMAIL_PROVIDER=resend`, `EMAIL_API_KEY`, `EMAIL_FROM`.
   Use a sender verified with your email provider.
4. From `backend`: `npm ci`, `npm test`, `npm run test:mongo`.
5. Set the three `SEED_*_PASSWORD` values, then run `npm run seed`.
6. Run `npm start` to check the API during development. The submitted demonstration
   must use the hosted API and Atlas database.

Seed accounts: `student@example.edu`, `student2@example.edu`,
`attendant@example.edu`, `admin@example.edu`. Both students use
`SEED_BORROWER_PASSWORD`; the other roles use the corresponding environment values.
Four equipment categories are seeded. Seeding does not erase inventory or loans,
though re-running it resets sample account passwords.

`npm test` runs fast scheduling and demo API tests. `npm run test:mongo` runs the
actual production routers against an isolated temporary MongoDB replica set,
including parallel reservation requests, stock/bay/window edits, authorization,
verification and logout. Its first run downloads a MongoDB binary and needs internet.
It never connects to or clears your Atlas database. Set `MONGOMS_SYSTEM_BINARY` if
you already have a compatible mongod executable.

## Online deployment

The source is hosted at https://github.com/YusufDawoud/campus-maker-loan.
The deployed API is https://campus-maker-loan-api.onrender.com/api.
Its health check and all three sample-role sign-ins have been verified. Flutter
uses this API by default; `API_BASE_URL` can still override it for development.

1. Create a GitHub repository and upload this source, excluding `.env`, generated
   files and dependency folders according to `.gitignore`.
2. Create a MongoDB Atlas cluster, database user and network access rules. Keep its
   connection URI in your host's secret environment settings. Allow the API host's
   documented outbound addresses.
3. In Render, connect the GitHub repository as a Blueprint using `render.yaml`.
   It selects MongoDB mode and generates signing secrets. Enter `MONGO_URI`,
   `EMAIL_API_KEY`, verified `EMAIL_FROM`, and seed passwords privately.
4. The included free-service configuration uses Resend over HTTPS. Render Free
   blocks SMTP ports 25/465/587, so Nodemailer on port 587 will not work there.
   See [Render email restrictions](https://render.com/docs/free) and
   [Resend sending API](https://resend.com/docs/api-reference/emails/send-email).
5. Seed Atlas from your computer with `npm run seed` and the same database URI;
   do not depend on an interactive shell being available on the hosting plan.
6. Confirm `https://YOUR-HOST/api/health` returns 200 and `database: connected`.
   Register a real email, verify delivery, and run the phone workflow below.

## Flutter and physical phone

From `frontend`:

```sh
flutter pub get
flutter analyze
flutter test
flutter run --dart-define=API_BASE_URL=https://YOUR-HOST/api
```

For an installable Android classroom build:

```sh
flutter build apk --release --dart-define=API_BASE_URL=https://YOUR-HOST/api
```

The APK appears at `frontend/build/app/outputs/flutter-apk/app-release.apk`.
Release currently uses the development signing key, suitable for a classroom device
installation; configure your own signing key for app-store publication.

JWTs are stored with flutter_secure_storage. Restarting the app restores a valid
24-hour session. A temporary connection failure retains the saved token and offers
Retry. Explicit logout clears tokens and device reminders.

Borrowers and attendants schedule local notifications one hour before pickup and
return when their loans are loaded/refreshed. Open/refresh the attendant panel after
students book: local notifications cannot discover remote bookings while the app
is closed. Grant notification and exact-alarm permissions on Android. If exact
alarms are denied, the OS may delay reminders. Android reboot receivers are included.
Web previews do not deliver these mobile notifications. Test actual delivery on a
physical phone, including after restarting it. Refreshing the borrower panel cancels
reminders for returned loans.

## Demonstration checklist

- Register with CAPTCHA, receive email OTP, then verify; an unverified account cannot log in.
- Log in, close/reopen the app, then explicitly log out.
- Borrower: filter equipment, inspect specs/bay/remaining count, reserve and view loans.
- Attempt a same-student overlap, exhausted stock, and exhausted shared-bay capacity; expect 409.
- Attendant: add/edit multiple windows; reject overlapping windows or stock/capacity reductions that invalidate bookings.
- During the booked window, check out, then mark returned; verify borrower return history.
- Admin: directory, full history, lab and station filters, Top Borrowers and Top Equipment charts.
- On borrower and attendant phones, load a loan beginning slightly over one hour from now and observe its reminder.
- Submit your GitHub URL, hosted API URL, and the instructor-agreed database schema deliverable.

Existing optional MySQL and in-memory demo files are preserved from the workspace.
They are development-only, are rejected in production, and are not the submission
architecture. For this project follow the MongoDB setup above.
