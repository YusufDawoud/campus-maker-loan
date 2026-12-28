import 'package:campus_maker_loan/screens/attendant/attendant_home.dart';
import 'package:campus_maker_loan/widgets/shared.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  testWidgets('equipment editor retains every existing availability window', (
    tester,
  ) async {
    final now = DateTime.now();
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: EquipmentFormDialog(
            item: {
              '_id': 'item',
              'name': 'Scope',
              'category': 'Electronics',
              'labName': 'Lab',
              'bayName': 'E1',
              'stock': 2,
              'bayCapacity': 3,
              'windows': [
                {
                  'startsAt': now.toIso8601String(),
                  'endsAt': now.add(const Duration(hours: 2)).toIso8601String(),
                },
                {
                  'startsAt': now
                      .add(const Duration(days: 1))
                      .toIso8601String(),
                  'endsAt': now.add(const Duration(days: 2)).toIso8601String(),
                },
              ],
            },
          ),
        ),
      ),
    );
    expect(find.byType(DateTimeRangeFields), findsNWidgets(2));
    expect(find.text('Remove window 2'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}
