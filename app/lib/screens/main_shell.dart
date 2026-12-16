import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../services/auth_controller.dart';
import '../widgets/dio_theme.dart';
import 'home_tab.dart';
import 'ledgers_tab.dart';
import 'orders_tab.dart';
import 'profile_tab.dart';
import 'shop_tab.dart';

class MainShell extends StatefulWidget {
  const MainShell({super.key});

  @override
  State<MainShell> createState() => _MainShellState();
}

class _MainShellState extends State<MainShell> {
  int _tabIndex = 0;
  int _pendingOrders = 0;
  bool _initialized = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!_initialized) {
      _initialized = true;
      unawaited(_refreshBadge());
    }
  }

  Future<void> _refreshAll() async {
    final auth = AuthScope.of(context);
    await Future.wait([
      auth.refreshMe().then((_) {}),
      _refreshBadge(),
    ]);
  }

  Future<void> _refreshBadge() async {
    final auth = AuthScope.of(context);
    try {
      final page = await auth.api.listOrders(status: 'pending', cursor: 0, limit: 1);
      if (!mounted) return;
      setState(() => _pendingOrders = page.pendingCount);
    } catch (_) {
      // Ignore badge load failures on home shell boot
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = AuthScope.of(context);
    final points = auth.user?.pointsBalance ?? 0;

    return Scaffold(
      appBar: AppBar(
        title: const Row(
          children: [
            Text('DIO POINTS'),
          ],
        ),
        actions: [
          Padding(
            padding: const EdgeInsets.only(right: 14),
            child: Center(
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                decoration: BoxDecoration(
                  color: DioColors.ink,
                  borderRadius: BorderRadius.circular(999),
                ),
                child: Text(
                  '$points PTS',
                  style: tabularTextStyle.copyWith(
                    color: DioColors.gold,
                    fontSize: 12,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
      body: IndexedStack(
        index: _tabIndex,
        children: [
          HomeTab(
            pendingOrderCount: _pendingOrders,
            onSwitchTab: (index) => setState(() => _tabIndex = index),
            onRefreshAll: _refreshAll,
          ),
          ShopTab(
            onOrderCreated: () => unawaited(_refreshBadge()),
          ),
          OrdersTab(
            onPendingCountChanged: (count) => setState(() => _pendingOrders = count),
          ),
          const LedgersTab(),
          const ProfileTab(),
        ],
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tabIndex,
        onDestinationSelected: (next) => setState(() => _tabIndex = next),
        destinations: [
          const NavigationDestination(
            icon: Icon(Icons.home_outlined),
            selectedIcon: Icon(Icons.home),
            label: '首页',
          ),
          const NavigationDestination(
            icon: Icon(Icons.storefront_outlined),
            selectedIcon: Icon(Icons.storefront),
            label: '商店',
          ),
          NavigationDestination(
            icon: _pendingOrders > 0
                ? Badge.count(
                    count: _pendingOrders,
                    child: const Icon(Icons.receipt_long_outlined),
                  )
                : const Icon(Icons.receipt_long_outlined),
            selectedIcon: const Icon(Icons.receipt_long),
            label: '兑换',
          ),
          const NavigationDestination(
            icon: Icon(Icons.swap_vert_outlined),
            selectedIcon: Icon(Icons.swap_vert),
            label: '明细',
          ),
          const NavigationDestination(
            icon: Icon(Icons.person_outline),
            selectedIcon: Icon(Icons.person),
            label: '我的',
          ),
        ],
      ),
    );
  }
}
