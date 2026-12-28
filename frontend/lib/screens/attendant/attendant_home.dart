import 'dart:async';

import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../core/api.dart';
import '../../core/reminders.dart';
import '../../models/loan.dart';
import '../../widgets/shared.dart';

class AttendantHome extends StatefulWidget {
  const AttendantHome({super.key, required this.user, required this.onSignOut});
  final Map<String, dynamic> user;
  final Future<void> Function() onSignOut;

  @override
  State<AttendantHome> createState() => _AttendantHomeState();
}

class _AttendantHomeState extends State<AttendantHome> {
  int _tab = 0;
  String? _error;
  final _inventoryKey = GlobalKey<_AttendantInventoryState>();
  final _loansKey = GlobalKey<_AttendantLoansState>();

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text(
            'Attendant workspace',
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
              AttendantInventory(
                key: _inventoryKey,
                onError: (message) => setState(() => _error = message),
              ),
              AttendantLoans(
                key: _loansKey,
                onError: (message) => setState(() => _error = message),
              ),
            ],
          ),
        ),
      ],
    ),
    floatingActionButton: _tab == 0
        ? FloatingActionButton.extended(
            onPressed: () async {
              final saved = await showDialog<bool>(
                context: context,
                builder: (_) => const EquipmentFormDialog(),
              );
              if (saved == true) _inventoryKey.currentState?._load();
            },
            icon: const Icon(Icons.add),
            label: const Text('Add equipment'),
          )
        : null,
    bottomNavigationBar: NavigationBar(
      selectedIndex: _tab,
      onDestinationSelected: (index) => setState(() {
        _tab = index;
        _error = null;
        if (index == 1) unawaited(_loansKey.currentState?._load());
      }),
      destinations: const [
        NavigationDestination(
          icon: Icon(Icons.inventory_2_outlined),
          label: 'Inventory',
        ),
        NavigationDestination(
          icon: Icon(Icons.pending_actions),
          label: 'Loans',
        ),
      ],
    ),
  );
}

class AttendantInventory extends StatefulWidget {
  const AttendantInventory({super.key, required this.onError});
  final ValueChanged<String?> onError;

  @override
  State<AttendantInventory> createState() => _AttendantInventoryState();
}

