import 'package:material_ui/material_ui.dart';

import '../models/api_models.dart';
import '../services/auth_controller.dart';
import '../services/pending_exchange_store.dart';
import '../utils/formatters.dart';
import 'dio_theme.dart';

class PendingRecoveryBanner extends StatelessWidget {
  final List<PendingExchangeOperation> pendingOps;
  final VoidCallback onInspect;

  const PendingRecoveryBanner({
    super.key,
    required this.pendingOps,
    required this.onInspect,
  });

  @override
  Widget build(BuildContext context) {
    if (pendingOps.isEmpty) return const SizedBox.shrink();
    final first = pendingOps.first;
    return Container(
      margin: const EdgeInsets.only(bottom: 14),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: DioColors.warnBg,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: DioColors.warnBorder),
      ),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '有 ${pendingOps.length} 笔兑换请求尚未确认结果',
                  style: const TextStyle(
                    color: DioColors.warnInk,
                    fontSize: 13,
                    fontWeight: FontWeight.w800,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  '商品：${first.goodsName}，请核对原订单状态避免重复下单',
                  style: const TextStyle(
                    color: DioColors.warnInk,
                    fontSize: 12,
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(width: 10),
          FilledButton(
            onPressed: onInspect,
            style: FilledButton.styleFrom(
              padding: const EdgeInsets.symmetric(horizontal: 12),
              minimumSize: const Size(0, 36),
            ),
            child: const Text('核对结果'),
          ),
        ],
      ),
    );
  }
}

Future<void> showRecoveryDialog({
  required BuildContext context,
  required AuthController auth,
  required PendingExchangeOperation operation,
  required void Function(int orderId) onOpenOrder,
  required VoidCallback onCleared,
}) async {
  ExchangeRecovery? recovery;
  String? errorMessage;

  showDialog<void>(
    context: context,
    barrierDismissible: false,
    builder: (_) => const AlertDialog(
      title: Text('正在核对兑换结果'),
      content: Row(
        children: [
          SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2)),
          SizedBox(width: 14),
          Expanded(child: Text('正在查询原请求处理状态，请稍候...')),
        ],
      ),
    ),
  );

  try {
    recovery = await auth.api.recoverExchange(
      goodsId: operation.goodsId,
      requestId: operation.id,
    );
  } catch (err) {
    errorMessage = err.toString();
  }

  if (!context.mounted) return;
  Navigator.of(context, rootNavigator: true).pop();

  final order = recovery?.order;
  await showDialog<void>(
    context: context,
    builder: (dialogContext) {
      return AlertDialog(
        title: Text(errorMessage != null ? '核对结果说明' : '该笔兑换已处理'),
        content: Text(
          errorMessage ??
              (order != null
                  ? '原订单 ${order.orderNo}\n${order.goodsName} · ${order.pointsCost} 积分 · ${orderStatusLabel(order.status)}'
                  : '历史响应已归档，无法直接定位原订单。请先在订单列表核对后再决定是否清理旧请求。'),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(),
            child: const Text('关闭'),
          ),
          if (order != null)
            FilledButton(
              onPressed: () {
                Navigator.of(dialogContext).pop();
                onOpenOrder(order.id);
              },
              child: const Text('查看原订单'),
            ),
          if (recovery != null)
            TextButton(
              style: TextButton.styleFrom(foregroundColor: DioColors.danger),
              onPressed: () async {
                final actorId = auth.user?.id ?? 0;
                if (actorId > 0) {
                  await auth.pendingStore.clear(actorId, operation.id);
                }
                if (dialogContext.mounted) {
                  Navigator.of(dialogContext).pop();
                }
                onCleared();
              },
              child: const Text('确认已核对，清理旧请求'),
            ),
        ],
      );
    },
  );
}
