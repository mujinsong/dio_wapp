int _asInt(Object? value, [int fallback = 0]) {
  if (value is int) return value;
  if (value is num) return value.toInt();
  if (value is String) return int.tryParse(value) ?? fallback;
  return fallback;
}

bool _asBool(Object? value, [bool fallback = false]) {
  if (value is bool) return value;
  return fallback;
}

String _asString(Object? value, [String fallback = '']) {
  if (value is String) return value;
  return fallback;
}

DateTime? _asDateTime(Object? value) {
  if (value is String && value.isNotEmpty) {
    return DateTime.tryParse(value);
  }
  return null;
}

Map<String, dynamic> _asMap(Object? value) {
  if (value is Map<String, dynamic>) return value;
  if (value is Map) {
    return value.map((key, val) => MapEntry(key.toString(), val));
  }
  return <String, dynamic>{};
}

List<dynamic> _asList(Object? value) {
  if (value is List<dynamic>) return value;
  return <dynamic>[];
}

class AgencyPoint {
  final int agencyId;
  final String agencyName;
  final int balance;

  const AgencyPoint({
    required this.agencyId,
    required this.agencyName,
    required this.balance,
  });

  factory AgencyPoint.fromJson(Map<String, dynamic> json) {
    return AgencyPoint(
      agencyId: _asInt(json['agency_id']),
      agencyName: _asString(json['agency_name']),
      balance: _asInt(json['balance']),
    );
  }

  Map<String, dynamic> toJson() => {
        'agency_id': agencyId,
        'agency_name': agencyName,
        'balance': balance,
      };
}

class UserProfile {
  final int id;
  final String openId;
  final String username;
  final bool hasPassword;
  final bool hasWeChat;
  final String nickname;
  final String avatar;
  final String status;
  final int pointsBalance;
  final List<AgencyPoint> pointAccounts;
  final List<String> roles;

  const UserProfile({
    required this.id,
    required this.openId,
    required this.username,
    required this.hasPassword,
    required this.hasWeChat,
    required this.nickname,
    required this.avatar,
    required this.status,
    required this.pointsBalance,
    required this.pointAccounts,
    required this.roles,
  });

  factory UserProfile.fromJson(Map<String, dynamic> json) {
    final accounts = _asList(json['point_accounts'])
        .map((item) => AgencyPoint.fromJson(_asMap(item)))
        .toList();
    final roles = _asList(json['roles']).map((item) => item.toString()).toList();
    return UserProfile(
      id: _asInt(json['id']),
      openId: _asString(json['openid']),
      username: _asString(json['username']),
      hasPassword: _asBool(json['has_password']),
      hasWeChat: _asBool(json['has_wechat']),
      nickname: _asString(json['nickname']),
      avatar: _asString(json['avatar']),
      status: _asString(json['status']),
      pointsBalance: _asInt(json['points_balance']),
      pointAccounts: accounts,
      roles: roles,
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'openid': openId,
        if (username.isNotEmpty) 'username': username,
        'has_password': hasPassword,
        'has_wechat': hasWeChat,
        'nickname': nickname,
        'avatar': avatar,
        'status': status,
        'points_balance': pointsBalance,
        'point_accounts': pointAccounts.map((item) => item.toJson()).toList(),
        'roles': roles,
      };
}

class LoginResult {
  final String token;
  final int expiresIn;
  final UserProfile user;

  const LoginResult({
    required this.token,
    required this.expiresIn,
    required this.user,
  });

  factory LoginResult.fromJson(Map<String, dynamic> json) {
    return LoginResult(
      token: _asString(json['token']),
      expiresIn: _asInt(json['expires_in']),
      user: UserProfile.fromJson(_asMap(json['user'])),
    );
  }
}

class WebLoginQrCode {
  final String ticket;
  final String payload;
  final String qrImage;
  final DateTime? expiresAt;

  const WebLoginQrCode({
    required this.ticket,
    required this.payload,
    required this.qrImage,
    required this.expiresAt,
  });

