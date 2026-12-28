import 'package:campus_maker_loan/models/loan.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  Loan loanWith({
    required DateTime startsAt,
    required DateTime endsAt,
    String status = 'upcoming',
  }) => Loan(
    id: 'loan-1',
    startsAt: startsAt,
    endsAt: endsAt,
    status: status,
    equipment: const {'name': 'Oscilloscope'},
  );

  test(
    'loan display state distinguishes upcoming, active, returned, and past due',
    () {
      final now = DateTime.now();
      expect(
        loanWith(
          startsAt: now.add(const Duration(hours: 1)),
          endsAt: now.add(const Duration(hours: 2)),
        ).displayStatus,
        'Upcoming',
      );
      expect(
        loanWith(
          startsAt: now.subtract(const Duration(minutes: 5)),
          endsAt: now.add(const Duration(hours: 1)),
        ).displayStatus,
        'Active',
      );
      expect(
        loanWith(
          startsAt: now.subtract(const Duration(hours: 2)),
          endsAt: now.subtract(const Duration(hours: 1)),
        ).displayStatus,
        'Past due',
      );
      expect(
        loanWith(startsAt: now, endsAt: now, status: 'completed').displayStatus,
        'Returned',
      );
    },
  );
}
