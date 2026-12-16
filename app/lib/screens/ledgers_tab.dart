import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../models/api_models.dart';
import '../services/auth_controller.dart';
import '../utils/formatters.dart';
import '../widgets/dio_theme.dart';

class LedgersTab extends StatefulWidget {
  const LedgersTab({super.key});

  @override
  State<LedgersTab> createState() => _LedgersTabState();
}

class _LedgersTabState extends State<LedgersTab> {
  String _filter = 'all'; // all | income | expense
  List<PointLedger> _items = [];
  int _cursor = 0;
  bool _hasMore = false;
  bool _loading = true;
  bool _loadingMore = false;
  String? _error;
  bool _loadedOnce = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!_loadedOnce) {
      _loadedOnce = true;
      unawaited(_loadPage(reset: true));
    }
  }

  Future<void> _loadPage({required bool reset}) async {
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
      final page = await auth.api.listMyLedgers(
        cursor: reset ? 0 : _cursor,
        limit: 20,
      );
      if (!mounted) return;
      setState(() {
        _cursor = page.nextCursor;
        _hasMore = page.hasMore;
        _items = reset ? page.items : [..._items, ...page.items];
        _loading = false;
        _loadingMore = false;
      });
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _loadingMore = false;
        _error = err.toString();
      });
    }
  }

  Future<void> _refreshAll() async {
    final auth = AuthScope.of(context);
    await Future.wait([
      auth.refreshMe().catchError((_) => null),
      _loadPage(reset: true),
    ]);
  }

  List<PointLedger> get _visibleItems {
    if (_filter == 'income') {
      return _items.where((item) => item.deltaPoints > 0).toList();
    }
    if (_filter == 'expense') {
      return _items.where((item) => item.deltaPoints < 0).toList();
    }
    return _items;
  }

  @override
  Widget build(BuildContext context) {
    final auth = AuthScope.of(context);
    final visible = _visibleItems;

    return RefreshIndicator(
      onRefresh: _refreshAll,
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
                    '积分明细',
                    style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800),
                  ),
                  Text(
                    '当前余额：${auth.user?.pointsBalance ?? 0} PTS',
                    style: tabularTextStyle.copyWith(fontSize: 13, color: DioColors.muted),
                  ),
                ],
              ),
              OutlinedButton(
                onPressed: _loading ? null : _refreshAll,
                child: const Text('刷新'),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              for (final entry in const [
                MapEntry('all', '全部'),
                MapEntry('income', '收入'),
                MapEntry('expense', '支出'),
              ])
                Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: ChoiceChip(
                    label: Text(entry.value),
                    selected: _filter == entry.key,
                    onSelected: (_) => setState(() => _filter = entry.key),
                  ),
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
          else if (visible.isEmpty)
            const Card(
              child: Padding(
                padding: EdgeInsets.all(32),
                child: Center(
                  child: Text('暂无匹配的积分变动记录', style: TextStyle(color: DioColors.muted)),
                ),
              ),
            )
          else ...[
            ...visible.map((item) {
              final positive = item.deltaPoints >= 0;
              return Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: Card(
                  child: Padding(
                    padding: const EdgeInsets.all(14),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text(
                              ledgerTitle(item),
                              style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w800),
                            ),
                            Text(
                              positive ? '+${item.deltaPoints}' : '${item.deltaPoints}',
                              style: tabularTextStyle.copyWith(
                                fontSize: 18,
                                fontWeight: FontWeight.w900,
                                color: positive ? DioColors.green : DioColors.ink,
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 6),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text(
                              item.groupName.isNotEmpty
                                  ? item.groupName
                                  : (item.agencyName.isNotEmpty ? item.agencyName : '事务所积分'),
                              style: const TextStyle(fontSize: 13, color: DioColors.muted),
                            ),
                            Text(
                              '变动后余额 ${item.afterPoints} PTS',
                              style: tabularTextStyle.copyWith(fontSize: 12, color: DioColors.muted),
                            ),
                          ],
                        ),
                        const SizedBox(height: 4),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Expanded(
                              child: Text(
                                item.remark.isNotEmpty ? item.remark : '无备注',
                                style: const TextStyle(fontSize: 12, color: DioColors.muted),
                              ),
                            ),
                            Text(
                              formatDateTime(item.createdAt),
                              style: tabularTextStyle.copyWith(fontSize: 12, color: DioColors.muted),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
              );
            }),
            if (_hasMore)
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: OutlinedButton(
                  onPressed: _loadingMore ? null : () => _loadPage(reset: false),
                  child: Text(_loadingMore ? '加载中...' : '加载更多'),
                ),
              ),
          ],
        ],
      ),
    );
  }
}
