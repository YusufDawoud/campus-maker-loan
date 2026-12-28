import 'package:flutter/material.dart';

import '../../core/api.dart';

class AuthScreen extends StatefulWidget {
  const AuthScreen({super.key, required this.onSignedIn});

  final ValueChanged<Map<String, dynamic>> onSignedIn;

  @override
  State<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends State<AuthScreen> {
  final _formKey = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _email = TextEditingController();
  final _password = TextEditingController();
  final _code = TextEditingController();
  final _captchaAnswer = TextEditingController();
  bool _registering = false;
  bool _awaitingVerification = false;
  bool _busy = false;
  String _role = 'borrower';
  String? _captchaId;
  String? _captchaQuestion;
  String? _error;
  String? _notice;

  @override
  void initState() {
    super.initState();
    _loadCaptcha();
  }

  @override
  void dispose() {
    _name.dispose();
    _email.dispose();
    _password.dispose();
    _code.dispose();
    _captchaAnswer.dispose();
    super.dispose();
  }

  Future<void> _loadCaptcha() async {
    try {
      final result = await Api.get('/auth/captcha');
      if (mounted) {
        setState(() {
          _captchaId = result['captchaId'] as String;
          _captchaQuestion = result['question'] as String;
          _captchaAnswer.clear();
        });
      }
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    }
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;
    if (_captchaId == null) {
      setState(() => _error = 'Could not load CAPTCHA. Try again.');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
      _notice = null;
    });
    try {
      if (_awaitingVerification) {
        final result = await Api.post('/auth/verify-email', {
          'email': _email.text.trim(),
          'code': _code.text.trim(),
        });
        await Api.saveToken(result['token'] as String);
        widget.onSignedIn(Map<String, dynamic>.from(result['user'] as Map));
        return;
      }
      final result = await Api.post(
        _registering ? '/auth/register' : '/auth/login',
        {
          if (_registering) 'name': _name.text.trim(),
          'email': _email.text.trim(),
          'password': _password.text,
          if (_registering) 'role': _role,
          'captchaId': _captchaId,
          'captchaAnswer': _captchaAnswer.text.trim(),
        },
      );
      if (_registering) {
        final message =
            result['message'] as String? ??
            'Check your email for a verification code.';
        final verificationCode = result['verificationCode'] as String?;
        setState(() {
          _awaitingVerification = true;
          _notice = (isDemoMode || isLocalMode) && verificationCode != null
              ? '$message\nLocal verification code: $verificationCode'
              : message;
        });
      } else {
        await Api.saveToken(result['token'] as String);
        widget.onSignedIn(Map<String, dynamic>.from(result['user'] as Map));
        return;
      }
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      await _loadCaptcha();
      if (mounted) setState(() => _busy = false);
    }
  }

  void _toggleMode() {
    setState(() {
      _registering = !_registering;
      _awaitingVerification = false;
      _error = null;
      _notice = null;
      _code.clear();
    });
    _loadCaptcha();
  }

