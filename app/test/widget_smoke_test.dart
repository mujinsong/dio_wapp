import 'dart:convert';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:dio_app/app.dart';
import 'package:dio_app/models/api_models.dart';
import 'package:dio_app/screens/profile_tab.dart';
import 'package:dio_app/services/auth_controller.dart';
import 'package:dio_app/widgets/dio_theme.dart';

http.Response _jsonResponse(Object payload, [int statusCode = 200]) {
  return http.Response.bytes(
    utf8.encode(jsonEncode(payload)),
    statusCode,
    headers: const {'content-type': 'application/json; charset=utf-8'},
  );
}

MockClient _buildMockHttp({
  int pointsBalance = 120,
  int pendingCount = 2,
  bool hasPassword = true,
  bool hasWeChat = false,
}) {
  return MockClient((request) async {
    final path = request.url.path;
    if (path.endsWith('/auth/me') && request.method == 'GET') {
      return _jsonResponse({
        'user': {
          'id': 7,
          'openid': hasWeChat ? 'wx_open_7' : '',
          'username': 'member7',
          'has_password': hasPassword,
          'has_wechat': hasWeChat,
          'nickname': '测试会员',
          'avatar': '',
          'status': 'normal',
          'points_balance': pointsBalance,
          'point_accounts': [],
          'roles': ['member'],
        },
      });
    }
    if (path.endsWith('/exchange/orders')) {
      return _jsonResponse({
        'page': {
          'items': [],
          'next_cursor': 0,
          'has_more': false,
          'pending_count': pendingCount,
        },
      });
    }
    if (path.endsWith('/shop/groups')) {
      return _jsonResponse({
        'groups': [
          {
            'id': 1,
            'agency_id': 1,
            'agency_name': '总店',
            'name': '官方周边',
            'description': '周边商品',
            'sort': 1,
          },
        ],
      });
    }
    if (path.endsWith('/goods')) {
      return _jsonResponse({
        'goods': [],
      });
    }
    if (path.endsWith('/users/me/point-ledgers')) {
      return _jsonResponse({
        'page': {
          'items': [],
          'next_cursor': 0,
          'has_more': false,
        },
      });
    }
    return _jsonResponse({});
  });
}

