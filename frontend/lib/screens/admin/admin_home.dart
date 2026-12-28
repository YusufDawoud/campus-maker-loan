import 'package:fl_chart/fl_chart.dart';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../core/api.dart';
import '../../widgets/shared.dart';

class AdminHome extends StatefulWidget {
  const AdminHome({super.key, required this.user, required this.onSignOut});
  final Map<String, dynamic> user;
  final Future<void> Function() onSignOut;

  @override
  State<AdminHome> createState() => _AdminHomeState();
}

class _AdminHomeState extends State<AdminHome> {
  int _tab = 0;
  String? _error;

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text(
            'Administration',
            style: TextStyle(fontWeight: FontWeight.w800),
          ),
          Text(
            widget.user['name'] as String? ?? '',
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
        if (_error != null && _error!.isNotEmpty)
          Material(
            color: const Color(0xFFFFE7E7),
            child: ListTile(
              leading: const Icon(Icons.error_outline, color: Colors.red),
              title: Text(_error!, style: const TextStyle(color: Colors.red)),
              trailing: IconButton(
                onPressed: () => setState(() => _error = null),
                icon: const Icon(Icons.close),
              ),
            ),
          ),
        Expanded(
          child: IndexedStack(
            index: _tab,
            children: [
              AdminOverview(
                onError: (message) => setState(() => _error = message),
              ),
              AdminDirectory(
                onError: (message) => setState(() => _error = message),
              ),
              AdminLoanHistory(
                onError: (message) => setState(() => _error = message),
              ),
            ],
          ),
        ),
      ],
    ),
    bottomNavigationBar: NavigationBar(
      selectedIndex: _tab,
      onDestinationSelected: (index) => setState(() {
        _tab = index;
        _error = null;
      }),
      destinations: const [
        NavigationDestination(icon: Icon(Icons.bar_chart), label: 'Analytics'),
        NavigationDestination(
          icon: Icon(Icons.people_outline),
          label: 'Directory',
        ),
        NavigationDestination(icon: Icon(Icons.history), label: 'Loan history'),
      ],
    ),
  );
}

class AdminOverview extends StatefulWidget {
  const AdminOverview({super.key, required this.onError});
  final ValueChanged<String?> onError;

  @override
  State<AdminOverview> createState() => _AdminOverviewState();
}

class _AdminOverviewState extends State<AdminOverview> {
  List<Map<String, dynamic>> _borrowers = [];
  List<Map<String, dynamic>> _equipment = [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final result = await Api.get('/admin/analytics');
      if (mounted) {
        setState(() {
          _borrowers = (result['topBorrowers'] as List)
              .map((item) => Map<String, dynamic>.from(item as Map))
              .toList();
          _equipment = (result['topEquipment'] as List)
              .map((item) => Map<String, dynamic>.from(item as Map))
              .toList();
        });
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
          'Usage analytics',
          style: Theme.of(context).textTheme.headlineSmall
              ?.copyWith(fontWeight: FontWeight.w800),
        ),
        const SizedBox(height: 6),
        const Text(
          'A live snapshot of campus borrowing activity.',
          style: TextStyle(color: Colors.blueGrey),
        ),
        const SizedBox(height: 18),
        if (_loading)
          const Padding(
            padding: EdgeInsets.all(36),
            child: Center(child: CircularProgressIndicator()),
          )
        else ...[
          _ChartCard(
            title: 'Top borrowers',
            subtitle: 'Ranked by total recorded loans',
            values: _borrowers,
            labelKey: 'name',
          ),
          _ChartCard(
            title: 'Most borrowed equipment',
            subtitle: 'Items with the highest loan count',
            values: _equipment,
            labelKey: 'name',
          ),
        ],
      ],
    ),
  );
}

class _ChartCard extends StatelessWidget {
  const _ChartCard({
    required this.title,
    required this.subtitle,
    required this.values,
    required this.labelKey,
  });