  @override
  Widget build(BuildContext context) {
    final title = _awaitingVerification
        ? 'Verify your email'
        : _registering
        ? 'Create your account'
        : 'Welcome back';
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 440),
              child: Form(
                key: _formKey,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Container(
                      width: 58,
                      height: 58,
                      decoration: BoxDecoration(
                        color: Theme.of(context).colorScheme.primary,
                        borderRadius: BorderRadius.circular(18),
                      ),
                      child: const Icon(
                        Icons.handyman,
                        color: Colors.white,
                        size: 30,
                      ),
                    ),
                    const SizedBox(height: 28),
                    Text(
                      title,
                      style: Theme.of(context).textTheme.headlineMedium
                          ?.copyWith(fontWeight: FontWeight.w800),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      _awaitingVerification
                          ? 'Enter the six-digit code we sent to ${_email.text}.'
                          : 'Reserve tools, manage lab inventory, and keep projects moving.',
                      style: Theme.of(context).textTheme.bodyLarge
                          ?.copyWith(color: Colors.blueGrey),
                    ),
                    const SizedBox(height: 28),
                    if ((isDemoMode || isLocalMode) &&
                        !_awaitingVerification &&
                        !_registering) ...[
                      Card(
                        color: const Color(0xFFEAF5F4),
                        child: Padding(
                          padding: const EdgeInsets.all(14),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              const Text(
                                isDemoMode
                                    ? 'Local demo accounts'
                                    : 'Local XAMPP accounts',
                                style: TextStyle(fontWeight: FontWeight.w800),
                              ),
                              const SizedBox(height: 6),
                              const Text('Student: student@example.edu'),
                              const Text('Attendant: attendant@example.edu'),
                              const Text('Admin: admin@example.edu'),
                              const SizedBox(height: 5),
                              Text(
                                isDemoMode
                                    ? 'Use any password with 8 or more characters. Demo data resets when the API restarts.'
                                    : 'Use the passwords configured for seed:mysql. Data is stored in your local XAMPP database.',
                                style: TextStyle(
                                  fontSize: 12,
                                  color: Colors.blueGrey.shade700,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                      const SizedBox(height: 14),
                    ],
                    if (_registering && !_awaitingVerification) ...[
                      TextFormField(
                        controller: _name,
                        decoration: const InputDecoration(
                          labelText: 'Full name',
                          prefixIcon: Icon(Icons.person_outline),
                        ),
                        validator: (value) =>
                            value == null || value.trim().isEmpty
                            ? 'Enter your name'
                            : null,
                      ),
                      const SizedBox(height: 14),
                    ],
                    TextFormField(
                      controller: _email,
                      keyboardType: TextInputType.emailAddress,
                      enabled: !_awaitingVerification,
                      decoration: const InputDecoration(
                        labelText: 'Campus email',
                        prefixIcon: Icon(Icons.email_outlined),
                      ),
                      validator: (value) {
                        if (value == null ||
                            !RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$')
                                .hasMatch(value.trim())) {
                          return 'Enter a valid email address';
                        }
                        return null;
                      },
                    ),
                    if (!_awaitingVerification) ...[
                      const SizedBox(height: 14),
                      TextFormField(
                        controller: _password,
                        obscureText: true,
                        decoration: const InputDecoration(
                          labelText: 'Password',
                          prefixIcon: Icon(Icons.lock_outline),
                        ),
                        validator: (value) {
                          if (value == null || value.length < 8) {
                            return 'Use at least 8 characters';
                          }
                          return null;
                        },
                      ),
                    ],
                    if (_awaitingVerification) ...[
                      const SizedBox(height: 14),
                      TextFormField(
                        controller: _code,
                        keyboardType: TextInputType.number,
                        decoration: const InputDecoration(
                          labelText: 'Email verification code',
                          prefixIcon: Icon(Icons.verified_user_outlined),
                        ),
                        validator: (value) =>
                            value == null || value.trim().length != 6
                            ? 'Enter the six-digit code'
                            : null,
                      ),
                    ],
                    if (_registering && !_awaitingVerification) ...[
                      const SizedBox(height: 14),
                      DropdownButtonFormField<String>(
                        initialValue: _role,
                        decoration: const InputDecoration(
                          labelText: 'Account type',
                          prefixIcon: Icon(Icons.badge_outlined),
                        ),
                        items: const [
                          DropdownMenuItem(
                            value: 'borrower',
                            child: Text('Student borrower'),
                          ),
                          DropdownMenuItem(
                            value: 'attendant',
                            child: Text('Lab attendant'),
                          ),
                        ],
                        onChanged: (value) =>
                            setState(() => _role = value ?? 'borrower'),
                      ),
                    ],
                    if (!_awaitingVerification) ...[
                      const SizedBox(height: 16),
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              _captchaQuestion == null
                                  ? 'Loading CAPTCHA…'
                                  : 'Security check: $_captchaQuestion',
                              style: const TextStyle(
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                          IconButton(
                            onPressed: _loadCaptcha,
                            icon: const Icon(Icons.refresh),
                          ),
                        ],
                      ),
                      TextFormField(
                        controller: _captchaAnswer,
                        keyboardType: TextInputType.number,
                        decoration: const InputDecoration(
                          labelText: 'CAPTCHA answer',
                          prefixIcon: Icon(Icons.shield_outlined),
                        ),
                        validator: (value) =>
                            value == null || value.trim().isEmpty
                            ? 'Solve the security check'
                            : null,
                      ),
                    ],
                    if (_error != null) ...[
                      const SizedBox(height: 12),
                      Text(_error!, style: const TextStyle(color: Colors.red)),
                    ],
                    if (_notice != null) ...[
                      const SizedBox(height: 12),
                      Text(
                        _notice!,
                        style: TextStyle(
                          color: Theme.of(context).colorScheme.primary,
                        ),
                      ),
                    ],
                    const SizedBox(height: 20),
                    SizedBox(
                      width: double.infinity,
                      height: 52,
                      child: FilledButton(
                        onPressed: _busy ? null : _submit,
                        child: _busy
                            ? const SizedBox(
                                width: 22,
                                height: 22,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2,
                                ),
                              )
                            : Text(
                                _awaitingVerification
                                    ? 'Verify and continue'
                                    : _registering
                                    ? 'Send verification code'
                                    : 'Sign in',
                              ),
                      ),
                    ),
                    if (!_awaitingVerification) ...[
                      const SizedBox(height: 10),
                      Center(
                        child: TextButton(
                          onPressed: _toggleMode,
                          child: Text(
                            _registering
                                ? 'Already have an account? Sign in'
                                : 'New to the maker space? Create account',
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
