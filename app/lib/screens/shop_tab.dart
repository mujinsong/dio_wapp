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
import 'goods_detail_screen.dart';
import 'order_detail_screen.dart';

class ShopTab extends StatefulWidget {
  final VoidCallback onOrderCreated;

  const ShopTab({super.key, required this.onOrderCreated});

  @override
  State<ShopTab> createState() => _ShopTabState();
}

class _ShopTabState extends State<ShopTab> {
  List<ShopGroup> _groups = [];
  int _selectedGroupId = 0;
  List<GoodsItem> _goods = [];
  String _keyword = '';
  bool _onlyBuyable = false;
  bool _loading = true;
  String? _error;
  List<PendingExchangeOperation> _pendingOps = [];
  bool _loadedOnce = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _syncPending();
    if (!_loadedOnce) {
      _loadedOnce = true;
      unawaited(_loadShopData());
    }
  }

  void _syncPending() {
    final auth = AuthScope.of(context);
    final actorId = auth.user?.id ?? 0;
    setState(() {
      _pendingOps = actorId > 0 ? auth.pendingStore.list(actorId) : [];
    });
  }

  Future<void> _loadShopData() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    final auth = AuthScope.of(context);
    try {
      final results = await Future.wait([
        auth.api.listShopGroups(),
        auth.api.listGoods(groupId: _selectedGroupId),
      ]);
      if (!mounted) return;
      final groupList = results[0] as List<ShopGroup>;
      final goodsList = results[1] as List<GoodsItem>;
      var nextGroup = _selectedGroupId;
      if (nextGroup > 0 && !groupList.any((g) => g.id == nextGroup)) {
        nextGroup = 0;
      }
      setState(() {
        _groups = groupList;
        _selectedGroupId = nextGroup;
        _goods = goodsList;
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

  List<GoodsItem> get _filteredGoods {
    final q = _keyword.trim().toLowerCase();
    return _goods.where((item) {
      if (_selectedGroupId > 0 && item.groupId != _selectedGroupId) return false;
      if (_onlyBuyable && !isGoodsBuyable(item)) return false;
      if (q.isNotEmpty) {
        final hay = '${item.name} ${item.description} ${item.groupName}'.toLowerCase();
        if (!hay.contains(q)) return false;
      }
      return true;
    }).toList();
  }

  void _openOrderDetail(int orderId) {
    Navigator.of(context).push(
      MaterialPageRoute(builder: (_) => OrderDetailScreen(orderId: orderId)),
    );
  }

  @override
  Widget build(BuildContext context) {
    final auth = AuthScope.of(context);
    final filtered = _filteredGoods;

    return RefreshIndicator(
      onRefresh: _loadShopData,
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
                    '积分商店',
                    style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800),
                  ),
                  Text(
                    '当前可用积分：${auth.user?.pointsBalance ?? 0} PTS',
                    style: tabularTextStyle.copyWith(fontSize: 13, color: DioColors.muted),
                  ),
                ],
              ),
              OutlinedButton(
                onPressed: _loading ? null : _loadShopData,
                child: const Text('刷新列表'),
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
                  onOpenOrder: _openOrderDetail,
                  onCleared: _syncPending,
                ),
              );
            },
          ),
          if (_groups.isNotEmpty) ...[
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  Padding(
                    padding: const EdgeInsets.only(right: 8),
                    child: ChoiceChip(
                      label: const Text('全部团体'),
                      selected: _selectedGroupId == 0,
                      onSelected: (_) {
                        setState(() => _selectedGroupId = 0);
                        unawaited(_loadShopData());
                      },
                    ),
                  ),
                  ..._groups.map(
                    (group) => Padding(
                      padding: const EdgeInsets.only(right: 8),
                      child: ChoiceChip(
                        label: Text(group.name),
                        selected: _selectedGroupId == group.id,
                        onSelected: (_) {
                          setState(() => _selectedGroupId = group.id);
                          unawaited(_loadShopData());
                        },
                      ),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),
          ],
          Row(
            children: [
              Expanded(
                child: TextField(
                  decoration: const InputDecoration(
                    hintText: '搜索商品名称、团体或描述...',
                    prefixIcon: Icon(Icons.search, size: 20),
                  ),
                  onChanged: (val) => setState(() => _keyword = val),
                ),
              ),
              const SizedBox(width: 10),
              FilterChip(
                label: const Text('仅可兑换'),
                selected: _onlyBuyable,
                onSelected: (val) => setState(() => _onlyBuyable = val),
              ),
            ],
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
          else if (filtered.isEmpty)
            const Card(
              child: Padding(
                padding: EdgeInsets.all(32),
                child: Center(
                  child: Text('暂无符合条件的商品', style: TextStyle(color: DioColors.muted)),
                ),
              ),
            )
          else
            ...filtered.map((item) => _buildGoodsCard(context, auth, item)),
        ],
      ),
    );
  }

  Widget _buildGoodsCard(BuildContext context, AuthController auth, GoodsItem item) {
    final pendingStart = isSalePendingStart(item);
    final buyable = isGoodsBuyable(item);
    var buttonLabel = '立即兑换';
    if (pendingStart) {
      buttonLabel = '待开售';
    } else if (item.soldOut || item.stock <= 0) {
      buttonLabel = '已兑完';
    } else if (item.limitReached) {
      buttonLabel = '已达限购';
    } else if (item.pointsBalance < item.pricePoints) {
      buttonLabel = '积分不足';
    }

    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Card(
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: () async {
            await Navigator.of(context).push(
              MaterialPageRoute(builder: (_) => GoodsDetailScreen(goodsId: item.id)),
            );
            if (!mounted) return;
            _syncPending();
            unawaited(_loadShopData());
          },
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              GoodsCoverImage(imageUrl: item.imageUrl, height: 156),
              Padding(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(item.groupName, style: const TextStyle(fontSize: 12, color: DioColors.muted)),
                        Text('余 ${item.stock} 件', style: tabularTextStyle.copyWith(fontSize: 12, color: DioColors.muted)),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      item.name,
                      style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: DioColors.ink),
                    ),
                    if (item.description.isNotEmpty) ...[
                      const SizedBox(height: 4),
                      Text(
                        item.description,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontSize: 13, color: DioColors.muted),
                      ),
                    ],
                    if (pendingStart && item.saleStartsAt != null) ...[
                      const SizedBox(height: 6),
                      StatusBadge.forOrderStatus('pending', '开售：${formatDateTime(item.saleStartsAt)}'),
                    ],
                    if (item.purchaseLimitPerUser > 0) ...[
                      const SizedBox(height: 4),
                      Text(
                        '限购 ${item.userExchangeCount}/${item.purchaseLimitPerUser}（${item.purchaseLimitHours}h）',
                        style: tabularTextStyle.copyWith(fontSize: 12, color: DioColors.muted),
                      ),
                    ],
                    const SizedBox(height: 10),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        RichText(
                          text: TextSpan(
                            text: '${item.pricePoints}',
                            style: tabularTextStyle.copyWith(
                              fontSize: 20,
                              fontWeight: FontWeight.w900,
                              color: DioColors.ink,
                            ),
                            children: const [
                              TextSpan(
                                text: ' PTS',
                                style: TextStyle(fontSize: 12, color: DioColors.muted, fontWeight: FontWeight.w700),
                              ),
                            ],
                          ),
                        ),
                        FilledButton(
                          onPressed: !buyable
                              ? null
                              : () {
                                  unawaited(
                                    runExchangeConfirmation(
                                      context: context,
                                      auth: auth,
                                      goods: item,
                                      onRefreshCatalog: _loadShopData,
                                      onSuccessOrder: (orderId) {
                                        widget.onOrderCreated();
                                        _openOrderDetail(orderId);
                                      },
                                      onPendingChanged: _syncPending,
                                      onError: (msg) => setState(() => _error = msg),
                                    ),
                                  );
                                },
                          child: Text(buttonLabel),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
