import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';

import '../services/auth_controller.dart';
import '../utils/formatters.dart';
import '../widgets/dio_theme.dart';
import 'identity_qr_screen.dart';

class HomeTab extends StatefulWidget {
  final int pendingOrderCount;
  final ValueChanged<int> onSwitchTab;
  final Future<void> Function() onRefreshAll;

  const HomeTab({
    super.key,
    required this.pendingOrderCount,
    required this.onSwitchTab,
    required this.onRefreshAll,
  });

  @override
  State<HomeTab> createState() => _HomeTabState();
}

class _HomeTabState extends State<HomeTab> {
  String? _error;

  Future<void> _handleRefresh() async {
    setState(() => _error = null);
    try {
      await widget.onRefreshAll();
    } catch (err) {
      if (!mounted) return;
      setState(() => _error = err.toString());
    }
  }

  Future<void> _copyMemberId(int memberId) async {
    await Clipboard.setData(ClipboardData(text: '$memberId'));
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('已复制会员编号')),
    );
  }

  @override
  Widget build(BuildContext context) {
    final auth = AuthScope.of(context);
    final user = auth.user;

    return RefreshIndicator(
      onRefresh: _handleRefresh,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (_error != null) ...[
            AlertBanner(message: _error!),
            const SizedBox(height: 12),
          ],
          Container(
            clipBehavior: Clip.antiAlias,
            decoration: BoxDecoration(
              color: DioColors.ink,
              borderRadius: BorderRadius.circular(14),
              boxShadow: [
                BoxShadow(
                  color: DioColors.ink.withValues(alpha: 0.18),
                  blurRadius: 20,
                  offset: const Offset(0, 8),
                ),
              ],
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const TicketStripeBar(height: 7),
                Padding(
                  padding: const EdgeInsets.all(20),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  '${greetingByHour()}，${displayNameForUser(user)}',
                                  style: const TextStyle(
                                    color: Colors.white,
                                    fontSize: 18,
                                    fontWeight: FontWeight.w800,
                                  ),
                                ),
                                const SizedBox(height: 4),
                                GestureDetector(
                                  onTap: user != null ? () => _copyMemberId(user.id) : null,
                                  child: Text(
                                    'MEMBER NO. ${user?.id ?? '-'} · 点击复制',
                                    style: const TextStyle(
                                      color: Color(0xFFCBD5E1),
                                      fontSize: 12,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                          OutlinedButton(
                            onPressed: auth.refreshing ? null : _handleRefresh,
                            style: OutlinedButton.styleFrom(
                              foregroundColor: Colors.white,
                              side: const BorderSide(color: Colors.white24),
                              minimumSize: const Size(0, 36),
                            ),
                            child: Text(auth.refreshing ? '刷新中...' : '刷新积分'),
                          ),
                        ],
                      ),
                      const SizedBox(height: 18),
                      const Text(
                        'AVAILABLE POINTS · 可用积分',
                        style: TextStyle(
                          color: Color(0xFFCBD5E1),
                          fontSize: 11,
                          letterSpacing: 0.6,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.baseline,
                        textBaseline: TextBaseline.alphabetic,
                        children: [
                          Text(
                            '${user?.pointsBalance ?? 0}',
                            style: tabularTextStyle.copyWith(
                              color: DioColors.gold,
                              fontSize: 40,
                              fontWeight: FontWeight.w900,
                            ),
                          ),
                          const SizedBox(width: 8),
                          const Text(
                            'PTS',
                            style: TextStyle(
                              color: Colors.white,
                              fontSize: 14,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 22),
          const Text(
            '会员服务',
            style: TextStyle(
              fontSize: 17,
              fontWeight: FontWeight.w800,
              color: DioColors.ink,
            ),
          ),
          const SizedBox(height: 4),
          const Text(
            '出示身份码加分、在线兑换商品或查看核销订单',
            style: TextStyle(fontSize: 12, color: DioColors.muted),
          ),
          const SizedBox(height: 12),
          GridView.count(
            crossAxisCount: 2,
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            mainAxisSpacing: 12,
            crossAxisSpacing: 12,
            childAspectRatio: 1.45,
            children: [
              _ServiceTile(
                icon: Icons.qr_code_2_rounded,
                title: '我的身份码',
                subtitle: '给工作人员扫码加分',
                onTap: () => Navigator.of(context).push(
                  MaterialPageRoute(builder: (_) => const IdentityQrScreen()),
                ),
              ),
              _ServiceTile(
                icon: Icons.storefront_outlined,
                title: '积分商店',
                subtitle: '用积分兑换现场商品',
                onTap: () => widget.onSwitchTab(1),
              ),
              _ServiceTile(
                icon: Icons.receipt_long_outlined,
                title: '我的兑换',
                subtitle: '查看核销码与订单',
                badgeCount: widget.pendingOrderCount,
                onTap: () => widget.onSwitchTab(2),
              ),
              _ServiceTile(
                icon: Icons.swap_vert_circle_outlined,
                title: '积分明细',
                subtitle: '查看入账兑换和退款',
                onTap: () => widget.onSwitchTab(3),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _ServiceTile extends StatelessWidget {
  final IconData icon;
  final String title;
  final String subtitle;
  final int badgeCount;
  final VoidCallback onTap;

  const _ServiceTile({
    required this.icon,
    required this.title,
    required this.subtitle,
    this.badgeCount = 0,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return Card(
      child: InkWell(
        borderRadius: BorderRadius.circular(12),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Icon(icon, color: DioColors.ink, size: 24),
                  if (badgeCount > 0)
                    StatusBadge.forOrderStatus('pending', '$badgeCount 待核销'),
                ],
              ),
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: const TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w800,
                      color: DioColors.ink,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    subtitle,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 12, color: DioColors.muted),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}
