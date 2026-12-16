import 'dart:async';
import 'dart:convert';
import 'dart:ui' show VoidCallback;

import 'package:http/http.dart' as http;

import '../config/app_config.dart';
import '../models/api_models.dart';
import 'api_errors.dart';

class ApiClient {
  final http.Client _http;
  final String Function() _baseUrlProvider;
  final String Function() _tokenProvider;
  final int Function() _sessionEpochProvider;
  final VoidCallback? _onUnauthorized;
  final Duration _timeout;

  ApiClient({
    required http.Client httpClient,
    required this._baseUrlProvider,
    required this._tokenProvider,
    required this._sessionEpochProvider,
    this._onUnauthorized,
    this._timeout = AppConfig.requestTimeout,
  }) : _http = httpClient;

  static bool isSessionExpiredError(Object err) {
    if (err is! ApiException) return false;
    return err.code == 'missing_token' ||
        err.code == 'invalid_token' ||
        err.code == 'user_disabled';
  }

  Future<Map<String, dynamic>> request(
    String method,
    String path, {
    Object? body,
    bool requiresAuth = true,
  }) async {
    final capturedEpoch = _sessionEpochProvider();
    final token = requiresAuth ? _tokenProvider() : '';
    if (requiresAuth && token.isEmpty) {
      throw const ApiException('missing_token', '请先登录账号', 401);
    }

    final base = _baseUrlProvider().replaceAll(RegExp(r'/+$'), '');
    final uri = Uri.parse('$base$path');
    final headers = <String, String>{};
    String? encodedBody;
    if (body != null) {
      headers['Content-Type'] = 'application/json';
      encodedBody = jsonEncode(body);
    }
    if (requiresAuth && token.isNotEmpty) {
      headers['Authorization'] = 'Bearer $token';
    }

    late http.Response response;
    try {
      final upper = method.toUpperCase();
      if (upper == 'GET') {
        response = await _http.get(uri, headers: headers).timeout(_timeout);
      } else if (upper == 'POST') {
        response = await _http
            .post(uri, headers: headers, body: encodedBody)
            .timeout(_timeout);
      } else if (upper == 'PUT') {
        response = await _http
            .put(uri, headers: headers, body: encodedBody)
            .timeout(_timeout);
      } else {
        throw ApiException('invalid_request', '不支持的请求方法 $method', 0);
      }
    } on TimeoutException {
      throw const ApiException('timeout', '请求超时，请检查网络后重试', 0);
    } catch (err) {
      if (err is ApiException) rethrow;
      throw const ApiException('network_error', '网络连接失败，请检查网络或服务状态后重试', 0);
    }

    if (requiresAuth && capturedEpoch != _sessionEpochProvider()) {
      throw const ApiException('session_changed', '登录状态已切换，请重新操作', 401);
    }

    Map<String, dynamic>? decoded;
    if (response.bodyBytes.isNotEmpty) {
      try {
        final raw = jsonDecode(utf8.decode(response.bodyBytes));
        if (raw is Map<String, dynamic>) {
          decoded = raw;
        } else if (raw is Map) {
          decoded = raw.map((k, v) => MapEntry(k.toString(), v));
        }
      } catch (_) {
        decoded = null;
      }
    }

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return decoded ?? <String, dynamic>{};
    }

    final errorObj = decoded?['error'];
    Map<String, dynamic>? errorPayload;
    if (errorObj is Map<String, dynamic>) {
      errorPayload = errorObj;
    } else if (errorObj is Map) {
      errorPayload = errorObj.map((k, v) => MapEntry(k.toString(), v));
    }

