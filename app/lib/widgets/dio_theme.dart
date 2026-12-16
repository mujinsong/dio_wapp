import 'package:material_ui/material_ui.dart';

class DioColors {
  static const Color ink = Color(0xFF111827);
  static const Color inkSoft = Color(0xFF172033);
  static const Color muted = Color(0xFF667085);
  static const Color line = Color(0xFFE5EAF2);
  static const Color bg = Color(0xFFF7F8FB);
  static const Color surface = Color(0xFFFFFFFF);
  static const Color gold = Color(0xFFF7C948);
  static const Color coral = Color(0xFFEF5B5B);
  static const Color teal = Color(0xFF2F9C95);
  static const Color green = Color(0xFF16A34A);
  static const Color danger = Color(0xFFB42318);
  static const Color dangerBg = Color(0xFFFEF3F2);
  static const Color warnBg = Color(0xFFFFFBEB);
  static const Color warnBorder = Color(0xFFFDE68A);
  static const Color warnInk = Color(0xFF92400E);
}

const TextStyle tabularTextStyle = TextStyle(
  fontFeatures: [FontFeature.tabularFigures()],
);

ThemeData buildDioTheme() {
  const scheme = ColorScheme.light(
    primary: DioColors.ink,
    onPrimary: Colors.white,
    secondary: DioColors.gold,
    onSecondary: DioColors.ink,
    surface: DioColors.surface,
    onSurface: DioColors.inkSoft,
    error: DioColors.danger,
  );
  return ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    scaffoldBackgroundColor: DioColors.bg,
    appBarTheme: const AppBarTheme(
      backgroundColor: DioColors.surface,
      foregroundColor: DioColors.ink,
      elevation: 0,
      scrolledUnderElevation: 0.5,
      surfaceTintColor: Colors.transparent,
      titleTextStyle: TextStyle(
        color: DioColors.ink,
        fontSize: 18,
        fontWeight: FontWeight.w800,
      ),
    ),
    cardTheme: CardThemeData(
      color: DioColors.surface,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12),
        side: const BorderSide(color: DioColors.line),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: DioColors.surface,
      contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(10),
        borderSide: const BorderSide(color: Color(0xFFD0D5DD)),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(10),
        borderSide: const BorderSide(color: Color(0xFFD0D5DD)),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(10),
        borderSide: const BorderSide(color: DioColors.ink, width: 1.5),
      ),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: DioColors.ink,
        foregroundColor: Colors.white,
        minimumSize: const Size(0, 44),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(10),
        ),
        textStyle: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: DioColors.ink,
        side: const BorderSide(color: DioColors.line),
        minimumSize: const Size(0, 44),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(10),
        ),
        textStyle: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14),
      ),
    ),
    navigationBarTheme: const NavigationBarThemeData(
      backgroundColor: DioColors.surface,
      indicatorColor: Color(0xFFE9EDF5),
      labelBehavior: NavigationDestinationLabelBehavior.alwaysShow,
    ),
  );
}

class TicketStripeBar extends StatelessWidget {
  final double height;
  const TicketStripeBar({super.key, this.height = 6});

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      height: height,
      child: Row(
        children: List.generate(9, (index) {
          final color = switch (index % 3) {
            0 => DioColors.gold,
            1 => DioColors.coral,
            _ => DioColors.teal,
          };
          return Expanded(child: Container(color: color));
        }),
      ),
    );
  }
}

class StatusBadge extends StatelessWidget {
  final String label;
  final Color background;
  final Color foreground;

  const StatusBadge({
    super.key,
    required this.label,
    required this.background,
    required this.foreground,
  });

  factory StatusBadge.forOrderStatus(String status, String label) {
    return switch (status) {
      'pending' => StatusBadge(
          label: label,
          background: const Color(0xFFFEF3C7),
          foreground: const Color(0xFF92400E),
        ),
      'redeemed' => StatusBadge(
          label: label,
          background: const Color(0xFFDCFCE7),
          foreground: const Color(0xFF166534),
        ),
      _ => StatusBadge(
          label: label,
          background: const Color(0xFFF1F5F9),
          foreground: const Color(0xFF475569),
        ),
    };
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: background,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        label,
        style: TextStyle(
          color: foreground,
          fontSize: 12,
          fontWeight: FontWeight.w700,
        ),
      ),
    );
  }
}

class AlertBanner extends StatelessWidget {
  final String message;
  final bool isSuccess;

  const AlertBanner({
    super.key,
    required this.message,
    this.isSuccess = false,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      decoration: BoxDecoration(
        color: isSuccess ? const Color(0xFFECFDF3) : DioColors.dangerBg,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(
          color: isSuccess ? const Color(0xFFABEFC6) : const Color(0xFFFECDCA),
        ),
      ),
      child: Text(
        message,
        style: TextStyle(
          color: isSuccess ? const Color(0xFF027A48) : DioColors.danger,
          fontSize: 13,
          fontWeight: FontWeight.w600,
        ),
      ),
    );
  }
}
