import 'dart:async';

import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../core/api.dart';
import '../../core/reminders.dart';
import '../../models/loan.dart';
import '../../widgets/shared.dart';

class BorrowerHome extends StatefulWidget {
  const BorrowerHome({super.key, required this.user, required this.onSignOut});
  final Map<String, dynamic> user;
  final Future<void> Function() onSignOut;

  @override
  State<BorrowerHome> createState() => _BorrowerHomeState();
}

class _BorrowerHomeState extends State<BorrowerHome> {
  int _tab = 0;
  String? _error;
  final _loansKey = GlobalKey<_BorrowerLoansScreenState>();

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text(
            'Campus Maker Loan',
            style: TextStyle(fontWeight: FontWeight.w800),
          ),
          Text(
            'Hi, ${widget.user['name']}',
            style: const TextStyle(fontSize: 13, fontWeight: FontWeight.normal),
          ),
        ],
      ),
      actions: [
        IconButton(
          onPressed: widget.onSignOut,
          tooltip: 'Sign out',
          icon: const Icon(Icons.logout),
        ),
      ],
    ),
    body: Column(
      children: [
        if (_error != null) _errorBanner(_error!),
        Expanded(
          child: IndexedStack(
            index: _tab,
            children: [
              ExploreScreen(onError: (value) => setState(() => _error = value)),
              BorrowerLoansScreen(
                key: _loansKey,
                onError: (value) => setState(() => _error = value),
              ),
            ],
          ),
        ),
      ],
    ),
    bottomNavigationBar: NavigationBar(
      selectedIndex: _tab,
      onDestinationSelected: (value) => setState(() {
        _tab = value;
        _error = null;
        if (value == 1) unawaited(_loansKey.currentState?._load());
      }),
      destinations: const [
        NavigationDestination(
          icon: Icon(Icons.search),
          label: 'Find equipment',
        ),
        NavigationDestination(icon: Icon(Icons.event_note), label: 'My loans'),
      ],
    ),
  );

  Widget _errorBanner(String message) => Material(
    color: const Color(0xFFFFE7E7),
    child: Padding(
      padding: const EdgeInsets.all(12),
      child: Row(
        children: [
          const Icon(Icons.error_outline, color: Colors.red),
          const SizedBox(width: 8),
          Expanded(
            child: Text(message, style: const TextStyle(color: Colors.red)),
          ),
          IconButton(
            onPressed: () => setState(() => _error = null),
            icon: const Icon(Icons.close, size: 18),
          ),
        ],
      ),
    ),
  );
}

class ExploreScreen extends StatefulWidget {
  const ExploreScreen({super.key, required this.onError});
  final ValueChanged<String?> onError;

  @override
  State<ExploreScreen> createState() => _ExploreScreenState();
}

class _ExploreScreenState extends State<ExploreScreen> {
  final _lab = TextEditingController();
  late DateTime _start;
  late DateTime _end;
  String? _category;
  List<Map<String, dynamic>> _items = [];
  bool _loading = false;

  @override
  void initState() {
    super.initState();
    final now = DateTime.now();
    _start = DateTime(now.year, now.month, now.day + 1, 10);
    _end = _start.add(const Duration(hours: 2));
    _search();
  }

  @override
  void dispose() {
    _lab.dispose();
    super.dispose();
  }

