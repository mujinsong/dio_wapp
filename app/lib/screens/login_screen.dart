import 'dart:async';
import 'dart:typed_data';

import 'package:material_ui/material_ui.dart';

import '../config/app_config.dart';
import '../models/api_models.dart';
import '../services/api_errors.dart';
import '../services/auth_controller.dart';
import '../utils/formatters.dart';
import '../widgets/dio_theme.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  int _tabIndex = 0; // 0: password, 1: register, 2: qr
  final _usernameController = TextEditingController();
  final _nicknameController = TextEditingController();
  final _passwordController = TextEditingController();
  final _confirmPasswordController = TextEditingController();

  bool _submitting = false;
  String? _errorMessage;

  Uint8List? _qrBytes;
  String _qrStatus = 'loading'; // loading | pending | expired | error
  String _qrCountdown = '--:--';
  Timer? _countdownTimer;
  Timer? _pollTimer;
  bool _pollInFlight = false;
  int _qrSession = 0;

  @override
  void dispose() {
    _stopQrTimers();
    _usernameController.dispose();
    _nicknameController.dispose();
    _passwordController.dispose();
    _confirmPasswordController.dispose();
    super.dispose();
  }

  void _stopQrTimers() {
    _qrSession++;
    _countdownTimer?.cancel();
    _countdownTimer = null;
    _pollTimer?.cancel();
    _pollTimer = null;
    _pollInFlight = false;
  }

  void _selectTab(int nextTab) {
    if (_tabIndex == nextTab) return;
    setState(() {
      _tabIndex = nextTab;
      _errorMessage = null;
    });
    if (nextTab == 2) {
      unawaited(_loadQrCode());
    } else {
      _stopQrTimers();
    }
  }

  Future<void> _loadQrCode() async {
    _stopQrTimers();
    final session = ++_qrSession;
    setState(() {
      _qrStatus = 'loading';
      _qrCountdown = '--:--';
      _errorMessage = null;
    });

    final auth = AuthScope.of(context);
    try {
      final qr = await auth.api.createWebLoginQrCode();
      if (!mounted || session != _qrSession || _tabIndex != 2) return;
      final bytes = decodeDataUrlImage(qr.qrImage);
      setState(() {
        _qrBytes = bytes;
        _qrStatus = 'pending';
      });
      _startQrTimers(qr, session);
    } catch (err) {
      if (!mounted || session != _qrSession || _tabIndex != 2) return;
      setState(() {
        _qrStatus = 'error';
        _errorMessage = err.toString();
      });
    }
  }

  void _startQrTimers(WebLoginQrCode qr, int session) {
    void updateCountdown() {
      if (!mounted || session != _qrSession || _tabIndex != 2) return;
      final expiresAt = qr.expiresAt;
      if (expiresAt == null) return;
      final remaining = expiresAt.difference(DateTime.now());
      if (remaining.inMilliseconds <= 0) {
        _stopQrTimers();
        setState(() {
          _qrCountdown = '00:00';
          _qrStatus = 'expired';
        });
      } else {
        setState(() {
          _qrCountdown = formatRemaining(remaining);
        });
      }
    }

    updateCountdown();
    _countdownTimer = Timer.periodic(
      const Duration(seconds: 1),
      (_) => updateCountdown(),
    );

    _pollTimer = Timer.periodic(const Duration(seconds: 2), (_) async {
      if (!mounted || session != _qrSession || _tabIndex != 2 || _pollInFlight) {
        return;
      }
      _pollInFlight = true;
      final auth = AuthScope.of(context);
      try {
        final poll = await auth.api.pollWebLogin(qr.ticket);
        if (!mounted || session != _qrSession || _tabIndex != 2) return;
        if (poll.status == 'confirmed' && poll.token.isNotEmpty && poll.user != null) {
          _stopQrTimers();
          await auth.applyLoginResult(
            LoginResult(
              token: poll.token,
              expiresIn: poll.expiresIn > 0 ? poll.expiresIn : 604800,
              user: poll.user!,
            ),
          );
          return;
        }
        if (poll.status == 'expired') {
          _stopQrTimers();
          setState(() {
            _qrStatus = 'expired';
          });
        }
      } catch (err) {
        if (!mounted || session != _qrSession || _tabIndex != 2) return;
        if (err is ApiException &&
            (err.code == 'web_login_expired' || err.code == 'web_login_not_found')) {
          _stopQrTimers();
          setState(() {
            _qrStatus = 'expired';
          });
        } else {
          setState(() {
            _errorMessage = err.toString();
          });
        }
      } finally {
        _pollInFlight = false;
      }
    });
  }

  Future<void> _submitPasswordLogin() async {
    if (_submitting) return;
    final username = _usernameController.text.trim();
    final password = _passwordController.text;
    if (username.isEmpty || password.isEmpty) {
      setState(() => _errorMessage = '请输入用户名和密码');
      return;
    }

    setState(() {
      _submitting = true;
      _errorMessage = null;
    });
    final auth = AuthScope.of(context);
    try {
      final result = await auth.api.loginWithPassword(
        username: username,
        password: password,
      );
      await auth.applyLoginResult(result);
    } catch (err) {
      if (!mounted) return;
      setState(() => _errorMessage = err.toString());
    } finally {
      if (mounted) {
        setState(() => _submitting = false);
      }
    }
  }

  Future<void> _submitRegister() async {
    if (_submitting) return;
    final userErr = validateUsernameInput(_usernameController.text);
    if (userErr != null) {
      setState(() => _errorMessage = userErr);
      return;
    }
    final passErr = validatePasswordInput(_passwordController.text);
    if (passErr != null) {
      setState(() => _errorMessage = passErr);
      return;
    }
    if (_passwordController.text != _confirmPasswordController.text) {
      setState(() => _errorMessage = '两次输入的密码不一致');
      return;
    }

    setState(() {
      _submitting = true;
      _errorMessage = null;
    });
    final auth = AuthScope.of(context);
    try {
      final result = await auth.api.registerAccount(
        username: _usernameController.text.trim().toLowerCase(),
        password: _passwordController.text,
        nickname: _nicknameController.text.trim(),
      );
      await auth.applyLoginResult(result);
    } catch (err) {
      if (!mounted) return;
      setState(() => _errorMessage = err.toString());
    } finally {
      if (mounted) {
        setState(() => _submitting = false);
      }
    }
  }

  Future<void> _openServerSettings() async {
    final auth = AuthScope.of(context);
    await showDialog<void>(
      context: context,
      builder: (_) => _ServerSettingsDialog(auth: auth),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: DioColors.ink,
      body: SafeArea(
        child: Column(
          children: [
            Align(
              alignment: Alignment.centerRight,
              child: Padding(
                padding: const EdgeInsets.only(top: 8, right: 12),
                child: TextButton.icon(
                  onPressed: _openServerSettings,
                  icon: const Icon(Icons.dns_outlined, size: 16, color: Colors.white70),
                  label: const Text('服务器', style: TextStyle(color: Colors.white70)),
                ),
              ),
            ),
            Expanded(
              child: Center(
                child: SingleChildScrollView(
                  padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 420),
                    child: Card(
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(16),
                      ),
                      child: Padding(
                        padding: const EdgeInsets.all(22),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Row(
                              children: [
                                Container(
                                  width: 38,
                                  height: 38,
                                  decoration: BoxDecoration(
                                    color: DioColors.ink,
                                    borderRadius: BorderRadius.circular(10),
                                  ),
                                  alignment: Alignment.center,
                                  child: const Text(
                                    'D',
                                    style: TextStyle(
                                      color: DioColors.gold,
                                      fontSize: 20,
                                      fontWeight: FontWeight.w900,
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 12),
                                const Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      'DIO POINTS 会员端',
                                      style: TextStyle(
                                        fontSize: 18,
                                        fontWeight: FontWeight.w900,
                                        color: DioColors.ink,
                                      ),
                                    ),
                                    Text(
                                      '积分查询 · 兑换商品 · 核销凭证',
                                      style: TextStyle(fontSize: 12, color: DioColors.muted),
                                    ),
                                  ],
                                ),
                              ],
                            ),
                            const SizedBox(height: 18),
                            SegmentedButton<int>(
                              showSelectedIcon: false,
                              segments: const [
                                ButtonSegment(value: 0, label: Text('账号登录')),
                                ButtonSegment(value: 1, label: Text('注册账号')),
                                ButtonSegment(value: 2, label: Text('小程序扫码')),
                              ],
                              selected: {_tabIndex},
                              onSelectionChanged: (set) => _selectTab(set.first),
                            ),
                            if (_errorMessage != null) ...[
                              const SizedBox(height: 14),
                              AlertBanner(message: _errorMessage!),
                            ],
                            const SizedBox(height: 16),
                            if (_tabIndex == 0) _buildPasswordLoginForm(),
                            if (_tabIndex == 1) _buildRegisterForm(),
                            if (_tabIndex == 2) _buildQrTab(),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildPasswordLoginForm() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        TextField(
          key: const Key('login-username-field'),
          controller: _usernameController,
          decoration: const InputDecoration(
            labelText: '用户名',
            hintText: '请输入用户名（小写字母/数字/_.-）',
          ),
          textInputAction: TextInputAction.next,
        ),
        const SizedBox(height: 12),
        TextField(
          key: const Key('login-password-field'),
          controller: _passwordController,
          decoration: const InputDecoration(labelText: '密码'),
          obscureText: true,
          onSubmitted: (_) => _submitPasswordLogin(),
        ),
        const SizedBox(height: 16),
        FilledButton(
          onPressed: _submitting ? null : _submitPasswordLogin,
          child: Text(_submitting ? '登录中...' : '登录'),
        ),
        const SizedBox(height: 10),
        const Text(
          '已有微信小程序账号可通过右侧「小程序扫码」一键同步登录',
          textAlign: TextAlign.center,
          style: TextStyle(fontSize: 12, color: DioColors.muted),
        ),
      ],
    );
  }

  Widget _buildRegisterForm() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        TextField(
          key: const Key('reg-username-field'),
          controller: _usernameController,
          decoration: const InputDecoration(
            labelText: '用户名',
            hintText: '3~32位，以字母或数字开头，支持 _ . -',
          ),
          textInputAction: TextInputAction.next,
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _nicknameController,
          maxLength: 32,
          decoration: const InputDecoration(
            labelText: '昵称（选填）',
            counterText: '',
            hintText: '用于展示的会员昵称',
          ),
          textInputAction: TextInputAction.next,
        ),
        const SizedBox(height: 12),
        TextField(
          key: const Key('reg-password-field'),
          controller: _passwordController,
          decoration: const InputDecoration(
            labelText: '密码',
            hintText: '8~72位，需同时包含字母和数字',
          ),
          obscureText: true,
          textInputAction: TextInputAction.next,
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _confirmPasswordController,
          decoration: const InputDecoration(labelText: '确认密码'),
          obscureText: true,
          onSubmitted: (_) => _submitRegister(),
        ),
        const SizedBox(height: 16),
        FilledButton(
          onPressed: _submitting ? null : _submitRegister,
          child: Text(_submitting ? '注册中...' : '立即注册并登录'),
        ),
      ],
    );
  }

  Widget _buildQrTab() {
    return Column(
      children: [
        const Text(
          '打开微信小程序，在「首页」或「会员资料」点击「扫码登录网页端」扫描下方二维码',
          textAlign: TextAlign.center,
          style: TextStyle(fontSize: 13, color: DioColors.muted),
        ),
        const SizedBox(height: 16),
        Container(
          width: 210,
          height: 210,
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: DioColors.line),
          ),
          alignment: Alignment.center,
          child: switch (_qrStatus) {
            'loading' => const CircularProgressIndicator(strokeWidth: 2),
            'pending' when _qrBytes != null => Image.memory(_qrBytes!, fit: BoxFit.contain),
            _ => FilledButton(
                onPressed: _loadQrCode,
                child: const Text('刷新二维码'),
              ),
          },
        ),
        const SizedBox(height: 12),
        Text(
          _qrStatus == 'pending'
              ? '等待微信扫码确认 · 剩余 $_qrCountdown'
              : _qrStatus == 'expired'
                  ? '二维码已过期，请点击刷新'
                  : '',
          style: tabularTextStyle.copyWith(fontSize: 13, color: DioColors.muted),
        ),
      ],
    );
  }
}

