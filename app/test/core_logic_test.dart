import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:dio_app/config/app_config.dart';
import 'package:dio_app/models/api_models.dart';
import 'package:dio_app/services/api_client.dart';
import 'package:dio_app/services/api_errors.dart';
import 'package:dio_app/services/pending_exchange_store.dart';
import 'package:dio_app/utils/formatters.dart';

GoodsItem _sampleGoods({
  int id = 1,
  String name = '限定帆布袋',
  int pricePoints = 50,
  int stock = 5,
  String status = 'on_sale',
  bool soldOut = false,
  bool limitReached = false,
  int pointsBalance = 120,
  DateTime? saleStartsAt,
}) {
  return GoodsItem(
    id: id,
    agencyId: 1,
    agencyName: '总店',
    groupId: 2,
    groupName: '周边',
    name: name,
    description: '测试商品',
    imageUrl: '',
    pricePoints: pricePoints,
    stock: stock,
    purchaseLimitPerUser: 0,
    purchaseLimitHours: 0,
    saleStartsAt: saleStartsAt,
    purchaseLimitActive: false,
    userExchangeCount: 0,
    limitReached: limitReached,
    status: status,
    sort: 1,
    soldOut: soldOut,
    pointsBalance: pointsBalance,
  );
}

PointLedger _sampleLedger({
  String type = 'staff_add',
  String remark = '',
}) {
  return PointLedger(
    id: 1,
    agencyId: 1,
    agencyName: '总店',
    groupId: 2,
    groupName: '默认组',
    beforePoints: 50,
    deltaPoints: 50,
    afterPoints: 100,
    type: type,
    remark: remark,
    createdAt: null,
  );
}

