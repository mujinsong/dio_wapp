import 'dart:async';
import 'dart:typed_data';

import 'package:material_ui/material_ui.dart';

import '../models/api_models.dart';
import '../services/auth_controller.dart';
import '../utils/formatters.dart';
import '../widgets/dio_theme.dart';

class IdentityQrScreen extends StatefulWidget {
  const IdentityQrScreen({super.key});

  @override
  State<IdentityQrScreen> createState() => _IdentityQrScreenState();
}

class _IdentityQrScreenState extends State<IdentityQrScreen> {
  Uint8List? _qrBytes;
  bool _loading = true;
  String? _error;
  String _countdown = '--:--';
  bool _expired = false;
  Timer? _timer;
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!_started) {
      _started = true;
      unawaited(_loadQr());
    }
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  Future<void> _loadQr() async {
    _timer?.cancel();
    setState(() {
      _loading = true;
      _error = null;
      _expired = false;
    });

    final auth = AuthScope.of(context);
    try {
      final qr = await auth.api.createIdentityQrCode();
      if (!mounted) return;
      final bytes = decodeDataUrlImage(qr.qrImage);
      setState(() {
        _qrBytes = bytes;
        _loading = false;
      });
      _startCountdown(qr);
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = err.toString();
      });
    }
  }

  void _startCountdown(IdentityQrCode qr) {
    void tick() {
      if (!mounted) return;
      final expiresAt = qr.expiresAt;
      if (expiresAt == null) return;
      final remaining = expiresAt.difference(DateTime.now());
      if (remaining.inMilliseconds <= 0) {
        _timer?.cancel();
        setState(() {
          _countdown = '00:00';
          _expired = true;
        });
      } else {
        setState(() {
          _countdown = formatRemaining(remaining);
          _expired = false;
        });
      }
    }

    tick();
    _timer = Timer.periodic(const Duration(seconds: 1), (_) => tick());
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('我的会员身份码')),
      body: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(20),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 420),
            child: Card(
              child: Padding(
                padding: const EdgeInsets.all(22),
                child: Column(
                  children: [
                    const Text(
                      '现场购券 / 积分发放码',
                      style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
                    ),
                    const SizedBox(height: 6),
                    const Text(
                      '请向现场工作人员出示此二维码，5 分钟内有效且一次性生效',
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 13, color: DioColors.muted),
                    ),
                    if (_error != null) ...[
                      const SizedBox(height: 14),
                      AlertBanner(message: _error!),
                    ],
                    const SizedBox(height: 18),
                    Container(
                      width: 240,
                      height: 240,
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(color: DioColors.line),
                      ),
                      alignment: Alignment.center,
                      child: _loading
                          ? const CircularProgressIndicator(strokeWidth: 2)
                          : _expired || _qrBytes == null
                              ? const Text(
                                  '二维码已过期，请点击下方刷新',
                                  textAlign: TextAlign.center,
                                  style: TextStyle(color: DioColors.muted),
                                )
                              : Image.memory(_qrBytes!, fit: BoxFit.contain),
                    ),
                    const SizedBox(height: 12),
                    Text(
                      _expired ? '已失效' : '剩余有效时间 $_countdown',
                      style: tabularTextStyle.copyWith(
                        fontSize: 13,
                        color: DioColors.muted,
                      ),
                    ),
                    const SizedBox(height: 18),
                    SizedBox(
                      width: double.infinity,
                      child: FilledButton(
                        onPressed: _loading ? null : _loadQr,
                        child: Text(_loading ? '刷新中...' : '刷新身份二维码'),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