    final apiErr = translateErrorPayload(errorPayload, response.statusCode);
    if (requiresAuth && isSessionExpiredError(apiErr)) {
      _onUnauthorized?.call();
    }
    throw apiErr;
  }

  Future<LoginResult> registerAccount({
    required String username,
    required String password,
    required String nickname,
  }) async {
    final json = await request(
      'POST',
      '/auth/register',
      body: {
        'username': username,
        'password': password,
        'nickname': nickname,
      },
      requiresAuth: false,
    );
    return LoginResult.fromJson(json);
  }

  Future<LoginResult> loginWithPassword({
    required String username,
    required String password,
  }) async {
    final json = await request(
      'POST',
      '/auth/password-login',
      body: {
        'username': username,
        'password': password,
      },
      requiresAuth: false,
    );
    return LoginResult.fromJson(json);
  }

  Future<WebLoginQrCode> createWebLoginQrCode() async {
    final json = await request(
      'POST',
      '/auth/web-login/qrcode',
      body: <String, dynamic>{},
      requiresAuth: false,
    );
    return WebLoginQrCode.fromJson(
      (json['web_login'] as Map?)?.cast<String, dynamic>() ?? <String, dynamic>{},
    );
  }

  Future<WebLoginPollResult> pollWebLogin(String ticket) async {
    final json = await request(
      'POST',
      '/auth/web-login/poll',
      body: {'ticket': ticket},
      requiresAuth: false,
    );
    return WebLoginPollResult.fromJson(
      (json['poll'] as Map?)?.cast<String, dynamic>() ?? <String, dynamic>{},
    );
  }

  Future<UserProfile> fetchMe() async {
    final json = await request('GET', '/auth/me');
    return UserProfile.fromJson(
      (json['user'] as Map?)?.cast<String, dynamic>() ?? <String, dynamic>{},
    );
  }

  Future<UserProfile> updateProfile(String nickname) async {
    final json = await request(
      'PUT',
      '/auth/profile',
      body: {'nickname': nickname},
    );
    return UserProfile.fromJson(
      (json['user'] as Map?)?.cast<String, dynamic>() ?? <String, dynamic>{},
    );
  }

  Future<UserProfile> setOrChangePassword({
    String? username,
    String? currentPassword,
    required String newPassword,
  }) async {
    final payload = <String, dynamic>{
      'new_password': newPassword,
      if (username != null && username.isNotEmpty) 'username': username,
      if (currentPassword != null && currentPassword.isNotEmpty)
        'current_password': currentPassword,
    };
    final json = await request('POST', '/auth/password', body: payload);
    return UserProfile.fromJson(
      (json['user'] as Map?)?.cast<String, dynamic>() ?? <String, dynamic>{},
    );
  }

  Future<IdentityQrCode> createIdentityQrCode() async {
    final json = await request(
      'POST',
      '/users/me/identity-qrcode',
      body: <String, dynamic>{},
    );
    return IdentityQrCode.fromJson(
      (json['identity_qr'] as Map?)?.cast<String, dynamic>() ??
          <String, dynamic>{},
    );
  }

  Future<PointLedgerPage> listMyLedgers({int cursor = 0, int limit = 20}) async {
    final json = await request(
      'GET',
      '/users/me/point-ledgers?cursor=$cursor&limit=$limit',
    );
    return PointLedgerPage.fromJson(
      (json['page'] as Map?)?.cast<String, dynamic>() ?? <String, dynamic>{},
    );
  }

  Future<List<ShopGroup>> listShopGroups() async {
    final json = await request('GET', '/shop/groups');
    final raw = json['groups'];
    if (raw is! List) return <ShopGroup>[];
    return raw
        .whereType<Map>()
        .map((item) => ShopGroup.fromJson(item.cast<String, dynamic>()))
        .toList();
  }

  Future<List<GoodsItem>> listGoods({int groupId = 0}) async {
    final query = groupId > 0 ? '?group_id=$groupId' : '';
    final json = await request('GET', '/goods$query');
    final raw = json['goods'];
    if (raw is! List) return <GoodsItem>[];
    return raw
        .whereType<Map>()
        .map((item) => GoodsItem.fromJson(item.cast<String, dynamic>()))
        .toList();
  }

  Future<GoodsItem> getGoods(int goodsId) async {
    final json = await request('GET', '/goods/$goodsId');
    return GoodsItem.fromJson(
      (json['goods'] as Map?)?.cast<String, dynamic>() ?? <String, dynamic>{},
    );
  }

  Future<ExchangeResult> exchangeGoods({
    required int goodsId,
    required String requestId,
    required int expectedPricePoints,
  }) async {
    final json = await request(
      'POST',
      '/exchange/orders',
      body: {
        'goods_id': goodsId,
        'request_id': requestId,
        'expected_price_points': expectedPricePoints,
      },
    );
    return ExchangeResult.fromJson(
      (json['result'] as Map?)?.cast<String, dynamic>() ?? <String, dynamic>{},
    );
  }

  Future<ExchangeRecovery> recoverExchange({
    required int goodsId,
    required String requestId,
  }) async {
    final encodedId = Uri.encodeComponent(requestId);
    final json = await request(
      'GET',
      '/exchange/requests/$encodedId?goods_id=$goodsId',
    );
    return ExchangeRecovery.fromJson(
      (json['recovery'] as Map?)?.cast<String, dynamic>() ?? <String, dynamic>{},
    );
  }

  Future<ExchangeOrderPage> listOrders({
    String status = 'all',
    int cursor = 0,
    int limit = 20,
  }) async {
    final encodedStatus = Uri.encodeQueryComponent(status);
    final json = await request(
      'GET',
      '/exchange/orders?status=$encodedStatus&cursor=$cursor&limit=$limit',
    );
    return ExchangeOrderPage.fromJson(
      (json['page'] as Map?)?.cast<String, dynamic>() ?? <String, dynamic>{},
    );
  }

  Future<ExchangeOrder> getOrder(int orderId) async {
    final json = await request('GET', '/exchange/orders/$orderId');
    return ExchangeOrder.fromJson(
      (json['order'] as Map?)?.cast<String, dynamic>() ?? <String, dynamic>{},
    );
  }

  Future<CancelOrderResult> cancelOrder({
    required int orderId,
    required String requestId,
  }) async {
    final json = await request(
      'POST',
      '/exchange/orders/$orderId/cancel',
      body: {'request_id': requestId},
    );
    return CancelOrderResult.fromJson(
      (json['result'] as Map?)?.cast<String, dynamic>() ?? <String, dynamic>{},
    );
  }

  Future<RedeemQrCode> createRedeemQrCode(int orderId) async {
    final json = await request(
      'POST',
      '/exchange/orders/$orderId/redeem-qrcode',
      body: <String, dynamic>{},
    );
    return RedeemQrCode.fromJson(
      (json['redeem_qr'] as Map?)?.cast<String, dynamic>() ??
          <String, dynamic>{},
    );
  }
}