  Future<void> _search() async {
    setState(() => _loading = true);
    try {
      final response = await Api.get(
        '/equipment/availability',
        query: {
          'startsAt': _start.toUtc().toIso8601String(),
          'endsAt': _end.toUtc().toIso8601String(),
          ...?(_category == null
              ? null
              : <String, String>{'category': _category!}),
          if (_lab.text.trim().isNotEmpty) 'labName': _lab.text.trim(),
        },
      );
      if (mounted) {
        widget.onError(null);
        setState(
          () => _items = (response['items'] as List)
              .map((item) => Map<String, dynamic>.from(item as Map))
              .toList(),
        );
      }
    } on ApiException catch (error) {
      widget.onError(error.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _requestLoan(Map<String, dynamic> item) async {
    try {
      final response = await Api.post('/borrower/loans', {
        'equipmentId': item['_id'],
        'startsAt': _start.toUtc().toIso8601String(),
        'endsAt': _end.toUtc().toIso8601String(),
      });
      final loan = Map<String, dynamic>.from(response['loan'] as Map);
      await ReminderService.scheduleForLoan(
        loanId: loan['_id'] as String,
        itemName: item['name'] as String? ?? 'equipment',
        startsAt: DateTime.parse(loan['startsAt'] as String),
        endsAt: DateTime.parse(loan['endsAt'] as String),
      );
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text(
            'Loan reserved. Pickup and return reminders are enabled.',
          ),
        ),
      );
      await _search();
    } on ApiException catch (error) {
      widget.onError(error.message);
    }
  }

  @override
  Widget build(BuildContext context) => RefreshIndicator(
    onRefresh: _search,
    child: ListView(
      padding: const EdgeInsets.fromLTRB(18, 10, 18, 28),
      children: [
        Text(
          'Build something great.',
          style: Theme.of(context).textTheme.headlineSmall
              ?.copyWith(fontWeight: FontWeight.w800),
        ),
        const SizedBox(height: 6),
        const Text(
          'Choose your lab and time window to see what is ready to borrow.',
          style: TextStyle(color: Colors.blueGrey),
        ),
        const SizedBox(height: 20),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                TextFormField(
                  decoration: const InputDecoration(
                    labelText: 'Category (optional)',
                    hintText: 'Electronics, Robotics, Fabrication, Media...',
                  ),
                  onChanged: (value) =>
                      _category = value.trim().isEmpty ? null : value.trim(),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: _lab,
                  decoration: const InputDecoration(
                    labelText: 'Lab (optional)',
                    prefixIcon: Icon(Icons.science_outlined),
                  ),
                  onSubmitted: (_) => _search(),
                ),
                const SizedBox(height: 12),
                DateTimeRangeFields(
                  startsAt: _start,
                  endsAt: _end,
                  onChanged: (range) => setState(() {
                    _start = range.start;
                    _end = range.end;
                  }),
                ),
                const SizedBox(height: 14),
                SizedBox(
                  width: double.infinity,
                  child: FilledButton.icon(
                    onPressed: _loading ? null : _search,
                    icon: const Icon(Icons.search),
                    label: const Text('Find available equipment'),
                  ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 14),
        if (_loading)
          const Padding(
            padding: EdgeInsets.all(32),
            child: Center(child: CircularProgressIndicator()),
          )
        else if (_items.isEmpty)
          const EmptyState(
            message: 'No equipment is available for this time window. Try another lab or time.',
          )
        else
          ..._items.map(
            (item) =>
                _EquipmentCard(item: item, onRequest: () => _requestLoan(item)),
          ),
      ],
    ),
  );
}

class _EquipmentCard extends StatelessWidget {
  const _EquipmentCard({required this.item, required this.onRequest});
  final Map<String, dynamic> item;
  final VoidCallback onRequest;

  @override
  Widget build(BuildContext context) => Card(
    margin: const EdgeInsets.only(bottom: 12),
    child: Padding(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                padding: const EdgeInsets.all(11),
                decoration: BoxDecoration(
                  color: const Color(0xFFE3F4F3),
                  borderRadius: BorderRadius.circular(13),
                ),
                child: const Icon(
                  Icons.handyman_outlined,
                  color: Color(0xFF167D8D),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      item['name'] as String? ?? 'Equipment',
                      style: const TextStyle(
                        fontWeight: FontWeight.w800,
                        fontSize: 17,
                      ),
                    ),
                    Text(
                      '${item['category']} · ${item['labName']}',
                      style: const TextStyle(color: Colors.blueGrey),
                    ),
                  ],
                ),
              ),
              Text(
                '${item['remainingUnits']} left',
                style: const TextStyle(
                  fontWeight: FontWeight.w700,
                  color: Color(0xFF167D8D),
                ),
              ),
            ],
          ),
          if ((item['description'] as String? ?? '').isNotEmpty) ...[
            const SizedBox(height: 12),
            Text(item['description'] as String),
          ],
          const SizedBox(height: 10),
          Text(
            'Station / bay: ${item['bayName']}',
            style: const TextStyle(fontSize: 13, color: Colors.blueGrey),
          ),
          const SizedBox(height: 12),
          SizedBox(
            width: double.infinity,
            child: FilledButton(
              onPressed: onRequest,
              child: const Text('Request this item'),
            ),
          ),
        ],
      ),
    ),
  );
}