void main() {
  group('AppConfig.normalizeApiBaseUrl', () {
    test('trims whitespace and trailing slashes for valid http/https URLs', () {
      expect(
        AppConfig.normalizeApiBaseUrl(' https://mujinsong.top/dio_wapp/api/v1/// '),
        'https://mujinsong.top/dio_wapp/api/v1',
      );
      expect(
        AppConfig.normalizeApiBaseUrl('http://127.0.0.1:8080/api/v1/'),
        'http://127.0.0.1:8080/api/v1',
      );
    });

    test('returns null for empty, invalid, or non-http schemes', () {
      expect(AppConfig.normalizeApiBaseUrl(''), isNull);
      expect(AppConfig.normalizeApiBaseUrl('   ///  '), isNull);
      expect(AppConfig.normalizeApiBaseUrl('ftp://example.com/api'), isNull);
      expect(AppConfig.normalizeApiBaseUrl('not-a-url'), isNull);
      expect(AppConfig.normalizeApiBaseUrl('https://'), isNull);
    });
  });

  group('translateErrorPayload', () {
    test('maps known backend codes to Chinese messages', () {
      final err = translateErrorPayload({
        'code': 'goods_price_changed',
        'message': 'raw english fallback',
        'request_id': 'req-123',
      }, 409);

      expect(err.code, 'goods_price_changed');
      expect(err.message, errorMessages['goods_price_changed']);
      expect(err.statusCode, 409);
      expect(err.requestId, 'req-123');
    });

    test('appends request_id on internal_error and handles null payload', () {
      final internalErr = translateErrorPayload({
        'code': 'internal_error',
        'request_id': 'abc-999',
      }, 500);
      expect(internalErr.message, '服务暂时异常，请稍后重试（编号 abc-999）');

      final fallback = translateErrorPayload(null, 502);
      expect(fallback.code, 'request_failed');
      expect(fallback.statusCode, 502);
    });
  });

  group('PendingExchangeStore', () {
    setUp(() {
      SharedPreferences.setMockInitialValues({});
    });

    test('reuses same pending operation for same actorId and goodsId', () async {
      final prefs = await SharedPreferences.getInstance();
      final store = PendingExchangeStore(prefs);

      final first = await store.resolve(7, _sampleGoods(id: 11, pricePoints: 50));
      final second = await store.resolve(7, _sampleGoods(id: 11, pricePoints: 60));

      expect(second.id, first.id);
      expect(second.pricePoints, 60);
      expect(store.list(7).length, 1);

      await store.clear(7, first.id);
      expect(store.list(7), isEmpty);
    });

    test('isolates operations across actorIds and ignores malformed JSON', () async {
      SharedPreferences.setMockInitialValues({
        'dio_app_pending_ops_v1_99': '{corrupted json',
      });
      final prefs = await SharedPreferences.getInstance();
      final store = PendingExchangeStore(prefs);

      expect(store.list(99), isEmpty);

      final opA = await store.resolve(1, _sampleGoods(id: 5));
      final opB = await store.resolve(2, _sampleGoods(id: 5));

      expect(opA.id, isNot(opB.id));
      expect(store.list(1).length, 1);
      expect(store.list(2).length, 1);
    });

    test('shouldDiscardOperationError discriminates definitive vs transient errors', () {
      expect(
        PendingExchangeStore.shouldDiscardOperationError(
          const ApiException('insufficient_points', '积分不足', 400),
        ),
        isTrue,
      );
      expect(
        PendingExchangeStore.shouldDiscardOperationError(
          const ApiException('goods_sold_out', '库存不足', 409),
        ),
        isTrue,
      );
      expect(
        PendingExchangeStore.shouldDiscardOperationError(
          const ApiException('goods_price_changed', '价格变化', 409),
        ),
        isTrue,
      );

      expect(
        PendingExchangeStore.shouldDiscardOperationError(
          const ApiException('idempotency_in_progress', '处理中', 409),
        ),
        isFalse,
      );
      expect(
        PendingExchangeStore.shouldDiscardOperationError(
          const ApiException('invalid_token', '过期', 401),
        ),
        isFalse,
      );
      expect(
        PendingExchangeStore.shouldDiscardOperationError(
          const ApiException('rate_limited', '限流', 429),
        ),
        isFalse,
      );
      expect(
        PendingExchangeStore.shouldDiscardOperationError(
          const ApiException('internal_error', '服务端异常', 500),
        ),
        isFalse,
      );
      expect(
        PendingExchangeStore.shouldDiscardOperationError(
          const ApiException('network_error', '断网', 0),
        ),
        isFalse,
      );
    });
  });

  group('Formatters & validators', () {
    test('safeImageUrl permits only http/https with host', () {
      expect(
        safeImageUrl(' https://cdn.example.com/a.png '),
        'https://cdn.example.com/a.png',
      );
      expect(safeImageUrl('http://localhost/img.jpg'), 'http://localhost/img.jpg');
      expect(safeImageUrl('javascript:alert(1)'), '');
      expect(safeImageUrl('file:///etc/passwd'), '');
      expect(safeImageUrl('data:image/png;base64,AAA='), '');
      expect(safeImageUrl(''), '');
    });

    test('validateUsernameInput and validatePasswordInput enforce rules', () {
      expect(validateUsernameInput('dio_user.1-a'), isNull);
      expect(validateUsernameInput('ab'), isNotNull);
      expect(validateUsernameInput('_badstart'), isNotNull);
      expect(validateUsernameInput('bad space'), isNotNull);

      expect(validatePasswordInput('abc12345'), isNull);
      expect(validatePasswordInput('short1'), isNotNull);
      expect(validatePasswordInput('onlyletters'), isNotNull);
      expect(validatePasswordInput('12345678'), isNotNull);
    });

    test('isGoodsBuyable and isSalePendingStart check stock, balance, limit, start time', () {
      final now = DateTime.utc(2026, 6, 1, 12, 0);
      expect(isGoodsBuyable(_sampleGoods(), now), isTrue);
      expect(isGoodsBuyable(_sampleGoods(stock: 0), now), isFalse);
      expect(isGoodsBuyable(_sampleGoods(soldOut: true), now), isFalse);
      expect(isGoodsBuyable(_sampleGoods(limitReached: true), now), isFalse);
      expect(isGoodsBuyable(_sampleGoods(status: 'off_sale'), now), isFalse);
      expect(isGoodsBuyable(_sampleGoods(pricePoints: 200, pointsBalance: 120), now), isFalse);

      final future = now.add(const Duration(hours: 2));
      expect(isSalePendingStart(_sampleGoods(saleStartsAt: future), now), isTrue);
      expect(isGoodsBuyable(_sampleGoods(saleStartsAt: future), now), isFalse);
    });

    test('orderStatusLabel, ledgerTitle, and decodeDataUrlImage return expected values', () {
      expect(orderStatusLabel('pending'), '待核销');
      expect(orderStatusLabel('redeemed'), '已核销');
      expect(orderStatusLabel('canceled'), '已取消');
      expect(orderStatusLabel('expired'), '已过期');
      expect(orderStatusLabel(''), '-');

      expect(ledgerTitle(_sampleLedger(type: 'staff_add')), '现场积分入账');
      expect(
        ledgerTitle(_sampleLedger(type: 'order_refund', remark: '订单超时自动退款')),
        '订单超时退款',
      );
      expect(
        ledgerTitle(_sampleLedger(type: 'order_refund', remark: '用户取消')),
        '订单取消退款',
      );

      final pngBytes = decodeDataUrlImage('data:image/png;base64,SGVsbG8=');
      expect(utf8.decode(pngBytes!), 'Hello');
      expect(decodeDataUrlImage('not@base64!'), isNull);
    });
  });

  group('ApiClient', () {
    http.Response jsonResponse(Object payload, [int statusCode = 200]) {
      return http.Response.bytes(
        utf8.encode(jsonEncode(payload)),
        statusCode,
        headers: const {'content-type': 'application/json; charset=utf-8'},
      );
    }

    test('attaches Bearer token, handles sessionEpoch changes and 401 unauthorized', () async {
      var epoch = 1;
      var unauthorizedCalls = 0;

      final client = ApiClient(
        httpClient: MockClient((req) async {
          expect(req.headers['Authorization'], 'Bearer tok-123');
          if (req.url.path.endsWith('/auth/me')) {
            return jsonResponse({
              'user': {
                'id': 7,
                'openid': '',
                'username': 'member7',
                'has_password': true,
                'has_wechat': false,
                'nickname': '测试会员',
                'avatar': '',
                'status': 'normal',
                'points_balance': 120,
                'point_accounts': [],
                'roles': ['member'],
              },
            });
          }
          if (req.url.path.endsWith('/stale')) {
            epoch = 2;
            return jsonResponse({});
          }
          return jsonResponse(
            {
              'error': {'code': 'invalid_token', 'message': 'expired'},
            },
            401,
          );
        }),
        baseUrlProvider: () => 'https://example.com/api/v1/',
        tokenProvider: () => 'tok-123',
        sessionEpochProvider: () => epoch,
        onUnauthorized: () => unauthorizedCalls++,
      );

      final me = await client.fetchMe();
      expect(me.id, 7);
      expect(me.pointsBalance, 120);

      await expectLater(
        () => client.request('GET', '/stale'),
        throwsA(
          isA<ApiException>().having((e) => e.code, 'code', 'session_changed'),
        ),
      );

      await expectLater(
        () => client.request('GET', '/unauthorized'),
        throwsA(
          isA<ApiException>().having((e) => e.code, 'code', 'invalid_token'),
        ),
      );
      expect(unauthorizedCalls, 1);
    });
  });
}
