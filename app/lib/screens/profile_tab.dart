import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';

import '../services/auth_controller.dart';
import '../utils/formatters.dart';
import '../widgets/dio_theme.dart';

class ProfileTab extends StatefulWidget {
  const ProfileTab({super.key});

  @override
  State<ProfileTab> createState() => _ProfileTabState();
}

class _ProfileTabState extends State<ProfileTab> {
  final _nicknameController = TextEditingController();
  final _usernameController = TextEditingController();
  final _currentPasswordController = TextEditingController();
  final _newPasswordController = TextEditingController();
  final _confirmPasswordController = TextEditingController();

  bool _savingProfile = false;
  bool _savingPassword = false;
  String? _profileMessage;
  bool _profileSuccess = false;
  String? _passwordMessage;
  bool _passwordSuccess = false;
  int _syncedUserId = 0;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final user = AuthScope.of(context).user;
    if (user != null && user.id != _syncedUserId) {
      _syncedUserId = user.id;
      _nicknameController.text = user.nickname;
      if (user.username.isNotEmpty) {
        _usernameController.text = user.username;
      }
    }
  }

  @override
  void dispose() {
    _nicknameController.dispose();
    _usernameController.dispose();
    _currentPasswordController.dispose();
    _newPasswordController.dispose();
    _confirmPasswordController.dispose();
    super.dispose();
  }

  Future<void> _saveProfile() async {
    if (_savingProfile) return;
    final trimmed = _nicknameController.text.trim();
    if (trimmed.isEmpty || trimmed.runes.length > 32) {
      setState(() {
        _profileSuccess = false;
        _profileMessage = '昵称需为 1 至 32 个字';
      });
      return;
    }
    setState(() {
      _savingProfile = true;
      _profileMessage = null;
    });
    final auth = AuthScope.of(context);
    try {
      final updated = await auth.api.updateProfile(trimmed);
      await auth.updateUser(updated);
      if (!mounted) return;
      setState(() {
        _profileSuccess = true;
        _profileMessage = '昵称已更新';
      });
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _profileSuccess = false;
        _profileMessage = err.toString();
      });
    } finally {
      if (mounted) {
        setState(() => _savingProfile = false);
      }
    }
  }

  Future<void> _savePassword() async {
    final auth = AuthScope.of(context);
    final user = auth.user;
    if (_savingPassword || user == null) return;

    if (!user.hasPassword) {
      final userErr = validateUsernameInput(_usernameController.text);
      if (userErr != null) {
        setState(() {
          _passwordSuccess = false;
          _passwordMessage = userErr;
        });
        return;
      }
    } else if (_currentPasswordController.text.isEmpty) {
      setState(() {
        _passwordSuccess = false;
        _passwordMessage = '请输入当前密码';
      });
      return;
    }

    final passErr = validatePasswordInput(_newPasswordController.text);
    if (passErr != null) {
      setState(() {
        _passwordSuccess = false;
        _passwordMessage = passErr;
      });
      return;
    }
    if (_newPasswordController.text != _confirmPasswordController.text) {
      setState(() {
        _passwordSuccess = false;
        _passwordMessage = '两次输入的新密码不一致';
      });
      return;
    }

    setState(() {
      _savingPassword = true;
      _passwordMessage = null;
    });
    try {
      final wasBound = user.hasPassword;
      final updated = await auth.api.setOrChangePassword(
        username: wasBound ? null : _usernameController.text.trim().toLowerCase(),
        currentPassword: wasBound ? _currentPasswordController.text : null,
        newPassword: _newPasswordController.text,
      );
      await auth.updateUser(updated);
      _currentPasswordController.clear();
      _newPasswordController.clear();
      _confirmPasswordController.clear();
      if (!mounted) return;
      setState(() {
        _passwordSuccess = true;
        _passwordMessage = wasBound
            ? '密码修改成功'
            : '已绑定账号密码，后续可直接使用用户名和密码登录 App 与网页端';
      });
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _passwordSuccess = false;
        _passwordMessage = err.toString();
      });
    } finally {
      if (mounted) {
        setState(() => _savingPassword = false);
      }
    }
  }

  Future<void> _copyMemberNo(int id) async {
    await Clipboard.setData(ClipboardData(text: '$id'));
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('已复制用户编号')),
    );
  }

  @override
  Widget build(BuildContext context) {
    final auth = AuthScope.of(context);
    final user = auth.user;

    return RefreshIndicator(
      onRefresh: () => auth.refreshMe().then((_) {}),
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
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
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              displayNameForUser(user),
                              style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w900),
                            ),
                            const SizedBox(height: 8),
                            Wrap(
                              spacing: 8,
                              runSpacing: 6,
                              children: [
                                if (user?.hasWeChat == true)
                                  StatusBadge.forOrderStatus('redeemed', '微信已绑定')
                                else
                                  StatusBadge.forOrderStatus('canceled', '账号密码注册'),
                                if (user?.hasPassword == true)
                                  StatusBadge.forOrderStatus('redeemed', '已设密码登录')
                                else
                                  StatusBadge.forOrderStatus('pending', '未设置密码'),
                              ],
                            ),
                          ],
                        ),
                      ),
                      OutlinedButton(
                        onPressed: auth.refreshing ? null : () => auth.refreshMe(),
                        child: Text(auth.refreshing ? '刷新中...' : '刷新资料'),
                      ),
                    ],
                  ),
                  const Divider(height: 24),
                  _kvRow(
                    '用户编号',
                    'NO. ${user?.id ?? '-'}',
                    trailing: user != null
                        ? IconButton(
                            onPressed: () => _copyMemberNo(user.id),
                            icon: const Icon(Icons.copy, size: 16),
                            padding: EdgeInsets.zero,
                            constraints: const BoxConstraints(),
                          )
                        : null,
                  ),
                  _kvRow('当前积分', '${user?.pointsBalance ?? 0} PTS'),
                  if (user != null && user.username.isNotEmpty)
                    _kvRow('登录用户名', user.username),
                  _kvRow('账户状态', user?.status == 'normal' ? '正常' : (user?.status ?? '-')),
                ],
              ),
            ),
          ),
          const SizedBox(height: 14),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(18),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Text(
                    '修改展示昵称',
                    style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
                  ),
                  if (_profileMessage != null) ...[
                    const SizedBox(height: 10),
                    AlertBanner(message: _profileMessage!, isSuccess: _profileSuccess),
                  ],
                  const SizedBox(height: 12),
                  TextField(
                    controller: _nicknameController,
                    maxLength: 32,
                    decoration: const InputDecoration(
                      labelText: '会员昵称',
                      counterText: '',
                      hintText: '请输入 1 至 32 字昵称',
                    ),
                  ),
                  const SizedBox(height: 12),
                  FilledButton(
                    onPressed: _savingProfile ? null : _saveProfile,
                    child: Text(_savingProfile ? '保存中...' : '保存昵称'),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 14),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(18),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    user?.hasPassword == true ? '修改登录密码' : '绑定账号与密码',
                    style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    user?.hasPassword == true
                        ? '设置新密码后，可使用绑定用户名配合新密码登录 App 与网页端。'
                        : '绑定用户名与密码后，无需微信扫码也能直接登录。',
                    style: const TextStyle(fontSize: 12, color: DioColors.muted),
                  ),
                  if (_passwordMessage != null) ...[
                    const SizedBox(height: 10),
                    AlertBanner(message: _passwordMessage!, isSuccess: _passwordSuccess),
                  ],
                  const SizedBox(height: 12),
                  if (user?.hasPassword != true) ...[
                    TextField(
                      key: const Key('profile-bind-username'),
                      controller: _usernameController,
                      decoration: const InputDecoration(
                        labelText: '设置登录用户名',
                        hintText: '3~32位，以字母/数字开头，支持 _ . -',
                      ),
                    ),
                    const SizedBox(height: 10),
                  ],
                  if (user?.hasPassword == true) ...[
                    TextField(
                      key: const Key('profile-current-password'),
                      controller: _currentPasswordController,
                      obscureText: true,
                      decoration: const InputDecoration(labelText: '当前密码'),
                    ),
                    const SizedBox(height: 10),
                  ],
                  TextField(
                    key: const Key('profile-new-password'),
                    controller: _newPasswordController,
                    obscureText: true,
                    decoration: const InputDecoration(
                      labelText: '新密码',
                      hintText: '8~72位，需同时包含字母和数字',
                    ),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: _confirmPasswordController,
                    obscureText: true,
                    decoration: const InputDecoration(labelText: '确认密码'),
                  ),
                  const SizedBox(height: 12),
                  FilledButton(
                    onPressed: _savingPassword ? null : _savePassword,
                    child: Text(
                      _savingPassword
                          ? '提交中...'
                          : (user?.hasPassword == true ? '修改密码' : '绑定账号密码'),
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 14),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: DioColors.danger),
            onPressed: () => auth.logout(),
            child: const Text('退出当前账号'),
          ),
        ],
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
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                value,
                style: tabularTextStyle.copyWith(fontWeight: FontWeight.w700, fontSize: 14),
              ),
              if (trailing != null) ...[
                const SizedBox(width: 6),
                trailing,
              ],
            ],
          ),
        ],
      ),
    );
  }
}