  final String title;
  final String subtitle;
  final List<Map<String, dynamic>> values;
  final String labelKey;

  @override
  Widget build(BuildContext context) {
    if (values.isEmpty) {
      return Card(
        margin: const EdgeInsets.only(bottom: 14),
        child: Padding(
          padding: const EdgeInsets.all(18),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                title,
                style: const TextStyle(
                  fontWeight: FontWeight.w800,
                  fontSize: 18,
                ),
              ),
              const SizedBox(height: 4),
              Text(subtitle, style: const TextStyle(color: Colors.blueGrey)),
              const EmptyState(
                message: 'No loan activity yet.',
                icon: Icons.bar_chart,
              ),
            ],
          ),
        ),
      );
    }
    final maxCount = values
        .map((row) => (row['loanCount'] as num).toDouble())
        .reduce((a, b) => a > b ? a : b);
    return Card(
      margin: const EdgeInsets.only(bottom: 14),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 18, 16, 14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              title,
              style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 18),
            ),
            const SizedBox(height: 4),
            Text(subtitle, style: const TextStyle(color: Colors.blueGrey)),
            const SizedBox(height: 18),
            SizedBox(
              height: 210,
              child: BarChart(
                BarChartData(
                  maxY: maxCount + 1,
                  gridData: const FlGridData(show: false),
                  borderData: FlBorderData(show: false),
                  barTouchData: BarTouchData(
                    touchTooltipData: BarTouchTooltipData(
                      getTooltipItem: (group, groupIndex, rod, rodIndex) =>
                          BarTooltipItem(
                            '${values[group.x][labelKey]}\n${rod.toY.toInt()} loans',
                            const TextStyle(
                              color: Colors.white,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                    ),
                  ),
                  titlesData: FlTitlesData(
                    topTitles: const AxisTitles(
                      sideTitles: SideTitles(showTitles: false),
                    ),
                    rightTitles: const AxisTitles(
                      sideTitles: SideTitles(showTitles: false),
                    ),
                    leftTitles: const AxisTitles(
                      sideTitles: SideTitles(
                        showTitles: true,
                        reservedSize: 30,
                      ),
                    ),
                    bottomTitles: AxisTitles(
                      sideTitles: SideTitles(
                        showTitles: true,
                        reservedSize: 34,
                        getTitlesWidget: (value, meta) {
                          final index = value.toInt();
                          if (index < 0 || index >= values.length) {
                            return const SizedBox.shrink();
                          }
                          final label =
                              values[index][labelKey] as String? ?? '';
                          return Padding(
                            padding: const EdgeInsets.only(top: 8),
                            child: Text(
                              label.length > 8
                                  ? '${label.substring(0, 7)}…'
                                  : label,
                              style: const TextStyle(fontSize: 10),
                            ),
                          );
                        },
                      ),
                    ),
                  ),
                  barGroups: [
                    for (var index = 0; index < values.length; index++)
                      BarChartGroupData(
                        x: index,
                        barRods: [
                          BarChartRodData(
                            toY: (values[index]['loanCount'] as num).toDouble(),
                            width: 22,
                            color: index == 0
                                ? const Color(0xFF167D8D)
                                : const Color(0xFF71B8B5),
                            borderRadius: BorderRadius.circular(5),
                          ),
                        ],
                      ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 8),
            ...values
                .take(5)
                .toList()
                .asMap()
                .entries
                .map(
                  (entry) => Padding(
                    padding: const EdgeInsets.symmetric(vertical: 4),
                    child: Row(
                      children: [
                        SizedBox(
                          width: 24,
                          child: Text(
                            '${entry.key + 1}.',
                            style: const TextStyle(color: Colors.blueGrey),
                          ),
                        ),
                        Expanded(
                          child: Text(entry.value[labelKey] as String? ?? ''),
                        ),
                        Text(
                          '${entry.value['loanCount']} loans',
                          style: const TextStyle(fontWeight: FontWeight.w700),
                        ),
                      ],
                    ),
                  ),
                ),
          ],
        ),
      ),
    );
  }
}

