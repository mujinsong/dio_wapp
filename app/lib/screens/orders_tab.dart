import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../models/api_models.dart';
import '../services/auth_controller.dart';
import '../services/pending_exchange_store.dart';
import '../utils/formatters.dart';
import '../widgets/dio_theme.dart';
import '../widgets/recovery_dialog.dart';
import 'order_detail_screen.dart';

class OrdersTab extends StatefulWidget {
  final ValueChanged<int> onPendingCountChanged;

  const OrdersTab({super.key, required this.onPendingCountChanged});

  @override
  State<OrdersTab> createState() => _OrdersTabState();
}

class _OrdersTabState extends State<OrdersTab> {
  static const List<MapEntry<String, String>> _tabs = [
    MapEntry('all', '全部'),
    MapEntry('pending', '待核销'),
    MapEntry('redeemed', '已核销'),
    MapEntry('canceled', '已取消'),
    MapEntry('expired', '已过期'),
  ];

  String _status = 'all';
  List<ExchangeOrder> _items = [];
  int _cursor = 0;
  bool _hasMore = false;
  int _pendingCount = 0;
  bool _loading = true;
  bool _loadingMore = false;
  String? _error;
  List<PendingExchangeOperation> _pendingOps = [];
  bool _loadedOnce = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _syncPending();
    if (!_loadedOnce) {
      _loadedOnce = true;
      unawaited(_loadOrders(reset: true));
    }
  }

  void _syncPending() {
    final auth = AuthScope.of(context);
    final actorId = auth.user?.id ?? 0;
    setState(() {
      _pendingOps = actorId > 0 ? auth.pendingStore.list(actorId) : [];
    });
  }

  Future<void> _loadOrders({required bool reset}) async {
    if (reset) {
      setState(() {
        _loading = true;
        _error = null;
      });
    } else {
      if (_loadingMore || !_hasMore) return;
      setState(() => _loadingMore = true);
    }

    final auth = AuthScope.of(context);
    try {
      final page = await auth.api.listOrders(
        status: _status,
        cursor: reset ? 0 : _cursor,
        limit: 20,
      );
      if (!mounted) return;
      setState(() {
        _pendingCount = page.pendingCount;
        _cursor = page.nextCursor;
        _hasMore = page.hasMore;
        _items = reset ? page.items : [..._items, ...page.items];
        _loading = false;
        _loadingMore = false;
      });
      widget.onPendingCountChanged(page.pendingCount);
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _loadingMore = false;
        _error = err.toString();
      });
    }
  }

  Future<void> _openOrder(int orderId) async {
    await Navigator.of(context).push(
      MaterialPageRoute(builder: (_) => OrderDetailScreen(orderId: orderId)),
    );
    if (!mounted) return;
    _syncPending();
    unawaited(_loadOrders(reset: true));
  }

  @override
  Widget build(BuildContext context) {
    final auth = AuthScope.of(context);

    return RefreshIndicator(
      onRefresh: () => _loadOrders(reset: true),
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    '我的兑换订单',
                    style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800),
                  ),
                  Text(
                    _pendingCount > 0 ? '当前有 $_pendingCount 笔订单待现场核销' : '点击订单查看核销码或取消订单',
                    style: tabularTextStyle.copyWith(fontSize: 13, color: DioColors.muted),
                  ),
                ],
              ),
              OutlinedButton(
                onPressed: _loading ? null : () => _loadOrders(reset: true),
                child: const Text('刷新'),
              ),
            ],
          ),
          const SizedBox(height: 14),
          PendingRecoveryBanner(
            pendingOps: _pendingOps,
            onInspect: () {
              if (_pendingOps.isEmpty) return;
              unawaited(
                showRecoveryDialog(
                  context: context,
                  auth: auth,
                  operation: _pendingOps.first,
                  onOpenOrder: _openOrder,
                  onCleared: _syncPending,
                ),
              );
            },
          ),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: _tabs.map((entry) {
                final label = entry.key == 'pending' && _pendingCount > 0
                    ? '${entry.value} ($_pendingCount)'
                    : entry.value;
                return Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: ChoiceChip(
                    label: Text(label),
                    selected: _status == entry.key,
                    onSelected: (_) {
                      setState(() => _status = entry.key);
                      unawaited(_loadOrders(reset: true));
                    },
                  ),
                );
              }).toList(),
            ),
          ),
          const SizedBox(height: 14),
          if (_error != null) ...[
            AlertBanner(message: _error!),
            const SizedBox(height: 12),
          ],
          if (_loading)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 48),
              child: Center(child: CircularProgressIndicator()),
            )
          else if (_items.isEmpty)
            const Card(
              child: Padding(
                padding: EdgeInsets.all(32),
                child: Center(
                  child: Text('暂无兑换订单', style: TextStyle(color: DioColors.muted)),
                ),
              ),
            )
          else ...[
            ..._items.map(
              (order) => Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: Card(
                  child: InkWell(
                    borderRadius: BorderRadius.circular(12),
                    onTap: () => _openOrder(order.id),
                    child: Padding(
                      padding: const EdgeInsets.all(14),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Expanded(
                                child: Text(
                                  order.goodsName,
                                  style: const TextStyle(
                                    fontSize: 15,
                                    fontWeight: FontWeight.w800,
                                    color: DioColors.ink,
                                  ),
                                ),
                              ),
                              StatusBadge.forOrderStatus(
                                order.status,
                                orderStatusLabel(order.status),
                              ),
                            ],
                          ),
                          const SizedBox(height: 8),
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Text(
                                '单号 ${order.orderNo}',
                                style: tabularTextStyle.copyWith(fontSize: 12, color: DioColors.muted),
                              ),
                              Text(
                                '-${order.pointsCost} PTS',
                                style: tabularTextStyle.copyWith(
                                  fontSize: 14,
                                  fontWeight: FontWeight.w800,
                                  color: DioColors.ink,
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 4),
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Text(
                                order.groupName,
                                style: const TextStyle(fontSize: 12, color: DioColors.muted),
                              ),
                              Text(
                                formatDateTime(order.createdAt),
                                style: tabularTextStyle.copyWith(fontSize: 12, color: DioColors.muted),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ),
            if (_hasMore)
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: OutlinedButton(
                  onPressed: _loadingMore ? null : () => _loadOrders(reset: false),
                  child: Text(_loadingMore ? '加载中...' : '加载更多'),
                ),
              ),
          ],
        ],
      ),
    );
  }
}
