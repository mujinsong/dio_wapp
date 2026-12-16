import 'dart:convert';
import 'dart:typed_data';

import '../models/api_models.dart';

String greetingByHour([DateTime? now]) {
  final hour = (now ?? DateTime.now()).hour;
  if (hour < 6) return '凌晨好';
  if (hour < 12) return '上午好';
  if (hour < 14) return '中午好';
  if (hour < 18) return '下午好';
  return '晚上好';
}

String displayNameForUser(UserProfile? user) {
  if (user == null) return '未登录';
  if (user.nickname.trim().isNotEmpty) return user.nickname.trim();
  if (user.username.trim().isNotEmpty) return user.username.trim();
  return user.hasWeChat ? '微信用户' : '会员 #${user.id}';
}

String formatDateTime(DateTime? raw) {
  if (raw == null) return '-';
  final local = raw.toLocal();
  String pad(int n) => n.toString().padLeft(2, '0');
  return '${local.year}-${pad(local.month)}-${pad(local.day)} ${pad(local.hour)}:${pad(local.minute)}';
}

String formatRemaining(Duration remaining) {
  if (remaining.inMilliseconds <= 0) return '00:00';
  final totalSeconds = (remaining.inMilliseconds / 1000).ceil();
  final hours = totalSeconds ~/ 3600;
  final minutes = (totalSeconds % 3600) ~/ 60;
  final seconds = totalSeconds % 60;
  String pad(int n) => n.toString().padLeft(2, '0');
  if (hours > 0) {
    return '$hours小时 ${pad(minutes)}分 ${pad(seconds)}秒';
  }
  return '${pad(minutes)}:${pad(seconds)}';
}

String safeImageUrl(String? raw) {
  final trimmed = (raw ?? '').trim();
  if (trimmed.isEmpty) return '';
  final uri = Uri.tryParse(trimmed);
  if (uri == null || uri.host.isEmpty) return '';
  if (uri.scheme != 'http' && uri.scheme != 'https') return '';
  return uri.toString();
}

Uint8List? decodeDataUrlImage(String? raw) {
  final trimmed = (raw ?? '').trim();
  if (trimmed.isEmpty) return null;
  final commaIndex = trimmed.indexOf(',');
  final payload = commaIndex >= 0 ? trimmed.substring(commaIndex + 1) : trimmed;
  try {
    return base64Decode(payload);
  } catch (_) {
    return null;
  }
}

const Map<String, String> _orderStatusLabels = {
  'pending': '待核销',
  'redeemed': '已核销',
  'canceled': '已取消',
  'expired': '已过期',
};

String orderStatusLabel(String status) {
  if (status.isEmpty) return '-';
  return _orderStatusLabels[status] ?? status;
}

const Map<String, String> _ledgerTypeNames = {
  'staff_add': '现场积分入账',
  'exchange_cost': '兑换商品',
  'order_refund': '订单取消退款',
  'admin_adjust': '管理员积分纠错',
  'grant_reversal': '积分冲正',
};

String ledgerTitle(PointLedger ledger) {
  if (ledger.type == 'order_refund' && ledger.remark.contains('超时')) {
    return '订单超时退款';
  }
  return _ledgerTypeNames[ledger.type] ?? '积分变动';
}

bool isSalePendingStart(GoodsItem goods, [DateTime? now]) {
  final start = goods.saleStartsAt;
  if (start == null) return false;
  return start.isAfter(now ?? DateTime.now());
}

bool isGoodsBuyable(GoodsItem goods, [DateTime? now]) {
  return goods.status == 'on_sale' &&
      !goods.soldOut &&
      goods.stock > 0 &&
      !goods.limitReached &&
      !isSalePendingStart(goods, now) &&
      goods.pointsBalance >= goods.pricePoints;
}

final RegExp _usernamePattern = RegExp(r'^[a-z0-9][a-z0-9_.-]{2,31}$');

String? validateUsernameInput(String raw) {
  final normalized = raw.trim().toLowerCase();
  if (!_usernamePattern.hasMatch(normalized)) {
    return '用户名需为 3 至 32 位小写字母、数字或 _.-，且以字母或数字开头';
  }
  return null;
}

String? validatePasswordInput(String password) {
  if (password.length < 8 || password.length > 72) {
    return '密码长度需在 8 至 72 位之间';
  }
  final hasLetter = RegExp(r'[a-zA-Z]').hasMatch(password);
  final hasDigit = RegExp(r'[0-9]').hasMatch(password);
  if (!hasLetter || !hasDigit) {
    return '密码需同时包含字母和数字';
  }
  return null;
}
