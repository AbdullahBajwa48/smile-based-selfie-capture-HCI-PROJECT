import 'package:material_ui/material_ui.dart';

import '../tokens/app_tokens.dart';
import 'status_banner.dart';

/// Top bar displaying the screen title and an always-visible [StatusPill].
class SmileAppHeader extends StatelessWidget {
  const SmileAppHeader({
    super.key,
    this.title = 'Smile Capture',
    required this.statusLabel,
    required this.statusTone,
    this.leading,
  });

  final String title;
  final String statusLabel;
  final StatusPillTone statusTone;
  final Widget? leading;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        if (leading != null) ...[
          leading!,
          const SizedBox(width: AppSpacing.sm),
        ],
        Expanded(
          child: Text(
            title,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: AppTypography.screenTitle,
          ),
        ),
        const SizedBox(width: AppSpacing.md12),
        StatusPill(
          label: statusLabel,
          tone: statusTone,
        ),
      ],
    );
  }
}
