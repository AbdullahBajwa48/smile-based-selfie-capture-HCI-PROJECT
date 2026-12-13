import 'package:go_router/go_router.dart';

import '../../features/capture/presentation/capture_page.dart';
import '../../features/capture/presentation/preview_page.dart';
import '../../features/permissions/presentation/permission_page.dart';

final appRouter = GoRouter(
  initialLocation: '/permission',
  routes: [
    GoRoute(
      path: '/permission',
      builder: (context, state) => const PermissionPage(),
    ),
    GoRoute(
      path: '/capture',
      builder: (context, state) => const CapturePage(),
    ),
    GoRoute(
      path: '/preview',
      builder: (context, state) {
        final args = state.extra as PreviewArgs?;
        if (args == null) {
          return const CapturePage();
        }
        return PreviewPage(
          imagePath: args.imagePath,
          savedToGallery: args.savedToGallery,
        );
      },
    ),
  ],
);
