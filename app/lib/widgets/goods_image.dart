import 'package:material_ui/material_ui.dart';

import '../utils/formatters.dart';

class GoodsCoverImage extends StatelessWidget {
  final String imageUrl;
  final double height;
  final BorderRadius? borderRadius;

  const GoodsCoverImage({
    super.key,
    required this.imageUrl,
    this.height = 156,
    this.borderRadius,
  });

  @override
  Widget build(BuildContext context) {
    final safeUrl = safeImageUrl(imageUrl);
    final child = safeUrl.isEmpty
        ? _fallback()
        : Image.network(
            safeUrl,
            width: double.infinity,
            height: height,
            fit: BoxFit.cover,
            errorBuilder: (_, _, _) => _fallback(),
            loadingBuilder: (_, widget, progress) {
              if (progress == null) return widget;
              return _fallback();
            },
          );

    return ClipRRect(
      borderRadius: borderRadius ?? BorderRadius.zero,
      child: SizedBox(
        width: double.infinity,
        height: height,
        child: child,
      ),
    );
  }

  Widget _fallback() {
    return Container(
      color: const Color(0xFFE9EEF5),
      alignment: Alignment.center,
      child: const Text(
        'DIO',
        style: TextStyle(
          fontSize: 28,
          fontWeight: FontWeight.w900,
          letterSpacing: 2,
          color: Color(0xFF94A3B8),
        ),
      ),
    );
  }
}