  factory WebLoginQrCode.fromJson(Map<String, dynamic> json) {
    return WebLoginQrCode(
      ticket: _asString(json['ticket']),
      payload: _asString(json['payload']),
      qrImage: _asString(json['qr_image']),
      expiresAt: _asDateTime(json['expires_at']),
    );
  }
}

class WebLoginPollResult {
  final String status;
  final DateTime? expiresAt;
  final String token;
  final int expiresIn;
  final UserProfile? user;

  const WebLoginPollResult({
    required this.status,
    required this.expiresAt,
    required this.token,
    required this.expiresIn,
    required this.user,
  });

  factory WebLoginPollResult.fromJson(Map<String, dynamic> json) {
    final userRaw = json['user'];
    return WebLoginPollResult(
      status: _asString(json['status']),
      expiresAt: _asDateTime(json['expires_at']),
      token: _asString(json['token']),
      expiresIn: _asInt(json['expires_in']),
      user: userRaw == null ? null : UserProfile.fromJson(_asMap(userRaw)),
    );
  }
}

class IdentityQrCode {
  final String token;
  final String payload;
  final String qrImage;
  final DateTime? expiresAt;

  const IdentityQrCode({
    required this.token,
    required this.payload,
    required this.qrImage,
    required this.expiresAt,
  });

  factory IdentityQrCode.fromJson(Map<String, dynamic> json) {
    return IdentityQrCode(
      token: _asString(json['token']),
      payload: _asString(json['payload']),
      qrImage: _asString(json['qr_image']),
      expiresAt: _asDateTime(json['expires_at']),
    );
  }
}

class PointLedger {
  final int id;
  final int agencyId;
  final String agencyName;
  final int groupId;
  final String groupName;
  final int beforePoints;
  final int deltaPoints;
  final int afterPoints;
  final String type;
  final String remark;
  final DateTime? createdAt;

  const PointLedger({
    required this.id,
    required this.agencyId,
    required this.agencyName,
    required this.groupId,
    required this.groupName,
    required this.beforePoints,
    required this.deltaPoints,
    required this.afterPoints,
    required this.type,
    required this.remark,
    required this.createdAt,
  });

  factory PointLedger.fromJson(Map<String, dynamic> json) {
    return PointLedger(
      id: _asInt(json['id']),
      agencyId: _asInt(json['agency_id']),
      agencyName: _asString(json['agency_name']),
      groupId: _asInt(json['group_id']),
      groupName: _asString(json['group_name']),
      beforePoints: _asInt(json['before_points']),
      deltaPoints: _asInt(json['delta_points']),
      afterPoints: _asInt(json['after_points']),
      type: _asString(json['type']),
      remark: _asString(json['remark']),
      createdAt: _asDateTime(json['created_at']),
    );
  }
}

class PointLedgerPage {
  final List<PointLedger> items;
  final int nextCursor;
  final bool hasMore;

  const PointLedgerPage({
    required this.items,
    required this.nextCursor,
    required this.hasMore,
  });

  factory PointLedgerPage.fromJson(Map<String, dynamic> json) {
    return PointLedgerPage(
      items: _asList(json['items'])
          .map((item) => PointLedger.fromJson(_asMap(item)))
          .toList(),
      nextCursor: _asInt(json['next_cursor']),
      hasMore: _asBool(json['has_more']),
    );
  }
}

class ShopGroup {
  final int id;
  final int agencyId;
  final String agencyName;
  final String name;
  final String description;
  final int sort;

  const ShopGroup({
    required this.id,
    required this.agencyId,
    required this.agencyName,
    required this.name,
    required this.description,
    required this.sort,
  });

