import 'dart:convert';
import 'dart:math';

import 'package:shared_preferences/shared_preferences.dart';

import '../models/api_models.dart';
import 'api_errors.dart';

class PendingExchangeOperation {
  final String id;
  final String actorId;
  final int goodsId;
  final String goodsName;
  final int pricePoints;
  final int createdAt;

  const PendingExchangeOperation({
    required this.id,
    required this.actorId,
    required this.goodsId,
    required this.goodsName,
    required this.pricePoints,
    required this.createdAt,
  });

  factory PendingExchangeOperation.fromJson(Map<String, dynamic> json) {
    return PendingExchangeOperation(
      id: (json['id'] as String?) ?? '',
      actorId: '${json['actorId'] ?? ''}',
      goodsId: (json['goodsId'] as num?)?.toInt() ?? 0,
      goodsName: (json['goodsName'] as String?) ?? '',
      pricePoints: (json['pricePoints'] as num?)?.toInt() ?? 0,
      createdAt: (json['createdAt'] as num?)?.toInt() ?? 0,
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'actorId': actorId,
        'goodsId': goodsId,
        'goodsName': goodsName,
        'pricePoints': pricePoints,
        'createdAt': createdAt,
      };
}

class PendingExchangeStore {
  static const String _storagePrefix = 'dio_app_pending_ops_v1_';
  static final Random _secureRandom = Random.secure();

  static const Set<String> _nonDefinitiveCodes = {
    'idempotency_in_progress',
    'operation_result_archived',
    'missing_token',
    'invalid_token',
    'session_changed',
    'exchange_busy',
    'rate_limited',
  };

  final SharedPreferences _prefs;

  PendingExchangeStore(this._prefs);

  static String createRequestId([String prefix = 'op']) {
    final bytes = List<int>.generate(16, (_) => _secureRandom.nextInt(256));
    final hex = bytes.map((b) => b.toRadixString(16).padLeft(2, '0')).join();
    return '${prefix}_$hex';
  }

  static bool shouldDiscardOperationError(Object err) {
    if (err is! ApiException) return false;
    return err.statusCode >= 400 &&
        err.statusCode < 500 &&
        err.statusCode != 401 &&
        err.statusCode != 408 &&
        err.statusCode != 429 &&
        !_nonDefinitiveCodes.contains(err.code);
  }

  String _keyForActor(String actorId) {
    final normalized = actorId.isEmpty ? 'anonymous' : actorId;
    return '$_storagePrefix$normalized';
  }

  List<PendingExchangeOperation> list(int actorId) {
    return _readRawList('$actorId');
  }

  Future<PendingExchangeOperation> resolve(int actorId, GoodsItem goods) async {
    final actor = '$actorId';
    final current = _readRawList(actor);
    final index = current.indexWhere((item) => item.goodsId == goods.id);
    if (index >= 0) {
      final existing = current[index];
      final updated = PendingExchangeOperation(
        id: existing.id,
        actorId: actor,
        goodsId: goods.id,
        goodsName: goods.name,
        pricePoints: goods.pricePoints,
        createdAt: existing.createdAt,
      );
      final next = [
        ...current.where((item) => item.id != updated.id),
        updated,
      ];
      await _writeRawList(actor, next);
      return updated;
    }

    final created = PendingExchangeOperation(
      id: createRequestId('exchange'),
      actorId: actor,
      goodsId: goods.id,
      goodsName: goods.name,
      pricePoints: goods.pricePoints,
      createdAt: DateTime.now().millisecondsSinceEpoch,
    );
    await _writeRawList(actor, [...current, created]);
    return created;
  }

  Future<void> clear(int actorId, String operationId) async {
    if (operationId.isEmpty) return;
    final actor = '$actorId';
    final current = _readRawList(actor);
    final remaining = current.where((item) => item.id != operationId).toList();
    await _writeRawList(actor, remaining);
  }

  List<PendingExchangeOperation> _readRawList(String actor) {
    final raw = _prefs.getString(_keyForActor(actor));
    if (raw == null || raw.isEmpty) return <PendingExchangeOperation>[];
    try {
      final decoded = jsonDecode(raw);
      if (decoded is! List) return <PendingExchangeOperation>[];
      final results = <PendingExchangeOperation>[];
      for (final item in decoded) {
        if (item is Map) {
          final parsed = PendingExchangeOperation.fromJson(
            item.map((key, val) => MapEntry(key.toString(), val)),
          );
          if (parsed.id.isNotEmpty &&
              parsed.actorId == actor &&
              parsed.goodsId > 0) {
            results.add(parsed);
          }
        }
      }
      return results;
    } catch (_) {
      return <PendingExchangeOperation>[];
    }
  }

  Future<void> _writeRawList(
    String actor,
    List<PendingExchangeOperation> list,
  ) async {
    final key = _keyForActor(actor);
    if (list.isEmpty) {
      await _prefs.remove(key);
    } else {
      await _prefs.setString(
        key,
        jsonEncode(list.map((item) => item.toJson()).toList()),
      );
    }
  }
}
