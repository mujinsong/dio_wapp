import 'dart:convert';

import 'package:flutter/widgets.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

import '../config/app_config.dart';
import '../models/api_models.dart';
import 'api_client.dart';
import 'pending_exchange_store.dart';

class AuthController extends ChangeNotifier {
  static const String _tokenKey = 'dio_app_token';
  static const String _userKey = 'dio_app_user';
  static const String _apiUrlKey = 'dio_app_api_url';

  final SharedPreferences _prefs;
  final PendingExchangeStore pendingStore;
  late final ApiClient api;

  String _token = '';
  UserProfile? _user;
  String _apiBaseUrl = AppConfig.defaultApiBaseUrl;
  int _sessionEpoch = 0;
  int _refreshSeq = 0;
  bool _refreshing = false;

  AuthController({
    required SharedPreferences prefs,
    http.Client? httpClient,
  })  : _prefs = prefs,
        pendingStore = PendingExchangeStore(prefs) {
    _token = _prefs.getString(_tokenKey) ?? '';
    _apiBaseUrl =
        AppConfig.normalizeApiBaseUrl(_prefs.getString(_apiUrlKey) ?? '') ??
            AppConfig.defaultApiBaseUrl;
    final rawUser = _prefs.getString(_userKey);
    if (rawUser != null && rawUser.isNotEmpty) {
      try {
        final decoded = jsonDecode(rawUser);
        if (decoded is Map) {
          final parsed = UserProfile.fromJson(
            decoded.map((k, v) => MapEntry(k.toString(), v)),
          );
          if (parsed.id > 0) {
            _user = parsed;
          }
        }
      } catch (_) {
        _user = null;
      }
    }

    api = ApiClient(
      httpClient: httpClient ?? http.Client(),
      baseUrlProvider: () => _apiBaseUrl,
      tokenProvider: () => _token,
      sessionEpochProvider: () => _sessionEpoch,
      onUnauthorized: logout,
    );
  }

  String get token => _token;
  UserProfile? get user => _user;
  String get apiBaseUrl => _apiBaseUrl;
  int get sessionEpoch => _sessionEpoch;
  bool get isAuthenticated => _token.isNotEmpty;
  bool get refreshing => _refreshing;

  Future<void> setApiBaseUrl(String rawUrl) async {
    final trimmed = rawUrl.trim();
    if (trimmed.isEmpty) {
      _apiBaseUrl = AppConfig.defaultApiBaseUrl;
      await _prefs.remove(_apiUrlKey);
      notifyListeners();
      return;
    }
    final normalized = AppConfig.normalizeApiBaseUrl(trimmed);
    if (normalized == null) {
      throw const FormatException('请输入以 http:// 或 https:// 开头的有效接口地址');
    }
    _apiBaseUrl = normalized;
    await _prefs.setString(_apiUrlKey, normalized);
    notifyListeners();
  }

  Future<void> applyLoginResult(LoginResult result) async {
    _sessionEpoch++;
    _refreshSeq++;
    _token = result.token;
    _user = result.user;
    _refreshing = false;
    await _prefs.setString(_tokenKey, result.token);
    await _prefs.setString(_userKey, jsonEncode(result.user.toJson()));
    notifyListeners();
  }

  Future<void> updateUser(UserProfile nextUser) async {
    _user = nextUser;
    await _prefs.setString(_userKey, jsonEncode(nextUser.toJson()));
    notifyListeners();
  }

  Future<UserProfile?> refreshMe() async {
    if (_token.isEmpty) return null;
    final seq = ++_refreshSeq;
    final capturedEpoch = _sessionEpoch;
    _refreshing = true;
    notifyListeners();
    try {
      final latest = await api.fetchMe();
      if (seq != _refreshSeq || capturedEpoch != _sessionEpoch) {
        return null;
      }
      _user = latest;
      await _prefs.setString(_userKey, jsonEncode(latest.toJson()));
      return latest;
    } catch (err) {
      if (seq != _refreshSeq || capturedEpoch != _sessionEpoch) {
        return null;
      }
      if (ApiClient.isSessionExpiredError(err)) {
        await logout();
        return null;
      }
      rethrow;
    } finally {
      if (seq == _refreshSeq && capturedEpoch == _sessionEpoch) {
        _refreshing = false;
        notifyListeners();
      }
    }
  }

  Future<void> logout() async {
    _sessionEpoch++;
    _refreshSeq++;
    _token = '';
    _user = null;
    _refreshing = false;
    await _prefs.remove(_tokenKey);
    await _prefs.remove(_userKey);
    notifyListeners();
  }
}

class AuthScope extends InheritedNotifier<AuthController> {
  const AuthScope({
    super.key,
    required AuthController controller,
    required super.child,
  }) : super(notifier: controller);

  static AuthController of(BuildContext context) {
    final scope = context.dependOnInheritedWidgetOfExactType<AuthScope>();
    assert(scope != null, 'AuthScope not found in widget tree');
    return scope!.notifier!;
  }
}
