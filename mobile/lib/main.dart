import 'dart:ui';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'screens/home_screen.dart';
import 'screens/settings_screen.dart';
import 'screens/stream_screen.dart';
import 'screens/trackpad_screen.dart';
import 'services/hub_client.dart';
import 'theme/bento_theme.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  SystemChrome.setSystemUIOverlayStyle(
    const SystemUiOverlayStyle(
      statusBarColor: Colors.transparent,
      statusBarIconBrightness: Brightness.light,
      systemNavigationBarColor: BentoColors.bg,
      systemNavigationBarIconBrightness: Brightness.light,
    ),
  );
  runApp(const ScrcpyHubMobileApp());
}

class ScrcpyHubMobileApp extends StatefulWidget {
  const ScrcpyHubMobileApp({super.key});

  @override
  State<ScrcpyHubMobileApp> createState() => _ScrcpyHubMobileAppState();
}

class _ScrcpyHubMobileAppState extends State<ScrcpyHubMobileApp> {
  final HubClient _hub = HubClient();
  int _tabIndex = 0;

  @override
  void initState() {
    super.initState();
    _hub.init();
  }

  @override
  void dispose() {
    _hub.dispose();
    super.dispose();
  }

  void _selectTab(int idx) {
    if (_tabIndex == idx) return;
    HapticFeedback.selectionClick();
    setState(() => _tabIndex = idx);
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: _hub,
      builder: (context, _) {
        final accent = _hub.accentColor;
        final ink = BentoColors.inkFor(accent);

        Widget currentPage;
        switch (_tabIndex) {
          case 1:
            currentPage = StreamScreen(key: const ValueKey('stream'), hub: _hub);
            break;
          case 2:
            currentPage = TrackpadScreen(key: const ValueKey('pad'), hub: _hub);
            break;
          case 3:
            currentPage = SettingsScreen(key: const ValueKey('host'), hub: _hub);
            break;
          default:
            currentPage = HomeScreen(
              key: const ValueKey('home'),
              hub: _hub,
              onOpenStream: () => _selectTab(1),
              onOpenTrackpad: () => _selectTab(2),
              onOpenSettings: () => _selectTab(3),
            );
        }

        return MaterialApp(
          title: 'ScrcpyHub Mobile',
          debugShowCheckedModeBanner: false,
          theme: buildBentoTheme(accent),
          home: Scaffold(
            body: BentoStudioBackdrop(
              child: SafeArea(
                bottom: false,
                child: Stack(
                  children: [
                    // Smooth Spring Slide + Fade Page Transition
                    AnimatedSwitcher(
                      duration: const Duration(milliseconds: 260),
                      switchInCurve: Curves.easeOutCubic,
                      switchOutCurve: Curves.easeInCubic,
                      transitionBuilder: (child, anim) {
                        final offsetAnim = Tween<Offset>(
                          begin: const Offset(0, 0.03),
                          end: Offset.zero,
                        ).animate(anim);
                        return FadeTransition(
                          opacity: anim,
                          child: SlideTransition(position: offsetAnim, child: child),
                        );
                      },
                      child: currentPage,
                    ),

                    // Frosted Liquid Glass Floating Bottom Dock
                    Positioned(
                      left: 16,
                      right: 16,
                      bottom: 14,
                      child: SafeArea(
                        top: false,
                        child: ClipRRect(
                          borderRadius: BorderRadius.circular(24),
                          child: BackdropFilter(
                            filter: ImageFilter.blur(sigmaX: 22, sigmaY: 22),
                            child: Container(
                              height: 64,
                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 7),
                              decoration: BoxDecoration(
                                color: const Color(0xB81A1A20),
                                gradient: const LinearGradient(
                                  begin: Alignment.topLeft,
                                  end: Alignment.bottomRight,
                                  colors: [Color(0x1EFFFFFF), Color(0x06FFFFFF)],
                                ),
                                borderRadius: BorderRadius.circular(24),
                                border: Border.all(color: BentoColors.borderHi),
                                boxShadow: const [
                                  BoxShadow(color: Color(0x88000000), blurRadius: 28, offset: Offset(0, 12)),
                                ],
                              ),
                              child: Row(
                                mainAxisAlignment: MainAxisAlignment.spaceAround,
                                children: [
                                  _DockBtn(
                                    icon: Icons.grid_view_rounded,
                                    label: 'Home',
                                    active: _tabIndex == 0,
                                    accent: accent,
                                    ink: ink,
                                    onTap: () => _selectTab(0),
                                  ),
                                  _DockBtn(
                                    icon: Icons.cast_rounded,
                                    label: 'Stream',
                                    active: _tabIndex == 1,
                                    accent: accent,
                                    ink: ink,
                                    onTap: () => _selectTab(1),
                                  ),
                                  _DockBtn(
                                    icon: Icons.touch_app_rounded,
                                    label: 'Pad',
                                    active: _tabIndex == 2,
                                    accent: accent,
                                    ink: ink,
                                    onTap: () => _selectTab(2),
                                  ),
                                  _DockBtn(
                                    icon: Icons.tune_rounded,
                                    label: 'Host',
                                    active: _tabIndex == 3,
                                    accent: accent,
                                    ink: ink,
                                    onTap: () => _selectTab(3),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        );
      },
    );
  }
}

class _DockBtn extends StatelessWidget {
  final IconData icon;
  final String label;
  final bool active;
  final Color accent;
  final Color ink;
  final VoidCallback onTap;

  const _DockBtn({
    required this.icon,
    required this.label,
    required this.active,
    required this.accent,
    required this.ink,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: BentoPressScale(
        onTap: onTap,
        scaleDown: 0.92,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 220),
          curve: Curves.easeOutBack,
          margin: const EdgeInsets.symmetric(horizontal: 3),
          decoration: BoxDecoration(
            color: active ? accent : Colors.transparent,
            borderRadius: BorderRadius.circular(16),
            boxShadow: active
                ? [BoxShadow(color: accent.withValues(alpha: 0.24), blurRadius: 12, offset: const Offset(0, 4))]
                : null,
          ),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(icon, size: 19, color: active ? ink : BentoColors.textMuted),
              if (active) ...[
                const SizedBox(width: 6),
                Text(
                  label,
                  style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: ink),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
