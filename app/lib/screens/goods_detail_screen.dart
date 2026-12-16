import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../models/api_models.dart';
import '../services/auth_controller.dart';
import '../services/pending_exchange_store.dart';
import '../utils/formatters.dart';
import '../widgets/dio_theme.dart';
import '../widgets/exchange_coordinator.dart';
import '../widgets/goods_image.dart';
import '../widgets/recovery_dialog.dart';
import 'order_detail_screen.dart';

class GoodsDetailScreen extends StatefulWidget {
  final int goodsId;

  const GoodsDetailScreen({super.key, required this.goodsId});

  @override
  State<GoodsDetailScreen> createState() => _GoodsDetailScreenState();
}

class _GoodsDetailScreenState extends State<GoodsDetailScreen> {
  GoodsItem? _goods;
  bool _loading = true;
  String? _error;
  PendingExchangeOperation? _matchingPending;
  bool _loadedOnce = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _syncPending();
    if (!_loadedOnce) {
      _loadedOnce = true;
      unawaited(_loadDetail());
    }
  }

  void _syncPending() {
    final auth = AuthScope.of(context);
    final actorId = auth.user?.id ?? 0;
    final list = actorId > 0 ? auth.pendingStore.list(actorId) : <PendingExchangeOperation>[];
    final match = list.where((op) => op.goodsId == widget.goodsId).firstOrNull;
    setState(() => _matchingPending = match);
  }

  Future<void> _loadDetail() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    final auth = AuthScope.of(context);
    try {
      final detail = await auth.api.getGoods(widget.goodsId);
      if (!mounted) return;
      setState(() {
        _goods = detail;
        _loading = false;
      });
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = err.toString();
      });
    }
  }

  void _openOrder(int orderId) {
    Navigator.of(context).pushReplacement(
      MaterialPageRoute(builder: (_) => OrderDetailScreen(orderId: orderId)),
    );
  }

  @override
  Widget build(BuildContext context) {
    final auth = AuthScope.of(context);
    final goods = _goods;

    return Scaffold(
      appBar: AppBar(
        title: const Text('商品详情'),
        actions: [
          IconButton(
            onPressed: _loading ? null : _loadDetail,
            icon: const Icon(Icons.refresh),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _loadDetail,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            if (_matchingPending != null)
              PendingRecoveryBanner(
                pendingOps: [_matchingPending!],
                onInspect: () {
                  unawaited(
                    showRecoveryDialog(
                      context: context,
                      auth: auth,
                      operation: _matchingPending!,
                      onOpenOrder: _openOrder,
                      onCleared: _syncPending,
                    ),
                  );
                },
              ),
            if (_error != null) ...[
              AlertBanner(message: _error!),
              const SizedBox(height: 12),
            ],
            if (_loading && goods == null)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 48),
                child: Center(child: CircularProgressIndicator()),
              )
            else if (goods != null)
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      GoodsCoverImage(
                        imageUrl: goods.imageUrl,
                        height: 220,
                        borderRadius: BorderRadius.circular(10),
                      ),
                      const SizedBox(height: 14),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          StatusBadge.forOrderStatus('redeemed', goods.groupName),
                          Text(
                            '当前余额：${goods.pointsBalance} PTS',
                            style: tabularTextStyle.copyWith(fontSize: 12, color: DioColors.muted),
                          ),
                        ],
                      ),
                      const SizedBox(height: 10),
                      Text(
                        goods.name,
                        style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w900, color: DioColors.ink),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        goods.description.isNotEmpty ? goods.description : '暂无商品详细说明',
                        style: const TextStyle(fontSize: 14, color: DioColors.muted),
                      ),
                      const Divider(height: 28),
                      _kvRow('兑换所需积分', '${goods.pricePoints} PTS'),
                      _kvRow('剩余库存', '${goods.stock} 件'),
                      if (goods.purchaseLimitPerUser > 0)
                        _kvRow(
                          '限购规则',
                          '每 ${goods.purchaseLimitHours} 小时限 ${goods.purchaseLimitPerUser} 件（已兑 ${goods.userExchangeCount} 件）',
                        ),
                      if (goods.saleStartsAt != null)
                        _kvRow('开售时间', formatDateTime(goods.saleStartsAt)),
                      const SizedBox(height: 18),
                      SizedBox(
                        width: double.infinity,
                        child: FilledButton(
                          onPressed: !isGoodsBuyable(goods)
                              ? null
                              : () {
                                  unawaited(
                                    runExchangeConfirmation(
                                      context: context,
                                      auth: auth,
                                      goods: goods,
                                      onRefreshCatalog: _loadDetail,
                                      onSuccessOrder: _openOrder,
                                      onPendingChanged: _syncPending,
                                      onError: (msg) => setState(() => _error = msg),
                                    ),
                                  );
                                },
                          child: Text(
                            isSalePendingStart(goods)
                                ? '尚未开售'
                                : goods.soldOut || goods.stock <= 0
                                    ? '已兑完'
                                    : goods.limitReached
                                        ? '已达到限购次数'
                                        : goods.pointsBalance < goods.pricePoints
                                            ? '积分不足'
                                            : '确认用 ${goods.pricePoints} 积分兑换',
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }

  Widget _kvRow(String label, String value) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(label, style: const TextStyle(color: DioColors.muted, fontSize: 14)),
          const SizedBox(width: 12),
          Flexible(
            child: Text(
              value,
              textAlign: TextAlign.right,
              style: tabularTextStyle.copyWith(fontWeight: FontWeight.w700, fontSize: 14),
            ),
          ),
        ],
      ),
    );
  }
}