class AdminDirectory extends StatefulWidget {
  const AdminDirectory({super.key, required this.onError});
  final ValueChanged<String?> onError;

  @override
  State<AdminDirectory> createState() => _AdminDirectoryState();
}

class _AdminDirectoryState extends State<AdminDirectory> {
  List<Map<String, dynamic>> _attendants = [];
  List<Map<String, dynamic>> _equipment = [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final result = await Api.get('/admin/directory');
      if (mounted) {
        setState(() {
          _attendants = (result['attendants'] as List)
              .map((row) => Map<String, dynamic>.from(row as Map))
              .toList();
          _equipment = (result['equipment'] as List)
              .map((row) => Map<String, dynamic>.from(row as Map))
              .toList();
        });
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
          'Campus directory',
          style: Theme.of(context).textTheme.headlineSmall
              ?.copyWith(fontWeight: FontWeight.w800),
        ),
        const SizedBox(height: 6),
        const Text(
          'Attendants and registered inventory across all labs.',
          style: TextStyle(color: Colors.blueGrey),
        ),
        const SizedBox(height: 16),
        if (_loading)
          const Padding(
            padding: EdgeInsets.all(30),
            child: Center(child: CircularProgressIndicator()),
          )
        else ...[
          Text(
            'Lab attendants (${_attendants.length})',
            style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
          ),
          const SizedBox(height: 8),
          ..._attendants.map(
            (person) => Card(
              margin: const EdgeInsets.only(bottom: 8),
              child: ListTile(
                leading: const CircleAvatar(
                  child: Icon(Icons.science_outlined),
                ),
                title: Text(person['name'] as String? ?? ''),
                subtitle: Text(person['email'] as String? ?? ''),
              ),
            ),
          ),
          const SizedBox(height: 18),
          Text(
            'Equipment (${_equipment.length})',
            style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
          ),
          const SizedBox(height: 8),
          ..._equipment.map((item) {
            final windows = (item['windows'] as List? ?? [])
                .map((window) {
                  final map = Map<String, dynamic>.from(window as Map);
                  return '${DateFormat('MMM d').format(DateTime.parse(map['startsAt'] as String).toLocal())} – ${DateFormat('MMM d').format(DateTime.parse(map['endsAt'] as String).toLocal())}';
                })
                .join(', ');
            final attendant = item['attendant'] is Map
                ? Map<String, dynamic>.from(item['attendant'] as Map)
                : <String, dynamic>{};
            return Card(
              margin: const EdgeInsets.only(bottom: 8),
              child: ListTile(
                leading: const CircleAvatar(
                  child: Icon(Icons.handyman_outlined),
                ),
                title: Text(
                  item['name'] as String? ?? '',
                  style: const TextStyle(fontWeight: FontWeight.w700),
                ),
                subtitle: Text(
                  '${item['category']} · ${item['labName']} / ${item['bayName']}\nStock ${item['stock']} · ${attendant['name'] ?? 'Unassigned'}\n${windows.isEmpty ? 'No availability windows' : windows}',
                ),
                isThreeLine: true,
              ),
            );
          }),
        ],
      ],
    ),
  );
}

class AdminLoanHistory extends StatefulWidget {
  const AdminLoanHistory({super.key, required this.onError});
  final ValueChanged<String?> onError;

  @override
  State<AdminLoanHistory> createState() => _AdminLoanHistoryState();
}

class _AdminLoanHistoryState extends State<AdminLoanHistory> {
  final _lab = TextEditingController();
  final _bay = TextEditingController();
  bool _filterDates = false;
  late DateTime _from;
  late DateTime _to;
  String? _category;
  List<Map<String, dynamic>> _loans = [];
  bool _loading = false;

