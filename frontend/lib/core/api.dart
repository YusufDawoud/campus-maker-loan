import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;

const String baseUrl = String.fromEnvironment(
  'API_BASE_URL',
  defaultValue: 'https://campus-maker-loan-api.onrender.com/api',
);
const bool isDemoMode = bool.fromEnvironment('DEMO_MODE');
const bool isLocalMode = bool.fromEnvironment('LOCAL_MODE');

class ApiException implements Exception {
  const ApiException(this.message, {this.statusCode});
  final String message;
  final int? statusCode;

  @override
  String toString() => message;
}

class Api {
  static const _storage = FlutterSecureStorage();
  static const _tokenKey = 'campus_maker_loan_token';

  static Future<String?> get token => _storage.read(key: _tokenKey);

  static Future<void> saveToken(String token) =>
      _storage.write(key: _tokenKey, value: token);

  static Future<void> clearToken() => _storage.delete(key: _tokenKey);

  static Future<Map<String, dynamic>> get(
    String path, {
    Map<String, String>? query,
  }) async {
    final uri = Uri.parse('$baseUrl$path').replace(queryParameters: query);
    return _decode(await _send(http.get(uri, headers: await _headers())));
  }

  static Future<Map<String, dynamic>> post(
    String path,
    Map<String, dynamic> data,
  ) async {
    return _decode(
      await _send(
        http.post(
          Uri.parse('$baseUrl$path'),
          headers: await _headers(json: true),
          body: jsonEncode(data),
        ),
      ),
    );
  }

  static Future<Map<String, dynamic>> put(
    String path,
    Map<String, dynamic> data,
  ) async {
    return _decode(
      await _send(
        http.put(
          Uri.parse('$baseUrl$path'),
          headers: await _headers(json: true),
          body: jsonEncode(data),
        ),
      ),
    );
  }

  static Future<Map<String, dynamic>> patch(
    String path,
    Map<String, dynamic> data,
  ) async {
    return _decode(
      await _send(
        http.patch(
          Uri.parse('$baseUrl$path'),
          headers: await _headers(json: true),
          body: jsonEncode(data),
        ),
      ),
    );
  }

  static Future<http.Response> _send(Future<http.Response> request) async {
    try {
      return await request.timeout(const Duration(seconds: 15));
    } on http.ClientException {
      throw const ApiException(
        'Could not reach the API. Check your connection and API base URL.',
      );
    } on SocketException {
      throw const ApiException(
        'Could not reach the API. Check your connection and API base URL.',
      );
    } on TimeoutException {
      throw const ApiException('The API request timed out. Please try again.');
    }
  }

  static Future<Map<String, String>> _headers({bool json = false}) async {
    final headers = <String, String>{};
    if (json) headers['Content-Type'] = 'application/json';
    final stored = await token;
    if (stored != null) headers['Authorization'] = 'Bearer $stored';
    return headers;
  }

  static Map<String, dynamic> _decode(http.Response response) {
    Map<String, dynamic> body;
    try {
      final decoded = response.body.isEmpty
          ? <String, dynamic>{}
          : jsonDecode(response.body);
      if (decoded is! Map<String, dynamic>) throw const FormatException();
      body = decoded;
    } on FormatException {
      throw ApiException(
        'The server returned an invalid response. Please try again.',
        statusCode: response.statusCode,
      );
    }
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw ApiException(
        body['error'] as String? ?? 'Request failed',
        statusCode: response.statusCode,
      );
    }
    return body;
  }
}
