import 'package:material_ui/material_ui.dart';

import '../models/api_models.dart';
import '../services/api_errors.dart';
import '../services/auth_controller.dart';
import '../services/pending_exchange_store.dart';
import 'dio_theme.dart';

Future<void> runExchangeConfirmation({
  required BuildContext context,
  required AuthController auth,
  required GoodsItem goods,
  required Future<void> Function() onRefreshCatalog,
  required void Function(int orderId) onSuccessOrder,
  required VoidCallback onPendingChanged,
  required void Function(String message) onError,
}) async {
  final actorId = auth.user?.id ?? 0;
  if (actorId <= 0) return;

  final confirmed = await showDialog<bool>(
    context: context,
    builder: (dialogContext) => AlertDialog(
      title: const Text('确认兑换商品'),
      content: Text(
        '商品：${goods.name}\n所需积分：${goods.pricePoints} PTS\n\n兑换成功后将生成待核销订单，请在有效期内向现场工作人员出示核销码。',
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(dialogContext).pop(false),
          child: const Text('取消'),
        ),
        FilledButton(
          onPressed: () => Navigator.of(dialogContext).pop(true),
          child: const Text('确认兑换'),
        ),
      ],
    ),
  );
  if (confirmed != true || !context.mounted) return;

  final operation = await auth.pendingStore.resolve(actorId, goods);
  onPendingChanged();
  final capturedEpoch = auth.sessionEpoch;

  if (!context.mounted) return;
  showDialog<void>(
    context: context,
    barrierDismissible: false,
    builder: (_) => const AlertDialog(
      content: Row(
        children: [
          SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2)),
          SizedBox(width: 14),
          Expanded(child: Text('正在提交兑换请求...')),
        ],
      ),
    ),
  );

  try {
    final result = await auth.api.exchangeGoods(
      goodsId: goods.id,
      requestId: operation.id,
      expectedPricePoints: goods.pricePoints,
    );
    if (capturedEpoch != auth.sessionEpoch) return;
    await auth.pendingStore.clear(actorId, operation.id);
    onPendingChanged();
    await auth.refreshMe().catchError((_) => null);
    await onRefreshCatalog().catchError((_) {});
    if (!context.mounted) return;
    Navigator.of(context, rootNavigator: true).pop();
    onSuccessOrder(result.order.id);
  } catch (err) {
    if (capturedEpoch != auth.sessionEpoch) return;
    if (PendingExchangeStore.shouldDiscardOperationError(err)) {
      await auth.pendingStore.clear(actorId, operation.id);
      if (err is ApiException && err.code == 'goods_price_changed') {
        await onRefreshCatalog().catchError((_) {});
      }
    }
    onPendingChanged();
    if (!context.mounted) return;
    Navigator.of(context, rootNavigator: true).pop();
    onError(err.toString());
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(err.toString()),
        backgroundColor: DioColors.danger,
      ),
    );
  }
}
