import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';

import '../models/api_models.dart';
import '../services/auth_controller.dart';
import '../services/pending_exchange_store.dart';
import '../utils/formatters.dart';
import '../widgets/dio_theme.dart';

class OrderDetailScreen extends StatefulWidget {
  final int orderId;

  const OrderDetailScreen({super.key, required this.orderId});

  @override
  State<OrderDetailScreen> createState() => _OrderDetailScreenState();
}

class _OrderDetailScreenState extends State<OrderDetailScreen> {
  static const int _maxExpiryPolls = 3;

  ExchangeOrder? _order;
  Uint8List? _qrBytes;
  bool _loading = true;
  bool _qrLoading = false;
  bool _canceling = false;
  String? _error;
  String _countdownText = '';
  int _qrGeneratedOrderId = 0;
  int _expiryPolls = 0;
  String _cancelRequestId = '';
  Timer? _countdownTimer;
  Timer? _expiryRetryTimer;
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!_started) {
      _started = true;
      unawaited(_loadOrder(ensureQr: true));
    }
  }

  @override
  void dispose() {
    _countdownTimer?.cancel();
    _expiryRetryTimer?.cancel();
    super.dispose();
  }

  Future<void> _loadOrder({required bool ensureQr}) async {
    setState(() {
      _loading = true;
      _error = null;
    });
    final auth = AuthScope.of(context);
    try {
      final order = await auth.api.getOrder(widget.orderId);
      if (!mounted) return;
      setState(() {
        _order = order;
        _loading = false;
      });
      _configureExpiryTimer(order);

      if (order.status != 'pending') {
        setState(() {
          _qrBytes = null;
          _qrGeneratedOrderId = 0;
        });
        return;
      }

      if (ensureQr && _qrGeneratedOrderId != order.id) {
        await _generateQr(order.id);
      }
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = err.toString();
      });
    }
  }

  Future<void> _generateQr(int orderId) async {
    setState(() => _qrLoading = true);
    final auth = AuthScope.of(context);
    try {
      final generated = await auth.api.createRedeemQrCode(orderId);
      if (!mounted) return;
      setState(() {
        _qrBytes = decodeDataUrlImage(generated.qrImage);
        _qrGeneratedOrderId = orderId;
        _qrLoading = false;
      });
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _qrLoading = false;
        _error = err.toString();
      });
    }
  }

  void _configureExpiryTimer(ExchangeOrder order) {
    _countdownTimer?.cancel();
    _expiryRetryTimer?.cancel();
    final expiresAt = order.expiresAt;
    if (order.status != 'pending' || expiresAt == null) {
      setState(() => _countdownText = '');
      return;
    }

    void tick() {
      if (!mounted) return;
      final remaining = expiresAt.difference(DateTime.now());
      if (remaining.inMilliseconds > 0) {
        setState(() {
          _countdownText = '核销有效期剩余 ${formatRemaining(remaining)}';
        });
        return;
      }
      if (_expiryPolls >= _maxExpiryPolls) {
        _countdownTimer?.cancel();
        setState(() {
          _countdownText = '核销已超期，请点击右上角刷新同步最新状态';
        });
        return;
      }
      _expiryPolls++;
      _countdownTimer?.cancel();
      setState(() => _countdownText = '核销有效期已到，正在同步状态...');
      _expiryRetryTimer = Timer(const Duration(seconds: 2), () {
        if (mounted) {
          unawaited(_loadOrder(ensureQr: false));
        }
      });
    }

    tick();
    _countdownTimer = Timer.periodic(const Duration(seconds: 1), (_) => tick());
  }

  Future<void> _cancelOrder() async {
    final order = _order;
    if (order == null || _canceling) return;
    final confirm = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('确认取消订单'),
        content: Text('取消订单后，将立即退回 ${order.pointsCost} PTS 并恢复商品库存，确定继续？'),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(false),
            child: const Text('再想想'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: DioColors.danger),
            onPressed: () => Navigator.of(dialogContext).pop(true),
            child: const Text('确认取消'),
          ),
        ],
      ),
    );
    if (confirm != true || !mounted) return;

    if (_cancelRequestId.isEmpty) {
      _cancelRequestId = PendingExchangeStore.createRequestId('cancel');
    }
    setState(() {
      _canceling = true;
      _error = null;
    });
    final auth = AuthScope.of(context);
    try {
      final result = await auth.api.cancelOrder(
        orderId: order.id,
        requestId: _cancelRequestId,
      );
      _cancelRequestId = '';
      await auth.refreshMe().catchError((_) => null);
      if (!mounted) return;
      setState(() {
        _order = result.order;
        _qrBytes = null;
        _canceling = false;
      });
      _configureExpiryTimer(result.order);
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _canceling = false;
        _error = err.toString();
      });
    }
  }

  Future<void> _copyOrderNo(String orderNo) async {
    await Clipboard.setData(ClipboardData(text: orderNo));
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('已复制订单编号')),
    );
  }

  @override
  Widget build(BuildContext context) {
    final order = _order;

    return Scaffold(
      appBar: AppBar(
        title: const Text('订单详情'),
        actions: [
          IconButton(
            onPressed: _loading ? null : () => _loadOrder(ensureQr: true),
            icon: const Icon(Icons.refresh),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () => _loadOrder(ensureQr: true),
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            if (_error != null) ...[
              AlertBanner(message: _error!),
              const SizedBox(height: 12),
            ],
            if (_loading && order == null)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 48),
                child: Center(child: CircularProgressIndicator()),
              )
            else if (order != null) ...[
              if (order.status == 'pending') ...[
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(20),
                    child: Column(
                      children: [
                        const Text(
                          '现场核销二维码',
                          style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
                        ),
                        const SizedBox(height: 4),
                        const Text(
                          '请在现场向工作人员出示此二维码完成核销',
                          style: TextStyle(fontSize: 13, color: DioColors.muted),
                        ),
                        const SizedBox(height: 16),
                        Container(
                          width: 220,
                          height: 220,
                          padding: const EdgeInsets.all(10),
                          decoration: BoxDecoration(
                            color: Colors.white,
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(color: DioColors.line),
                          ),
                          alignment: Alignment.center,
                          child: _qrLoading
                              ? const CircularProgressIndicator(strokeWidth: 2)
                              : _qrBytes != null
                                  ? Image.memory(_qrBytes!, fit: BoxFit.contain)
                                  : const Text('暂无核销码', style: TextStyle(color: DioColors.muted)),
                        ),
                        if (_countdownText.isNotEmpty) ...[
                          const SizedBox(height: 10),
                          Text(
                            _countdownText,
                            style: tabularTextStyle.copyWith(fontSize: 12, color: DioColors.muted),
                          ),
                        ],
                        const SizedBox(height: 12),
                        OutlinedButton(
                          onPressed: _qrLoading ? null : () => _generateQr(order.id),
                          child: Text(_qrLoading ? '刷新中...' : '更换核销二维码'),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 14),
              ],
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(18),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Expanded(
                            child: Text(
                              order.goodsName,
                              style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
                            ),
                          ),
                          StatusBadge.forOrderStatus(
                            order.status,
                            orderStatusLabel(order.status),
                          ),
                        ],
                      ),
                      const Divider(height: 24),
                      _kvRow(
                        '订单编号',
                        order.orderNo,
                        trailing: IconButton(
                          onPressed: () => _copyOrderNo(order.orderNo),
                          icon: const Icon(Icons.copy, size: 16),
                          padding: EdgeInsets.zero,
                          constraints: const BoxConstraints(),
                        ),
                      ),
                      _kvRow('所属团体', order.groupName),
                      _kvRow('消耗积分', '${order.pointsCost} PTS'),
                      _kvRow('下单时间', formatDateTime(order.createdAt)),
                      if (order.expiresAt != null && order.status == 'pending')
                        _kvRow('核销截止', formatDateTime(order.expiresAt)),
                      if (order.redeemedAt != null)
                        _kvRow('核销时间', formatDateTime(order.redeemedAt)),
                      if (order.canceledAt != null)
                        _kvRow('取消时间', formatDateTime(order.canceledAt)),
                      if (order.expiredAt != null)
                        _kvRow('过期退款时间', formatDateTime(order.expiredAt)),
                      if (order.status == 'pending') ...[
                        const SizedBox(height: 16),
                        SizedBox(
                          width: double.infinity,
                          child: FilledButton(
                            style: FilledButton.styleFrom(backgroundColor: DioColors.danger),
                            onPressed: _canceling ? null : _cancelOrder,
                            child: Text(_canceling ? '取消中...' : '取消订单并退回积分'),
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _kvRow(String key, String value, {Widget? trailing}) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(key, style: const TextStyle(color: DioColors.muted, fontSize: 14)),
          const SizedBox(width: 12),
          Flexible(
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Flexible(
                  child: Text(
                    value,
                    textAlign: TextAlign.right,
                    style: tabularTextStyle.copyWith(fontWeight: FontWeight.w700, fontSize: 14),
                  ),
                ),
                if (trailing != null) ...[
                  const SizedBox(width: 6),
                  trailing,
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}
