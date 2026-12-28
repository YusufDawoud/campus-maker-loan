import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

class DateTimeRangeFields extends StatefulWidget {
  const DateTimeRangeFields({
    super.key,
    required this.startsAt,
    required this.endsAt,
    required this.onChanged,
  });

  final DateTime startsAt;
  final DateTime endsAt;
  final ValueChanged<DateTimeRange> onChanged;

  @override
  State<DateTimeRangeFields> createState() => _DateTimeRangeFieldsState();
}

class _DateTimeRangeFieldsState extends State<DateTimeRangeFields> {
  late DateTime _start = widget.startsAt;
  late DateTime _end = widget.endsAt;
  final _format = DateFormat('EEE, MMM d · h:mm a');

  @override
  void didUpdateWidget(covariant DateTimeRangeFields oldWidget) {
    super.didUpdateWidget(oldWidget);
    _start = widget.startsAt;
    _end = widget.endsAt;
  }

  Future<DateTime?> _choose(DateTime value) async {
    final date = await showDatePicker(
      context: context,
      initialDate: value,
      firstDate: DateTime.now().subtract(const Duration(days: 365)),
      lastDate: DateTime.now().add(const Duration(days: 365)),
    );
    if (date == null || !mounted) return null;
    final time = await showTimePicker(
      context: context,
      initialTime: TimeOfDay.fromDateTime(value),
    );
    if (time == null) return null;
    return DateTime(date.year, date.month, date.day, time.hour, time.minute);
  }

  Future<void> _selectStart() async {
    final value = await _choose(_start);
    if (value == null || !mounted) return;
    setState(() {
      _start = value;
      if (!_end.isAfter(_start)) _end = _start.add(const Duration(hours: 1));
    });
    widget.onChanged(DateTimeRange(start: _start, end: _end));
  }

  Future<void> _selectEnd() async {
    final value = await _choose(_end);
    if (value == null || !mounted) return;
    if (!value.isAfter(_start)) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Return must be after pickup.')),
      );
      return;
    }
    setState(() => _end = value);
    widget.onChanged(DateTimeRange(start: _start, end: _end));
  }

  @override
  Widget build(BuildContext context) => Row(
    children: [
      Expanded(child: _dateButton('Pickup', _start, _selectStart, Icons.login)),
      const SizedBox(width: 10),
      Expanded(child: _dateButton('Return', _end, _selectEnd, Icons.logout)),
    ],
  );

  Widget _dateButton(
    String title,
    DateTime value,
    VoidCallback onTap,
    IconData icon,
  ) => OutlinedButton(
    onPressed: onTap,
    style: OutlinedButton.styleFrom(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 12),
      alignment: Alignment.centerLeft,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
    ),
    child: Row(
      children: [
        Icon(icon, size: 17),
        const SizedBox(width: 7),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(title, style: const TextStyle(fontSize: 11)),
              Text(
                _format.format(value),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ],
          ),
        ),
      ],
    ),
  );
}

class EmptyState extends StatelessWidget {
  const EmptyState({
    super.key,
    required this.message,
    this.icon = Icons.inbox_outlined,
  });
  final String message;
  final IconData icon;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 42, horizontal: 24),
    child: Center(
      child: Column(
        children: [
          Icon(icon, size: 42, color: Colors.blueGrey.shade300),
          const SizedBox(height: 12),
          Text(
            message,
            textAlign: TextAlign.center,
            style: TextStyle(color: Colors.blueGrey.shade600),
          ),
        ],
      ),
    ),
  );
}
