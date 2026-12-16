class AppConfig {
  static const String defaultApiBaseUrl = String.fromEnvironment(
    'DIO_API_BASE_URL',
    defaultValue: 'https://mujinsong.top/dio_wapp/api/v1',
  );

  static const Duration requestTimeout = Duration(seconds: 15);

  /// Trims whitespace and trailing slashes, returning null when the URL is not http(s).
  static String? normalizeApiBaseUrl(String raw) {
    final trimmed = raw.trim().replaceAll(RegExp(r'/+$'), '');
    if (trimmed.isEmpty) {
      return null;
    }
    final uri = Uri.tryParse(trimmed);
    if (uri == null || !uri.hasScheme || uri.host.isEmpty) {
      return null;
    }
    if (uri.scheme != 'http' && uri.scheme != 'https') {
      return null;
    }
    return uri.toString().replaceAll(RegExp(r'/+$'), '');
  }
}
