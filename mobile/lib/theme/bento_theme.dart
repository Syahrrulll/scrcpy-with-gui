import 'dart:ui';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

/// Monochrome Architectural Liquid Glass Bento OS Design Tokens
/// Frosted smoked obsidian crystal + crisp off-white tactile controls + spring haptics.
class BentoColors {
  static const bg = Color(0xFF0A0A0D);
  static const shell = Color(0xFF141418);
  static const surface = Color(0xA61D1D22); // Frosted smoked glass
  static const surfaceSolid = Color(0xFF1C1C20);
  static const surface2 = Color(0xB3282830);
  static const surface3 = Color(0xCC363640);
  static const recess = Color(0xA8121216);

  static const border = Color(0x1EFFFFFF); // Crisp glass rim
  static const borderHi = Color(0x38FFFFFF);

  static const text = Color(0xFFF4F4F5);
  static const textDim = Color(0xFFB4B4BD);
  static const textMuted = Color(0xFF7D7D87);

  static const green = Color(0xFF4ADE80);
  static const red = Color(0xFFF87171);
  static const amber = Color(0xFFFBBF24);

  static const accentPresets = <String, Color>{
    'Chalk White': Color(0xFFF4F4F5),
    'Aluminum': Color(0xFFD4D4D8),
    'Warm Stone': Color(0xFFE7E5E4),
    'Braun Orange': Color(0xFFF97316),
    'Signal Green': Color(0xFF4ADE80),
  };

  static Color inkFor(Color accent) {
    final luma = 0.299 * accent.r + 0.587 * accent.g + 0.114 * accent.b;
    return luma > 0.56 ? const Color(0xFF111113) : Colors.white;
  }
}

ThemeData buildBentoTheme(Color accent) {
  final ink = BentoColors.inkFor(accent);
  return ThemeData(
    brightness: Brightness.dark,
    useMaterial3: true,
    scaffoldBackgroundColor: BentoColors.bg,
    colorScheme: ColorScheme.dark(
      surface: BentoColors.surfaceSolid,
      primary: accent,
      onPrimary: ink,
      secondary: BentoColors.surface2,
      onSecondary: BentoColors.text,
      error: BentoColors.red,
    ),
    textTheme: const TextTheme(
      headlineSmall: TextStyle(
        fontSize: 22,
        fontWeight: FontWeight.w700,
        letterSpacing: -0.6,
        color: BentoColors.text,
      ),
      titleMedium: TextStyle(
        fontSize: 15,
        fontWeight: FontWeight.w600,
        letterSpacing: -0.2,
        color: BentoColors.text,
      ),
      bodyMedium: TextStyle(
        fontSize: 13,
        color: BentoColors.textDim,
        height: 1.45,
      ),
      labelSmall: TextStyle(
        fontSize: 11,
        fontWeight: FontWeight.w600,
        letterSpacing: 0.4,
        color: BentoColors.textMuted,
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: BentoColors.recess,
      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(13),
        borderSide: const BorderSide(color: BentoColors.border),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(13),
        borderSide: const BorderSide(color: BentoColors.border),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(13),
        borderSide: const BorderSide(color: BentoColors.borderHi, width: 1.3),
      ),
      hintStyle: const TextStyle(color: BentoColors.textMuted, fontSize: 13),
    ),
  );
}

/// Static Monochrome Studio Light Backdrop — gives real Liquid Glass refraction behind frosted tiles
class BentoStudioBackdrop extends StatelessWidget {
  final Widget child;
  const BentoStudioBackdrop({super.key, required this.child});

