# Campus Maker Loan mobile client

This Flutter app contains separate borrower, lab attendant, and administrator workflows. The API URL is centralized in `lib/core/api.dart` as `baseUrl`.

## Run

From this directory:

```powershell
flutter pub get
flutter run --dart-define=API_BASE_URL=http://10.0.2.2:3000/api
```

For a physical phone or release build, point `API_BASE_URL` to the deployed HTTPS API, for example:

```powershell
flutter build apk --release --dart-define=API_BASE_URL=https://your-api.example.com/api
```

Sessions use `flutter_secure_storage`. The client schedules local pickup and return reminders from loan timestamps; notification permission must be granted on the device.
