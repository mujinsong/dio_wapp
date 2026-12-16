import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'app.dart';
import 'services/auth_controller.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final prefs = await SharedPreferences.getInstance();
  final authController = AuthController(prefs: prefs);
  if (authController.isAuthenticated) {
    unawaited(authController.refreshMe().catchError((_) => null));
  }
  runApp(DioApp(authController: authController));
}
