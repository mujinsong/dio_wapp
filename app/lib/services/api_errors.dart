const Map<String, String> errorMessages = {
  'internal_error': '服务暂时异常，请稍后重试',
  'database_unavailable': '数据库服务暂不可用，请稍后重试',
  'database_busy': '系统繁忙，请稍后重试',
  'redis_unavailable': '缓存服务暂不可用，请稍后重试',
  'resource_conflict': '数据已被他人修改或已存在，请刷新后重试',
  'rate_limited': '操作过于频繁，请稍后再试',
  'idempotency_conflict': '请求编号冲突，请刷新页面后重试',
  'idempotency_in_progress': '请求正在处理中，请稍候查看结果',
  'invalid_request': '请求参数有误，请检查后重试',
  'invalid_pagination': '分页参数无效，请刷新页面重试',
  'invalid_request_id': '请求编号无效，请重试',
  'missing_token': '登录已失效，请重新登录',
  'invalid_token': '登录已失效，请重新登录',
  'session_changed': '登录状态已切换，请重新操作',
  'user_not_found': '未找到对应用户',
  'user_disabled': '账户已停用',
  'points_balance_limit': '积分余额将超过系统上限',
  'goods_price_changed': '商品积分价格已变化，请刷新后重新确认',
  'invalid_expected_price': '请刷新商品页面后重新确认兑换价格',
  'goods_sold_out': '商品库存不足，已被抢光',
  'insufficient_points': '当前可用积分不足',
  'goods_off_sale': '商品已下架',
  'goods_not_started': '商品尚未到达开售时间',
  'goods_not_found': '商品不存在或已删除',
  'goods_group_unavailable': '该商品所属团体暂不可用',
  'purchase_limit_reached': '已达到该商品的限购次数',
  'exchange_busy': '当前兑换人数较多，请稍后重试',
  'operation_result_archived': '这笔操作已经处理，详细响应已归档。请先核对订单或积分记录，勿重复提交',
  'exchange_request_not_found': '未找到已完成的兑换，旧请求已保留。请稍后重试原兑换，勿另建重复请求',
  'exchange_result_incomplete': '兑换结果尚未同步完成，请到兑换记录核对',
  'order_not_found': '未找到该兑换订单',
  'order_not_pending': '当前订单状态不可执行此操作',
  'order_already_redeemed': '该订单已核销，无需重复操作',
  'order_expired': '该订单已超期失效，积分与库存将自动退回',
  'order_not_cancelable': '当前订单状态无法取消',
  'order_goods_missing': '订单对应商品已不存在，请联系工作人员处理',
  'order_goods_mismatch': '订单商品信息异常，请联系工作人员处理',
  'order_refund_inconsistent': '订单退款状态异常，请联系工作人员核对',
  'invalid_redeem_token': '核销二维码格式无效',
  'redeem_token_not_found': '核销二维码无效或已刷新',
  'invalid_qr_token': '身份二维码格式无效',
  'qr_token_not_found': '身份二维码无效或已使用，请刷新后重试',
  'qr_token_expired': '身份二维码已过期，请刷新后重试',
  'invalid_web_login_token': '网页登录二维码格式无效',
  'web_login_not_found': '登录二维码无效或已过期，请刷新后重试',
  'web_login_expired': '登录二维码已过期，请刷新后重试',
  'web_login_already_used': '该登录二维码已被使用',
  'invalid_username': '用户名需为 3 至 32 位字母、数字或 _.-（需以字母或数字开头）',
  'username_exists': '该用户名已被占用，请更换后重试',
  'weak_password': '密码需为 8 至 72 位，且同时包含字母和数字',
  'invalid_credentials': '用户名或密码错误',
  'invalid_current_password': '当前密码不正确',
  'invalid_nickname': '昵称需为 1 至 32 个字',
  'invalid_goods': '商品参数无效',
  'invalid_order': '订单参数无效',
  'invalid_user': '会员参数无效',
};

class ApiException implements Exception {
  final String code;
  final String message;
  final int statusCode;
  final String? requestId;

  const ApiException(
    this.code,
    this.message, [
    this.statusCode = 0,
    this.requestId,
  ]);

  @override
  String toString() => message;
}

ApiException translateErrorPayload(Map<String, dynamic>? payload, [int statusCode = 0]) {
  if (payload == null) {
    return ApiException('request_failed', '请求失败，请检查网络或稍后重试', statusCode);
  }
  final code = (payload['code'] as String?) ?? 'request_failed';
  final rawMsg = payload['message'] as String?;
  final requestId = payload['request_id'] as String?;
  var message = errorMessages[code] ?? ((rawMsg != null && rawMsg.isNotEmpty) ? rawMsg : '请求失败');
  if (code == 'internal_error' && requestId != null && requestId.isNotEmpty) {
    message = '$message（编号 $requestId）';
  }
  return ApiException(code, message, statusCode, requestId);
}