void main() {
  group('LoginScreen smoke tests', () {
    testWidgets('renders login tabs, validates weak register password, and updates server URL',
        (tester) async {
      SharedPreferences.setMockInitialValues({});
      final prefs = await SharedPreferences.getInstance();
      final auth = AuthController(
        prefs: prefs,
        httpClient: _buildMockHttp(),
      );

      await tester.pumpWidget(DioApp(authController: auth));
      await tester.pumpAndSettle();

      expect(find.text('DIO POINTS 会员端'), findsOneWidget);
      expect(find.text('账号登录'), findsOneWidget);
      expect(find.text('注册账号'), findsOneWidget);
      expect(find.text('小程序扫码'), findsOneWidget);

      await tester.tap(find.text('注册账号'));
      await tester.pumpAndSettle();

      await tester.enterText(find.byKey(const Key('reg-username-field')), 'dio_member1');
      await tester.enterText(find.byKey(const Key('reg-password-field')), 'weak');
      await tester.tap(find.text('立即注册并登录'));
      await tester.pumpAndSettle();

      expect(find.text('密码长度需在 8 至 72 位之间'), findsOneWidget);

      await tester.tap(find.text('服务器'));
      await tester.pumpAndSettle();
      expect(find.text('服务器地址设置'), findsOneWidget);

      final urlField = find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextField),
      );
      await tester.enterText(urlField, 'https://api.example.com/v1///');
      await tester.tap(find.text('保存'));
      await tester.pumpAndSettle();

      expect(auth.apiBaseUrl, 'https://api.example.com/v1');
    });
  });

  group('MainShell and HomeTab smoke tests', () {
    testWidgets('shows member nickname, points, member ID, pending badge, and switches tabs',
        (tester) async {
      final user = UserProfile(
        id: 7,
        openId: '',
        username: 'member7',
        hasPassword: true,
        hasWeChat: false,
        nickname: '测试会员',
        avatar: '',
        status: 'normal',
        pointsBalance: 120,
        pointAccounts: const [],
        roles: const ['member'],
      );
      SharedPreferences.setMockInitialValues({
        'dio_app_token': 'tok-abc',
        'dio_app_user': jsonEncode(user.toJson()),
      });
      final prefs = await SharedPreferences.getInstance();
      final auth = AuthController(
        prefs: prefs,
        httpClient: _buildMockHttp(pointsBalance: 120, pendingCount: 2),
      );

      await tester.pumpWidget(DioApp(authController: auth));
      await tester.pumpAndSettle();

      expect(find.textContaining('测试会员'), findsWidgets);
      expect(find.text('120'), findsOneWidget);
      expect(find.text('120 PTS'), findsWidgets);
      expect(find.text('MEMBER NO. 7 · 点击复制'), findsOneWidget);
      expect(find.text('2 待核销'), findsOneWidget);

      await tester.tap(find.text('商店'));
      await tester.pumpAndSettle();
      expect(find.text('当前可用积分：120 PTS'), findsOneWidget);
      expect(find.text('仅可兑换'), findsOneWidget);

      await tester.tap(find.text('兑换'));
      await tester.pumpAndSettle();
      expect(find.text('暂无兑换订单'), findsOneWidget);

      await tester.tap(find.text('明细'));
      await tester.pumpAndSettle();
      expect(find.text('暂无匹配的积分变动记录'), findsOneWidget);

      await tester.tap(find.text('我的'));
      await tester.pumpAndSettle();
      expect(find.text('修改展示昵称'), findsOneWidget);
    });
  });

  group('ProfileTab validation tests', () {
    testWidgets('validates username when binding account without password and validates change password',
        (tester) async {
      final wechatOnlyUser = UserProfile(
        id: 18,
        openId: 'wx_open_18',
        username: '',
        hasPassword: false,
        hasWeChat: true,
        nickname: '微信会员',
        avatar: '',
        status: 'normal',
        pointsBalance: 50,
        pointAccounts: const [],
        roles: const ['member'],
      );
      SharedPreferences.setMockInitialValues({
        'dio_app_token': 'tok-wx',
        'dio_app_user': jsonEncode(wechatOnlyUser.toJson()),
      });
      final prefs = await SharedPreferences.getInstance();
      final auth = AuthController(
        prefs: prefs,
        httpClient: _buildMockHttp(hasPassword: false, hasWeChat: true),
      );

      await tester.pumpWidget(
        AuthScope(
          controller: auth,
          child: MaterialApp(
            theme: buildDioTheme(),
            home: const Scaffold(body: ProfileTab()),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final bindUserField = find.byKey(const Key('profile-bind-username'));
      await tester.scrollUntilVisible(
        bindUserField,
        200,
        scrollable: find.byType(Scrollable).first,
      );
      await tester.pumpAndSettle();
      await tester.enterText(bindUserField, 'ab');

      final bindBtn = find.text('绑定账号密码');
      await tester.scrollUntilVisible(
        bindBtn,
        200,
        scrollable: find.byType(Scrollable).first,
      );
      await tester.pumpAndSettle();
      await tester.tap(bindBtn);
      await tester.pumpAndSettle();

      expect(find.text('用户名需为 3 至 32 位小写字母、数字或 _.-，且以字母或数字开头'), findsOneWidget);

      final pwUser = UserProfile(
        id: 19,
        openId: '',
        username: 'pwuser',
        hasPassword: true,
        hasWeChat: false,
        nickname: '密码会员',
        avatar: '',
        status: 'normal',
        pointsBalance: 80,
        pointAccounts: const [],
        roles: const ['member'],
      );
      await auth.applyLoginResult(
        LoginResult(token: 'tok-pw', expiresIn: 3600, user: pwUser),
      );
      await tester.pumpAndSettle();

      final currentPwField = find.byKey(const Key('profile-current-password'));
      await tester.scrollUntilVisible(
        currentPwField,
        200,
        scrollable: find.byType(Scrollable).first,
      );
      await tester.pumpAndSettle();
      await tester.enterText(currentPwField, '');
      await tester.enterText(find.byKey(const Key('profile-new-password')), 'newpass123');

      final changeBtn = find.text('修改密码');
      await tester.scrollUntilVisible(
        changeBtn,
        200,
        scrollable: find.byType(Scrollable).first,
      );
      await tester.pumpAndSettle();
      await tester.tap(changeBtn);
      await tester.pumpAndSettle();

      expect(find.text('请输入当前密码'), findsOneWidget);
    });
  });
}
