import 'package:flutter/material.dart';

import 'core/api.dart';
import 'core/reminders.dart';
import 'screens/auth/auth_screen.dart';
import 'screens/admin/admin_home.dart';
import 'screens/attendant/attendant_home.dart';
import 'screens/borrower/borrower_home.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await ReminderService.initialize();
  runApp(const CampusMakerLoanApp());
}

class CampusMakerLoanApp extends StatelessWidget {
  const CampusMakerLoanApp({super.key});

  @override
  Widget build(BuildContext context) {
    const navy = Color(0xFF102A43);
    return MaterialApp(
      title: 'Campus Maker Loan',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(
          seedColor: const Color(0xFF167D8D),
          primary: const Color(0xFF167D8D),
          surface: const Color(0xFFF7F9FC),
        ),
        scaffoldBackgroundColor: const Color(0xFFF7F9FC),
        appBarTheme: const AppBarTheme(
          backgroundColor: Color(0xFFF7F9FC),
          foregroundColor: navy,
          centerTitle: false,
          elevation: 0,
        ),
        cardTheme: CardThemeData(
          color: Colors.white,
          elevation: 0,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(18),
            side: const BorderSide(color: Color(0xFFE6ECF2)),
          ),
        ),
        inputDecorationTheme: InputDecorationTheme(
          filled: true,
          fillColor: Colors.white,
          border: OutlineInputBorder(
            borderRadius: BorderRadius.circular(12),
            borderSide: const BorderSide(color: Color(0xFFD8E1EA)),
          ),
          enabledBorder: OutlineInputBorder(
            borderRadius: BorderRadius.circular(12),
            borderSide: const BorderSide(color: Color(0xFFD8E1EA)),
          ),
        ),
        useMaterial3: true,
      ),
      home: const SessionGate(),
    );
  }
}

class SessionGate extends StatefulWidget {
  const SessionGate({super.key});

  @override
  State<SessionGate> createState() => _SessionGateState();
}

class _SessionGateState extends State<SessionGate> {
  Map<String, dynamic>? _user;
  bool _loading = true;
  String? _sessionError;

  @override
  void initState() {
    super.initState();
    _restoreSession();
  }

  Future<void> _restoreSession() async {
    setState(() {
      _loading = true;
      _sessionError = null;
    });
    try {
      final token = await Api.token;
      if (token != null) {
        final response = await Api.get('/me');
        _user = Map<String, dynamic>.from(response['user'] as Map);
      }
    } on ApiException catch (error) {
      if (error.statusCode == 401) {
        await Api.clearToken();
        await ReminderService.cancelAll();
      } else {
        _sessionError = error.message;
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _signedIn(Map<String, dynamic> user) {
    setState(() => _user = user);
  }

  Future<void> _signOut() async {
    try {
      await Api.post('/auth/logout', const {});
    } on ApiException {
      // Local sign-out must still clear an expired or unreachable session.
    } finally {
      await Api.clearToken();
      await ReminderService.cancelAll();
      if (mounted) setState(() => _user = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
    }
    if (_sessionError != null) {
      return Scaffold(
        body: Center(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(_sessionError!, textAlign: TextAlign.center),
                const SizedBox(height: 16),
                FilledButton(
                  onPressed: _restoreSession,
                  child: const Text('Retry connection'),
                ),
              ],
            ),
          ),
        ),
      );
    }
    if (_user == null) return AuthScreen(onSignedIn: _signedIn);
    switch (_user!['role']) {
      case 'attendant':
        return AttendantHome(user: _user!, onSignOut: _signOut);
      case 'admin':
        return AdminHome(user: _user!, onSignOut: _signOut);
      default:
        return BorrowerHome(user: _user!, onSignOut: _signOut);
    }
  }
}