class _AttendantInventoryState extends State<AttendantInventory> {
  List<Map<String, dynamic>> _items = [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final response = await Api.get('/attendant/equipment');
      if (mounted) {
        setState(
          () => _items = (response['equipment'] as List)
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

  Future<void> _edit(Map<String, dynamic> item) async {
    final saved = await showDialog<bool>(
      context: context,
      builder: (_) => EquipmentFormDialog(item: item),
    );
    if (saved == true) _load();
  }

  @override
  Widget build(BuildContext context) => RefreshIndicator(
    onRefresh: _load,
    child: ListView(
      padding: const EdgeInsets.fromLTRB(18, 10, 18, 96),
      children: [
        Text(
          'Managed equipment',
          style: Theme.of(context).textTheme.headlineSmall
              ?.copyWith(fontWeight: FontWeight.w800),
        ),
        const SizedBox(height: 6),
        const Text(
          'Keep inventory and availability windows current.',
          style: TextStyle(color: Colors.blueGrey),
        ),
        const SizedBox(height: 18),
        if (_loading)
          const Padding(
            padding: EdgeInsets.all(30),
            child: Center(child: CircularProgressIndicator()),
          )
        else if (_items.isEmpty)
          const EmptyState(
            message: 'No equipment yet. Add the first item to your inventory.',
            icon: Icons.inventory_2_outlined,
          )
        else
          ..._items.map(
            (item) => Card(
              margin: const EdgeInsets.only(bottom: 12),
              child: ListTile(
                contentPadding: const EdgeInsets.symmetric(
                  horizontal: 16,
                  vertical: 8,
                ),
                leading: const CircleAvatar(
                  child: Icon(Icons.handyman_outlined),
                ),
                title: Text(
                  item['name'] as String? ?? '',
                  style: const TextStyle(fontWeight: FontWeight.w700),
                ),
                subtitle: Text(
                  '${item['category']} · ${item['labName']} / ${item['bayName']}\nStock ${item['stock']} · Bay capacity ${item['bayCapacity']}',
                ),
                isThreeLine: true,
                trailing: IconButton(
                  icon: const Icon(Icons.edit_outlined),
                  onPressed: () => _edit(item),
                ),
              ),
            ),
          ),
      ],
    ),
  );
}

class EquipmentFormDialog extends StatefulWidget {
  const EquipmentFormDialog({super.key, this.item});
  final Map<String, dynamic>? item;

  @override
  State<EquipmentFormDialog> createState() => _EquipmentFormDialogState();
}

class _EquipmentFormDialogState extends State<EquipmentFormDialog> {
  final _formKey = GlobalKey<FormState>();
  late final _name = TextEditingController(
    text: widget.item?['name'] as String? ?? '',
  );
  late final _description = TextEditingController(
    text: widget.item?['description'] as String? ?? '',
  );
  late final _category = TextEditingController(
    text: widget.item?['category'] as String? ?? '',
  );
  late final _lab = TextEditingController(
    text: widget.item?['labName'] as String? ?? '',
  );
  late final _bay = TextEditingController(
    text: widget.item?['bayName'] as String? ?? '',
  );
  late final _stock = TextEditingController(
    text: '${widget.item?['stock'] ?? 1}',
  );
  late final _capacity = TextEditingController(
    text: '${widget.item?['bayCapacity'] ?? 1}',
  );
  late final List<DateTimeRange> _windows =
      (widget.item?['windows'] as List? ?? []).map((window) {
        final data = window as Map;
        return DateTimeRange(
          start: DateTime.parse(data['startsAt'] as String).toLocal(),
          end: DateTime.parse(data['endsAt'] as String).toLocal(),
        );
      }).toList();
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    if (widget.item == null) _addWindow();
  }

  void _addWindow() {
    final start = _windows.isEmpty ? DateTime.now() : _windows.last.end;
    _windows.add(
      DateTimeRange(start: start, end: start.add(const Duration(days: 1))),
    );
  }

  @override
  void dispose() {
    _name.dispose();
    _description.dispose();
    _category.dispose();
    _lab.dispose();
    _bay.dispose();
    _stock.dispose();
    _capacity.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (!_formKey.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final payload = {
        'name': _name.text.trim(),
        'description': _description.text.trim(),
        'category': _category.text.trim(),
        'labName': _lab.text.trim(),
        'bayName': _bay.text.trim(),
        'stock': int.parse(_stock.text),
        'bayCapacity': int.parse(_capacity.text),
        'windows': _windows
            .map(
              (window) => {
                'startsAt': window.start.toUtc().toIso8601String(),
                'endsAt': window.end.toUtc().toIso8601String(),
              },
            )
            .toList(),
      };
      final itemId = widget.item?['_id'] as String?;
      if (itemId == null) {
        await Api.post('/attendant/equipment', payload);
      } else {
        await Api.put('/attendant/equipment/$itemId', payload);
      }
      if (mounted) {
        Navigator.pop(context, true);
      }
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } on FormatException {
      if (mounted) {
        setState(() => _error = 'Stock and capacity must be whole numbers.');
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(widget.item == null ? 'Register equipment' : 'Edit equipment'),
    content: SizedBox(
      width: 480,
      child: Form(
        key: _formKey,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              _field(_name, 'Item name'),
              _field(
                _description,
                'Specifications / description',
                required: false,
                maxLines: 2,
              ),
              _field(_category, 'Category (Electronics, Robotics…)'),
              _field(_lab, 'Lab name'),
              _field(_bay, 'Station / bay'),
              Row(
                children: [
                  Expanded(child: _field(_stock, 'Total stock', numeric: true)),
                  const SizedBox(width: 10),
                  Expanded(
                    child: _field(_capacity, 'Bay capacity', numeric: true),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              const Align(
                alignment: Alignment.centerLeft,
                child: Text(
                  'Loanable time windows',
                  style: TextStyle(fontWeight: FontWeight.w700),
                ),
              ),
              const SizedBox(height: 8),
              for (var index = 0; index < _windows.length; index++) ...[
                DateTimeRangeFields(
                  startsAt: _windows[index].start,
                  endsAt: _windows[index].end,
                  onChanged: (range) => setState(() => _windows[index] = range),
                ),
                TextButton.icon(
                  onPressed: _busy
                      ? null
                      : () => setState(() => _windows.removeAt(index)),
                  icon: const Icon(Icons.remove_circle_outline),
                  label: Text('Remove window ${index + 1}'),
                ),
              ],
              TextButton.icon(
                onPressed: _busy ? null : () => setState(_addWindow),
                icon: const Icon(Icons.add),
                label: const Text('Add time window'),
              ),
              if (_error != null)
                Padding(
                  padding: const EdgeInsets.only(top: 10),
                  child: Text(
                    _error!,
                    style: const TextStyle(color: Colors.red),
                  ),
                ),
            ],
          ),
        ),
      ),
    ),
    actions: [
      TextButton(
        onPressed: _busy ? null : () => Navigator.pop(context),
        child: const Text('Cancel'),
      ),
      FilledButton(
        onPressed: _busy ? null : _save,
        child: _busy
            ? const SizedBox(
                width: 18,
                height: 18,
                child: CircularProgressIndicator(strokeWidth: 2),
              )
            : const Text('Save'),
      ),
    ],
  );

  Widget _field(
    TextEditingController controller,
    String label, {
    bool required = true,
    bool numeric = false,
    int maxLines = 1,
  }) => Padding(
    padding: const EdgeInsets.only(bottom: 10),
    child: TextFormField(
      controller: controller,
      keyboardType: numeric ? TextInputType.number : TextInputType.text,
      maxLines: maxLines,
      decoration: InputDecoration(labelText: label),
      validator: (value) {
        if (required && (value == null || value.trim().isEmpty)) {
          return 'Required';
        }
        if (numeric && (int.tryParse(value ?? '') ?? 0) < 1) {
          return 'Enter a positive number';
        }
        return null;
      },
    ),
  );
}

class AttendantLoans extends StatefulWidget {
  const AttendantLoans({super.key, required this.onError});
  final ValueChanged<String?> onError;

  @override
  State<AttendantLoans> createState() => _AttendantLoansState();
}

class _AttendantLoansState extends State<AttendantLoans> {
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
      final response = await Api.get('/attendant/loans');
      final loans = (response['loans'] as List)
          .map((loan) => Loan.fromJson(Map<String, dynamic>.from(loan as Map)))
          .toList();
      for (final loan in loans) {
        final borrower = loan.borrower?['name'] as String? ?? 'Student';
        await ReminderService.scheduleForLoan(
          loanId: loan.id,
          itemName: loan.equipment['name'] as String? ?? 'equipment',
          startsAt: loan.startsAt,
          endsAt: loan.endsAt,
          ownerLabel: "$borrower's",
        );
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

  Future<void> _update(Loan loan, String status) async {
    try {
      await Api.patch('/attendant/loans/${loan.id}/status', {'status': status});
      if (status == 'completed') await ReminderService.cancelForLoan(loan.id);
      await _load();
    } on ApiException catch (error) {
      widget.onError(error.message);
    }
  }

  @override
  Widget build(BuildContext context) => RefreshIndicator(
    onRefresh: _load,
    child: ListView(
      padding: const EdgeInsets.all(18),
      children: [
        Text(
          'Upcoming & checked out',
          style: Theme.of(context).textTheme.headlineSmall
              ?.copyWith(fontWeight: FontWeight.w800),
        ),
        const SizedBox(height: 6),
        const Text(
          'Track managed equipment and keep borrowers on schedule.',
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
            message: 'No upcoming or checked-out loans for your equipment.',
            icon: Icons.pending_actions,
          )
        else
          ..._loans.map((loan) {
            final borrower = loan.borrower?['name'] as String? ?? 'Student';
            final active = loan.status == 'active';
            final timeFormat = DateFormat('EEE, MMM d · h:mm a');
            return Card(
              margin: const EdgeInsets.only(bottom: 12),
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      loan.equipment['name'] as String? ?? 'Equipment',
                      style: const TextStyle(
                        fontWeight: FontWeight.w800,
                        fontSize: 16,
                      ),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      '$borrower · ${loan.equipment['labName']} / ${loan.equipment['bayName']}',
                      style: const TextStyle(color: Colors.blueGrey),
                    ),
                    const SizedBox(height: 12),
                    Text(
                      'Pickup   ${timeFormat.format(loan.startsAt.toLocal())}',
                    ),
                    Text(
                      'Return   ${timeFormat.format(loan.endsAt.toLocal())}',
                    ),
                    const SizedBox(height: 12),
                    Align(
                      alignment: Alignment.centerRight,
                      child: FilledButton.tonalIcon(
                        onPressed: () =>
                            _update(loan, active ? 'completed' : 'active'),
                        icon: Icon(
                          active ? Icons.assignment_return : Icons.inventory,
                        ),
                        label: Text(active ? 'Mark returned' : 'Check out'),
                      ),
                    ),
                  ],
                ),
              ),
            );
          }),
      ],
    ),
  );
}