  @override
  Widget build(BuildContext context) {
    return Stack(
      children: [
        Positioned.fill(
          child: DecoratedBox(
            decoration: const BoxDecoration(
              gradient: LinearGradient(
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
                colors: [Color(0xFF18181D), Color(0xFF0C0C0F), Color(0xFF08080A)],
                stops: [0.0, 0.55, 1.0],
              ),
            ),
          ),
        ),
        // Subtle monochrome silver light ray top-right
        Positioned(
          top: -90,
          right: -70,
          child: IgnorePointer(
            child: Container(
              width: 320,
              height: 320,
              decoration: const BoxDecoration(
                shape: BoxShape.circle,
                gradient: RadialGradient(
                  colors: [Color(0x28FFFFFF), Color(0x0AFFFFFF), Color(0x00FFFFFF)],
                  stops: [0.0, 0.45, 1.0],
                ),
              ),
            ),
          ),
        ),
        // Soft counter light pocket bottom-left
        Positioned(
          bottom: 40,
          left: -100,
          child: IgnorePointer(
            child: Container(
              width: 300,
              height: 300,
              decoration: const BoxDecoration(
                shape: BoxShape.circle,
                gradient: RadialGradient(
                  colors: [Color(0x1EFFFFFF), Color(0x06FFFFFF), Color(0x00FFFFFF)],
                  stops: [0.0, 0.5, 1.0],
                ),
              ),
            ),
          ),
        ),
        child,
      ],
    );
  }
}

/// Frosted Liquid Glass Bento Tile with specular diagonal sheen & crisp hairline border
class BentoTile extends StatelessWidget {
  final Widget child;
  final EdgeInsetsGeometry padding;
  final Color? color;
  final Color? borderColor;
  final double radius;
  final double blurSigma;
  final VoidCallback? onTap;

  const BentoTile({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(16),
    this.color,
    this.borderColor,
    this.radius = 22,
    this.blurSigma = 16,
    this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final content = ClipRRect(
      borderRadius: BorderRadius.circular(radius),
      child: BackdropFilter(
        filter: ImageFilter.blur(sigmaX: blurSigma, sigmaY: blurSigma),
        child: Container(
          padding: padding,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(radius),
            color: color ?? BentoColors.surface,
            gradient: const LinearGradient(
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
              colors: [Color(0x16FFFFFF), Color(0x05FFFFFF), Color(0x00FFFFFF)],
              stops: [0.0, 0.42, 1.0],
            ),
            border: Border.all(color: borderColor ?? BentoColors.border, width: 1),
            boxShadow: const [
              BoxShadow(color: Color(0x4D000000), blurRadius: 24, offset: Offset(0, 12)),
            ],
          ),
          child: child,
        ),
      ),
    );
    if (onTap == null) return content;
    return BentoPressScale(onTap: onTap!, child: content);
  }
}

/// Tactile Spring Press Animation + Subtle Haptic Feedback
class BentoPressScale extends StatefulWidget {
  final Widget child;
  final VoidCallback? onTap;
  final double scaleDown;

  const BentoPressScale({
    super.key,
    required this.child,
    this.onTap,
    this.scaleDown = 0.95,
  });

  @override
  State<BentoPressScale> createState() => _BentoPressScaleState();
}

class _BentoPressScaleState extends State<BentoPressScale> {
  bool _pressed = false;

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTapDown: widget.onTap == null ? null : (_) => setState(() => _pressed = true),
      onTapUp: widget.onTap == null
          ? null
          : (_) {
              setState(() => _pressed = false);
              HapticFeedback.selectionClick();
              widget.onTap?.call();
            },
      onTapCancel: () => setState(() => _pressed = false),
      child: AnimatedScale(
        scale: _pressed ? widget.scaleDown : 1.0,
        duration: const Duration(milliseconds: 140),
        curve: Curves.easeOutBack,
        child: widget.child,
      ),
    );
  }
}

/// Smooth Staggered Bento Entrance Animation (GPU transform + opacity only)
class BentoEntrance extends StatefulWidget {
  final Widget child;
  final int delayMs;
  const BentoEntrance({super.key, required this.child, this.delayMs = 0});

  @override
  State<BentoEntrance> createState() => _BentoEntranceState();
}

class _BentoEntranceState extends State<BentoEntrance> {
  bool _visible = false;

