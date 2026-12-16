import 'package:material_ui/material_ui.dart';

import 'screens/login_screen.dart';
import 'screens/main_shell.dart';
import 'services/auth_controller.dart';
import 'widgets/dio_theme.dart';

class DioApp extends StatelessWidget {
  final AuthController authController;

  const DioApp({super.key, required this.authController});

  @override
  Widget build(BuildContext context) {
    return AuthScope(
      controller: authController,
      child: AnimatedBuilder(
        animation: authController,
        builder: (context, _) {
          return MaterialApp(
            title: 'DIO POINTS',
            debugShowCheckedModeBanner: false,
            theme: buildDioTheme(),
            home: authController.isAuthenticated
                ? const MainShell()
                : const LoginScreen(),
          );
        },
      ),
    );
  }
}
