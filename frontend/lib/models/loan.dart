class Loan {
  const Loan({
    required this.id,
    required this.startsAt,
    required this.endsAt,
    required this.status,
    required this.equipment,
    this.borrower,
  });

  final String id;
  final DateTime startsAt;
  final DateTime endsAt;
  final String status;
  final Map<String, dynamic> equipment;
  final Map<String, dynamic>? borrower;

  factory Loan.fromJson(Map<String, dynamic> json) => Loan(
    id: json['_id'] as String? ?? json['id'] as String,
    startsAt: DateTime.parse(json['startsAt'] as String),
    endsAt: DateTime.parse(json['endsAt'] as String),
    status: json['status'] as String,
    equipment: Map<String, dynamic>.from(json['equipment'] as Map),
    borrower: json['borrower'] is Map
        ? Map<String, dynamic>.from(json['borrower'] as Map)
        : null,
  );

  String get displayStatus {
    if (status == 'completed') return 'Returned';
    final now = DateTime.now();
    if (startsAt.isAfter(now)) return 'Upcoming';
    if (endsAt.isAfter(now)) return 'Active';
    return 'Past due';
  }
}