  @override
  void initState() {
    super.initState();
    final now = DateTime.now();
    _from = DateTime(now.year, now.month, now.day);
    _to = now.add(const Duration(days: 30));
    _load();
  }

  @override
  void dispose() {
    _lab.dispose();
    _bay.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final response = await Api.get(
        '/admin/loans',
        query: {
          if (_filterDates) 'from': _from.toUtc().toIso8601String(),
          if (_filterDates) 'to': _to.toUtc().toIso8601String(),
          ...?(_category == null
              ? null
              : <String, String>{'category': _category!}),
          if (_lab.text.trim().isNotEmpty) 'labName': _lab.text.trim(),
          if (_bay.text.trim().isNotEmpty) 'bayName': _bay.text.trim(),
        },
      );
      if (mounted) {
        setState(
          () => _loans = (response['loans'] as List)
              .map((row) => Map<String, dynamic>.from(row as Map))
              .toList(),
        );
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
          'Loan ledger',
          style: Theme.of(context).textTheme.headlineSmall
              ?.copyWith(fontWeight: FontWeight.w800),
        ),
        const SizedBox(height: 6),
        const Text(
          'Filter historical, active, and upcoming loans by date and station.',
          style: TextStyle(color: Colors.blueGrey),
        ),
        const SizedBox(height: 16),
        TextFormField(
          decoration: const InputDecoration(
            labelText: 'Category (optional)',
            hintText: 'Electronics, Robotics, Fabrication, Media...',
          ),
          onChanged: (value) =>
              _category = value.trim().isEmpty ? null : value.trim(),
        ),
        const SizedBox(height: 10),
        TextField(
          controller: _lab,
          decoration: const InputDecoration(labelText: 'Lab'),
        ),
        const SizedBox(height: 10),
        TextField(
          controller: _bay,
          decoration: const InputDecoration(labelText: 'Station / bay'),
        ),
        SwitchListTile(
          title: const Text('Filter by pickup date'),
          value: _filterDates,
          onChanged: (value) => setState(() => _filterDates = value),
        ),
        if (_filterDates)
          DateTimeRangeFields(
            startsAt: _from,
            endsAt: _to,
            onChanged: (range) {
              _from = range.start;
              _to = range.end;
            },
          ),
        const SizedBox(height: 10),
        FilledButton.icon(
          onPressed: _loading ? null : _load,
          icon: const Icon(Icons.filter_alt),
          label: const Text('Apply filters'),
        ),
        const SizedBox(height: 12),
        if (_loading)
          const Padding(
            padding: EdgeInsets.all(28),
            child: Center(child: CircularProgressIndicator()),
          )
        else if (_loans.isEmpty)
          const EmptyState(
            message: 'No loans match these filters.',
            icon: Icons.history,
          )
        else
          ..._loans.map((loan) {
            final equipment = Map<String, dynamic>.from(
              loan['equipment'] as Map,
            );
            final borrower = Map<String, dynamic>.from(loan['borrower'] as Map);
            final startsAt = DateTime.parse(loan['startsAt'] as String)
                .toLocal();
            final endsAt = DateTime.parse(loan['endsAt'] as String).toLocal();
            return Card(
              margin: const EdgeInsets.only(bottom: 10),
              child: ListTile(
                title: Text(
                  equipment['name'] as String? ?? '',
                  style: const TextStyle(fontWeight: FontWeight.w700),
                ),
                subtitle: Text(
                  '${borrower['name']} · ${equipment['category']}\n${equipment['labName']} / ${equipment['bayName']}\n${DateFormat('MMM d, h:mm a').format(startsAt)} – ${DateFormat('MMM d, h:mm a').format(endsAt)}',
                ),
                isThreeLine: true,
                trailing: Text(
                  (loan['status'] as String? ?? '').toUpperCase(),
                  style: const TextStyle(
                    fontSize: 10,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ),
            );
          }),
      ],
    ),
  );
}