class _ServerSettingsDialog extends StatefulWidget {
  final AuthController auth;

  const _ServerSettingsDialog({required this.auth});

  @override
  State<_ServerSettingsDialog> createState() => _ServerSettingsDialogState();
}

class _ServerSettingsDialogState extends State<_ServerSettingsDialog> {
  late final TextEditingController _controller;
  String? _errorText;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    _controller = TextEditingController(text: widget.auth.apiBaseUrl);
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  Future<void> _restoreDefault() async {
    if (_saving) return;
    setState(() => _saving = true);
    await widget.auth.setApiBaseUrl('');
    if (mounted) Navigator.of(context).pop();
  }

  Future<void> _save() async {
    if (_saving) return;
    setState(() {
      _saving = true;
      _errorText = null;
    });
    try {
      await widget.auth.setApiBaseUrl(_controller.text);
      if (mounted) Navigator.of(context).pop();
    } on FormatException catch (err) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _errorText = err.message;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('服务器地址设置'),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              '默认连接正式环境 API，如需连本地/测试后端可在此修改：',
              style: TextStyle(fontSize: 12, color: DioColors.muted),
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _controller,
              decoration: InputDecoration(
                labelText: 'API 基础地址',
                hintText: AppConfig.defaultApiBaseUrl,
                errorText: _errorText,
              ),
              keyboardType: TextInputType.url,
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: _saving ? null : _restoreDefault,
          child: const Text('恢复默认'),
        ),
        TextButton(
          onPressed: _saving ? null : () => Navigator.of(context).pop(),
          child: const Text('取消'),
        ),
        FilledButton(
          onPressed: _saving ? null : _save,
          child: const Text('保存'),
        ),
      ],
    );
  }
}
