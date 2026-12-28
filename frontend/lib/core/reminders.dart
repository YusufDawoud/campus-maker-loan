import 'package:flutter/foundation.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:timezone/data/latest.dart' as tz_data;
import 'package:timezone/timezone.dart' as tz;

class ReminderService {
  static final FlutterLocalNotificationsPlugin _plugin =
      FlutterLocalNotificationsPlugin();

  static Future<void> cancelAll() async {
    if (!kIsWeb) await _plugin.cancelAll();
  }

  static Future<void> initialize() async {
    if (kIsWeb) return;
    tz_data.initializeTimeZones();
    await _plugin.initialize(
      const InitializationSettings(
        android: AndroidInitializationSettings('@mipmap/ic_launcher'),
        iOS: DarwinInitializationSettings(),
      ),
    );
    final android = _plugin
        .resolvePlatformSpecificImplementation<
          AndroidFlutterLocalNotificationsPlugin
        >();
    await android?.requestNotificationsPermission();
    await android?.requestExactAlarmsPermission();
    final ios = _plugin
        .resolvePlatformSpecificImplementation<
          IOSFlutterLocalNotificationsPlugin
        >();
    await ios?.requestPermissions(alert: true, badge: true, sound: true);
  }

  static Future<void> scheduleForLoan({
    required String loanId,
    required String itemName,
    required DateTime startsAt,
    required DateTime endsAt,
    String ownerLabel = 'Your',
  }) async {
    if (kIsWeb) return;
    final baseId = _stableId(loanId) * 2;
    await _schedule(
      id: baseId,
      title: 'Equipment pickup in one hour',
      body: '$ownerLabel $itemName loan is scheduled to begin in one hour.',
      eventAt: startsAt,
    );
    await _schedule(
      id: baseId + 1,
      title: 'Equipment return due in one hour',
      body: '$ownerLabel $itemName loan is due back in one hour.',
      eventAt: endsAt,
    );
  }

  static Future<void> cancelForLoan(String loanId) async {
    if (kIsWeb) return;
    final baseId = _stableId(loanId) * 2;
    await _plugin.cancel(baseId);
    await _plugin.cancel(baseId + 1);
  }

  static int _stableId(String value) {
    var hash = 0x811c9dc5;
    for (final codeUnit in value.codeUnits) {
      hash = ((hash ^ codeUnit) * 0x01000193) & 0x3fffffff;
    }
    return hash;
  }

  static Future<void> _schedule({
    required int id,
    required String title,
    required String body,
    required DateTime eventAt,
  }) async {
    final reminderAt = eventAt.subtract(const Duration(hours: 1));
    if (!reminderAt.isAfter(DateTime.now())) return;
    final android = _plugin
        .resolvePlatformSpecificImplementation<
          AndroidFlutterLocalNotificationsPlugin
        >();
    final exact = await android?.canScheduleExactNotifications() ?? false;
    await _plugin.zonedSchedule(
      id,
      title,
      body,
      tz.TZDateTime.from(reminderAt, tz.local),
      const NotificationDetails(
        android: AndroidNotificationDetails(
          'loan_reminders',
          'Loan reminders',
          channelDescription: 'One-hour equipment pickup and return reminders',
          importance: Importance.high,
          priority: Priority.high,
        ),
        iOS: DarwinNotificationDetails(),
      ),
      androidScheduleMode: exact
          ? AndroidScheduleMode.exactAllowWhileIdle
          : AndroidScheduleMode.inexactAllowWhileIdle,
      uiLocalNotificationDateInterpretation:
          UILocalNotificationDateInterpretation.absoluteTime,
    );
  }
}