  @override
  void initState() {
    super.initState();
    Future.delayed(Duration(milliseconds: widget.delayMs), () {
      if (mounted) setState(() => _visible = true);
    });
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedOpacity(
      opacity: _visible ? 1.0 : 0.0,
      duration: const Duration(milliseconds: 340),
      curve: Curves.easeOutCubic,
      child: AnimatedSlide(
        offset: _visible ? Offset.zero : const Offset(0, 0.045),
        duration: const Duration(milliseconds: 380),
        curve: Curves.easeOutCubic,
        child: widget.child,
      ),
    );
  }
}

class BentoPillTag extends StatelessWidget {
  final String text;
  final Color? dotColor;
  final Color? bgColor;
  final Color? textColor;

  const BentoPillTag({
    super.key,
    required this.text,
    this.dotColor,
    this.bgColor,
    this.textColor,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(
        color: bgColor ?? BentoColors.surface2,
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: BentoColors.border),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (dotColor != null) ...[
            Container(
              width: 6,
              height: 6,
              decoration: BoxDecoration(color: dotColor, shape: BoxShape.circle),
            ),
            const SizedBox(width: 6),
          ],
          Text(
            text,
            style: TextStyle(
              fontSize: 11,
              fontWeight: FontWeight.w600,
              color: textColor ?? BentoColors.text,
              fontFeatures: const [FontFeature.tabularFigures()],
            ),
          ),
        ],
      ),
    );
  }
}

class BentoPrimaryButton extends StatelessWidget {
  final String label;
  final IconData? icon;
  final VoidCallback? onPressed;
  final Color accent;
  final bool fullWidth;
  final double height;

  const BentoPrimaryButton({
    super.key,
    required this.label,
    required this.accent,
    this.icon,
    this.onPressed,
    this.fullWidth = true,
    this.height = 46,
  });

  @override
  Widget build(BuildContext context) {
    final ink = BentoColors.inkFor(accent);
    final enabled = onPressed != null;
    return BentoPressScale(
      onTap: enabled
          ? () {
              HapticFeedback.lightImpact();
              onPressed!();
            }
          : null,
      scaleDown: 0.97,
      child: Container(
        height: height,
        width: fullWidth ? double.infinity : null,
        padding: const EdgeInsets.symmetric(horizontal: 18),
        decoration: BoxDecoration(
          color: enabled ? accent : BentoColors.surface2,
          borderRadius: BorderRadius.circular(999),
          boxShadow: enabled
              ? [BoxShadow(color: accent.withValues(alpha: 0.22), blurRadius: 18, offset: const Offset(0, 6))]
              : null,
        ),
        child: Row(
          mainAxisSize: fullWidth ? MainAxisSize.max : MainAxisSize.min,
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            if (icon != null) ...[
              Icon(icon, size: 17, color: enabled ? ink : BentoColors.textMuted),
              const SizedBox(width: 8),
            ],
            Text(
              label,
              style: TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w700,
                letterSpacing: -0.2,
                color: enabled ? ink : BentoColors.textMuted,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class BentoSecondaryButton extends StatelessWidget {
  final String label;
  final IconData? icon;
  final VoidCallback? onPressed;
  final bool danger;
  final double height;

  const BentoSecondaryButton({
    super.key,
    required this.label,
    this.icon,
    this.onPressed,
    this.danger = false,
    this.height = 42,
  });

  @override
  Widget build(BuildContext context) {
    final enabled = onPressed != null;
    return BentoPressScale(
      onTap: onPressed,
      scaleDown: 0.96,
      child: Container(
        height: height,
        padding: const EdgeInsets.symmetric(horizontal: 14),
        decoration: BoxDecoration(
          color: danger ? const Color(0x26F87171) : BentoColors.surface2,
          borderRadius: BorderRadius.circular(999),
          border: Border.all(
            color: danger ? const Color(0x66F87171) : BentoColors.borderHi,
          ),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            if (icon != null) ...[
              Icon(
                icon,
                size: 15,
                color: !enabled ? BentoColors.textMuted : (danger ? BentoColors.red : BentoColors.text),
              ),
              const SizedBox(width: 6),
            ],
            Text(
              label,
              style: TextStyle(
                fontSize: 12.5,
                fontWeight: FontWeight.w600,
                color: !enabled ? BentoColors.textMuted : (danger ? BentoColors.red : BentoColors.text),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