class BorrowerLoansScreen extends StatefulWidget {
  const BorrowerLoansScreen({super.key, required this.onError});
  final ValueChanged<String?> onError;

  @override
  State<BorrowerLoansScreen> createState() => _BorrowerLoansScreenState();
}

class _BorrowerLoansScreenState extends State<BorrowerLoansScreen> {
  List<Loan> _loans = [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final response = await Api.get('/borrower/loans');
      final loans = (response['loans'] as List)
          .map((loan) => Loan.fromJson(Map<String, dynamic>.from(loan as Map)))
          .toList();
      for (final loan in loans) {
        if (loan.status == 'completed') {
          await ReminderService.cancelForLoan(loan.id);
        } else {
          await ReminderService.scheduleForLoan(
            loanId: loan.id,
            itemName: loan.equipment['name'] as String? ?? 'equipment',
            startsAt: loan.startsAt,
            endsAt: loan.endsAt,
          );
        }
      }
      if (mounted) {
        widget.onError(null);
        setState(() => _loans = loans);
      }
    } on ApiException catch (error) {
      widget.onError(error.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) => RefreshIndicator(
    onRefresh: _load,
    child: ListView(
      padding: const EdgeInsets.all(18),
      children: [
        Text(
          'My loans',
          style: Theme.of(context).textTheme.headlineSmall
              ?.copyWith(fontWeight: FontWeight.w800),
        ),
        const SizedBox(height: 6),
        const Text(
          'Upcoming reservations, current checkouts, and your return history.',
          style: TextStyle(color: Colors.blueGrey),
        ),
        const SizedBox(height: 18),
        if (_loading)
          const Padding(
            padding: EdgeInsets.all(30),
            child: Center(child: CircularProgressIndicator()),
          )
        else if (_loans.isEmpty)
          const EmptyState(
            message: 'Your loan list is empty. Explore equipment to make your first reservation.',
            icon: Icons.event_available,
          )
        else
          ..._loans.map((loan) => _LoanCard(loan: loan)),
      ],
    ),
  );
}

class _LoanCard extends StatelessWidget {
  const _LoanCard({required this.loan});
  final Loan loan;

  @override
  Widget build(BuildContext context) {
    final date = DateFormat('EEE, MMM d · h:mm a');
    final color = loan.status == 'completed'
        ? Colors.blueGrey
        : const Color(0xFF167D8D);
    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    loan.equipment['name'] as String? ?? 'Equipment',
                    style: const TextStyle(
                      fontWeight: FontWeight.w800,
                      fontSize: 16,
                    ),
                  ),
                ),
                Chip(
                  label: Text(loan.displayStatus),
                  backgroundColor: color.withValues(alpha: 0.12),
                  side: BorderSide.none,
                ),
              ],
            ),
            Text(
              '${loan.equipment['labName']} · ${loan.equipment['bayName']}',
              style: const TextStyle(color: Colors.blueGrey),
            ),
            const SizedBox(height: 12),
            Text('Pickup   ${date.format(loan.startsAt.toLocal())}'),
            const SizedBox(height: 4),
            Text('Return   ${date.format(loan.endsAt.toLocal())}'),
            if (loan.status != 'completed')
              const Padding(
                padding: EdgeInsets.only(top: 10),
                child: Text(
                  'Pickup and return reminders are scheduled on this device.',
                  style: TextStyle(fontSize: 12, color: Colors.blueGrey),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