  factory ShopGroup.fromJson(Map<String, dynamic> json) {
    return ShopGroup(
      id: _asInt(json['id']),
      agencyId: _asInt(json['agency_id']),
      agencyName: _asString(json['agency_name']),
      name: _asString(json['name']),
      description: _asString(json['description']),
      sort: _asInt(json['sort']),
    );
  }
}

class GoodsItem {
  final int id;
  final int agencyId;
  final String agencyName;
  final int groupId;
  final String groupName;
  final String name;
  final String description;
  final String imageUrl;
  final int pricePoints;
  final int stock;
  final int purchaseLimitPerUser;
  final int purchaseLimitHours;
  final DateTime? saleStartsAt;
  final bool purchaseLimitActive;
  final int userExchangeCount;
  final bool limitReached;
  final String status;
  final int sort;
  final bool soldOut;
  final int pointsBalance;

  const GoodsItem({
    required this.id,
    required this.agencyId,
    required this.agencyName,
    required this.groupId,
    required this.groupName,
    required this.name,
    required this.description,
    required this.imageUrl,
    required this.pricePoints,
    required this.stock,
    required this.purchaseLimitPerUser,
    required this.purchaseLimitHours,
    required this.saleStartsAt,
    required this.purchaseLimitActive,
    required this.userExchangeCount,
    required this.limitReached,
    required this.status,
    required this.sort,
    required this.soldOut,
    required this.pointsBalance,
  });

  factory GoodsItem.fromJson(Map<String, dynamic> json) {
    return GoodsItem(
      id: _asInt(json['id']),
      agencyId: _asInt(json['agency_id']),
      agencyName: _asString(json['agency_name']),
      groupId: _asInt(json['group_id']),
      groupName: _asString(json['group_name']),
      name: _asString(json['name']),
      description: _asString(json['description']),
      imageUrl: _asString(json['image_url']),
      pricePoints: _asInt(json['price_points']),
      stock: _asInt(json['stock']),
      purchaseLimitPerUser: _asInt(json['purchase_limit_per_user']),
      purchaseLimitHours: _asInt(json['purchase_limit_hours']),
      saleStartsAt: _asDateTime(json['sale_starts_at']),
      purchaseLimitActive: _asBool(json['purchase_limit_active']),
      userExchangeCount: _asInt(json['user_exchange_count']),
      limitReached: _asBool(json['limit_reached']),
      status: _asString(json['status']),
      sort: _asInt(json['sort']),
      soldOut: _asBool(json['sold_out']),
      pointsBalance: _asInt(json['points_balance']),
    );
  }
}

class ExchangeOrder {
  final int id;
  final String orderNo;
  final int agencyId;
  final String agencyName;
  final int groupId;
  final String groupName;
  final int goodsId;
  final String goodsName;
  final int pointsCost;
  final String status;
  final int redeemedBy;
  final DateTime? redeemedAt;
  final DateTime? canceledAt;
  final DateTime? expiresAt;
  final DateTime? expiredAt;
  final DateTime? createdAt;

  const ExchangeOrder({
    required this.id,
    required this.orderNo,
    required this.agencyId,
    required this.agencyName,
    required this.groupId,
    required this.groupName,
    required this.goodsId,
    required this.goodsName,
    required this.pointsCost,
    required this.status,
    required this.redeemedBy,
    required this.redeemedAt,
    required this.canceledAt,
    required this.expiresAt,
    required this.expiredAt,
    required this.createdAt,
  });

  factory ExchangeOrder.fromJson(Map<String, dynamic> json) {
    return ExchangeOrder(
      id: _asInt(json['id']),
      orderNo: _asString(json['order_no']),
      agencyId: _asInt(json['agency_id']),
      agencyName: _asString(json['agency_name']),
      groupId: _asInt(json['group_id']),
      groupName: _asString(json['group_name']),
      goodsId: _asInt(json['goods_id']),
      goodsName: _asString(json['goods_name']),
      pointsCost: _asInt(json['points_cost']),
      status: _asString(json['status']),
      redeemedBy: _asInt(json['redeemed_by']),
      redeemedAt: _asDateTime(json['redeemed_at']),
      canceledAt: _asDateTime(json['canceled_at']),
      expiresAt: _asDateTime(json['expires_at']),
      expiredAt: _asDateTime(json['expired_at']),
      createdAt: _asDateTime(json['created_at']),
    );
  }
}

class ExchangeOrderPage {
  final List<ExchangeOrder> items;
  final int nextCursor;
  final bool hasMore;
  final int pendingCount;

  const ExchangeOrderPage({
    required this.items,
    required this.nextCursor,
    required this.hasMore,
    required this.pendingCount,
  });

  factory ExchangeOrderPage.fromJson(Map<String, dynamic> json) {
    return ExchangeOrderPage(
      items: _asList(json['items'])
          .map((item) => ExchangeOrder.fromJson(_asMap(item)))
          .toList(),
      nextCursor: _asInt(json['next_cursor']),
      hasMore: _asBool(json['has_more']),
      pendingCount: _asInt(json['pending_count']),
    );
  }
}

class ExchangeResult {
  final int agencyId;
  final ExchangeOrder order;
  final int beforePoints;
  final int afterPoints;
  final int remainingStock;
  final int userExchangeCount;

  const ExchangeResult({
    required this.agencyId,
    required this.order,
    required this.beforePoints,
    required this.afterPoints,
    required this.remainingStock,
    required this.userExchangeCount,
  });

  factory ExchangeResult.fromJson(Map<String, dynamic> json) {
    return ExchangeResult(
      agencyId: _asInt(json['agency_id']),
      order: ExchangeOrder.fromJson(_asMap(json['order'])),
      beforePoints: _asInt(json['before_points']),
      afterPoints: _asInt(json['after_points']),
      remainingStock: _asInt(json['remaining_stock']),
      userExchangeCount: _asInt(json['user_exchange_count']),
    );
  }
}

class ExchangeRecovery {
  final bool completed;
  final String requestId;
  final int goodsId;
  final ExchangeOrder? order;

  const ExchangeRecovery({
    required this.completed,
    required this.requestId,
    required this.goodsId,
    required this.order,
  });

  factory ExchangeRecovery.fromJson(Map<String, dynamic> json) {
    final orderRaw = json['order'];
    return ExchangeRecovery(
      completed: _asBool(json['completed']),
      requestId: _asString(json['request_id']),
      goodsId: _asInt(json['goods_id']),
      order: orderRaw == null ? null : ExchangeOrder.fromJson(_asMap(orderRaw)),
    );
  }
}

class RedeemQrCode {
  final String token;
  final String payload;
  final String qrImage;
  final int orderId;
  final String orderNo;
  final String goodsName;
  final DateTime? createdAt;

  const RedeemQrCode({
    required this.token,
    required this.payload,
    required this.qrImage,
    required this.orderId,
    required this.orderNo,
    required this.goodsName,
    required this.createdAt,
  });

  factory RedeemQrCode.fromJson(Map<String, dynamic> json) {
    return RedeemQrCode(
      token: _asString(json['token']),
      payload: _asString(json['payload']),
      qrImage: _asString(json['qr_image']),
      orderId: _asInt(json['order_id']),
      orderNo: _asString(json['order_no']),
      goodsName: _asString(json['goods_name']),
      createdAt: _asDateTime(json['created_at']),
    );
  }
}

class CancelOrderResult {
  final ExchangeOrder order;
  final int beforePoints;
  final int afterPoints;
  final int restoredStock;
  final int refundLedgerId;

  const CancelOrderResult({
    required this.order,
    required this.beforePoints,
    required this.afterPoints,
    required this.restoredStock,
    required this.refundLedgerId,
  });

  factory CancelOrderResult.fromJson(Map<String, dynamic> json) {
    return CancelOrderResult(
      order: ExchangeOrder.fromJson(_asMap(json['order'])),
      beforePoints: _asInt(json['before_points']),
      afterPoints: _asInt(json['after_points']),
      restoredStock: _asInt(json['restored_stock']),
      refundLedgerId: _asInt(json['refund_ledger_id']),
    );
  }
}
