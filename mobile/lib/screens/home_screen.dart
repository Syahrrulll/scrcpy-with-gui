import 'package:flutter/material.dart';
import '../services/hub_client.dart';
import '../theme/bento_theme.dart';

class HomeScreen extends StatelessWidget {
  final HubClient hub;
  final VoidCallback onOpenStream;
  final VoidCallback onOpenTrackpad;
  final VoidCallback onOpenSettings;

  const HomeScreen({
    super.key,
    required this.hub,
    required this.onOpenStream,
    required this.onOpenTrackpad,
    required this.onOpenSettings,
  });

  @override
  Widget build(BuildContext context) {
    final accent = hub.accentColor;
    final ink = BentoColors.inkFor(accent);

    return RefreshIndicator(
      color: accent,
      backgroundColor: BentoColors.surface,
      onRefresh: () => hub.autoConnect(),
      child: ListView(
        padding: const EdgeInsets.fromLTRB(14, 10, 14, 110),
        children: [
          // Top Monochrome Status Bar
          Row(
            children: [
              Container(
                width: 38,
                height: 38,
                decoration: BoxDecoration(color: accent, shape: BoxShape.circle),
                child: Icon(Icons.smartphone_rounded, color: ink, size: 19),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'ScrcpyHub',
                      style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700, letterSpacing: -0.4),
                    ),
                    Text(
                      hub.statusMessage,
                      style: const TextStyle(fontSize: 11, color: BentoColors.textMuted),
                      overflow: TextOverflow.ellipsis,
                    ),
                  ],
                ),
              ),
              BentoPillTag(
                text: hub.connected ? (hub.usingAdbReverse ? 'ADB' : 'LAN') : 'OFFLINE',
                dotColor: hub.connected ? BentoColors.green : BentoColors.red,
              ),
              const SizedBox(width: 8),
              InkWell(
                borderRadius: BorderRadius.circular(999),
                onTap: () => hub.autoConnect(),
                child: Container(
                  width: 36,
                  height: 36,
                  decoration: BoxDecoration(
                    color: BentoColors.surface,
                    shape: BoxShape.circle,
                    border: Border.all(color: BentoColors.border),
                  ),
                  child: const Icon(Icons.refresh_rounded, size: 17, color: BentoColors.textDim),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),

          // Bento Tile 1: Main PC GPU Host Stage
          BentoEntrance(
            delayMs: 40,
            child: BentoTile(
            padding: const EdgeInsets.all(18),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    BentoPillTag(
                      text: hub.streamRunning ? 'STREAMING LIVE' : 'GPU HOST READY',
                      dotColor: hub.streamRunning ? BentoColors.green : BentoColors.textDim,
                    ),
                    Text(
                      hub.bestEncoder,
                      style: const TextStyle(
                        fontSize: 11.5,
                        fontWeight: FontWeight.w700,
                        color: BentoColors.textDim,
                        fontFeatures: [FontFeature.tabularFigures()],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 14),
                Text(
                  hub.connected ? hub.gpuName : 'PC Belum Terhubung',
                  style: const TextStyle(
                    fontSize: 22,
                    fontWeight: FontWeight.w700,
                    letterSpacing: -0.6,
                    color: BentoColors.text,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  hub.connected
                      ? 'DXGI Hardware Capture · ${hub.resolution} @ ${hub.targetFps} FPS'
                      : 'Pastikan ScrcpyHub.bat berjalan di PC, lalu tap Connect di Settings.',
                  style: const TextStyle(fontSize: 12.5, color: BentoColors.textMuted),
                ),
                const SizedBox(height: 16),

                // 3-Cell Monochrome Telemetry Strip
                Row(
                  children: [
                    _MetricCell(label: 'CAPTURE', value: hub.bestCapture == 'ddagrab' ? 'DXGI' : 'GDI'),
                    const SizedBox(width: 8),
                    _MetricCell(label: 'FPS', value: hub.streamRunning ? '${hub.liveFps}' : '${hub.targetFps}'),
                    const SizedBox(width: 8),
                    _MetricCell(
                      label: 'BITRATE',
                      value: hub.streamRunning ? '${hub.liveBitrateMbps}M' : '${hub.bitrateMbps}M',
                    ),
                  ],
                ),
                const SizedBox(height: 16),

                Row(
                  children: [
                    Expanded(
                      child: BentoPrimaryButton(
                        label: hub.connected ? 'Open 60 FPS Stream' : 'Reconnect PC',
                        icon: hub.connected ? Icons.play_arrow_rounded : Icons.wifi_find_rounded,
                        accent: accent,
                        onPressed: hub.connected ? onOpenStream : onOpenSettings,
                      ),
                    ),
                    const SizedBox(width: 8),
                    InkWell(
                      borderRadius: BorderRadius.circular(999),
                      onTap: onOpenTrackpad,
                      child: Container(
                        width: 46,
                        height: 46,
                        decoration: BoxDecoration(
                          color: BentoColors.surface2,
                          shape: BoxShape.circle,
                          border: Border.all(color: BentoColors.borderHi),
                        ),
                        child: const Icon(Icons.touch_app_rounded, size: 19, color: BentoColors.text),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
          ),
          const SizedBox(height: 12),

          // Bento Row 2: Tactile Remote Control Deck (Image 1 Signature!)
          BentoEntrance(
            delayMs: 110,
            child: BentoTile(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('Remote Control Deck', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
                        SizedBox(height: 2),
                        Text('Kontrol instan desktop Windows', style: TextStyle(fontSize: 11.5, color: BentoColors.textMuted)),
                      ],
                    ),
                    BentoPillTag(text: 'WS DIRECT', dotColor: hub.connected ? BentoColors.green : BentoColors.textMuted),
                  ],
                ),
                const SizedBox(height: 16),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                  children: [
                    _DeckCircleBtn(
                      icon: Icons.desktop_windows_rounded,
                      tooltip: 'Win+D',
                      onTap: () => hub.sendInput({'type': 'combo', 'keys': ['win', 'd']}),
                    ),
                    _DeckCircleBtn(
                      icon: Icons.tab_rounded,
                      tooltip: 'Alt+Tab',
                      onTap: () => hub.sendInput({'type': 'combo', 'keys': ['alt', 'tab']}),
                    ),
                    // Large Center Primary Off-White Circle Button
                    BentoPressScale(
                      onTap: onOpenStream,
                      scaleDown: 0.90,
                      child: Container(
                        width: 58,
                        height: 58,
                        decoration: BoxDecoration(
                          color: accent,
                          shape: BoxShape.circle,
                          boxShadow: [
                            BoxShadow(color: accent.withValues(alpha: 0.28), blurRadius: 20, offset: const Offset(0, 6)),
                          ],
                        ),
                        child: Icon(Icons.cast_rounded, color: ink, size: 24),
                      ),
                    ),
                    _DeckCircleBtn(
                      icon: Icons.keyboard_return_rounded,
                      tooltip: 'Enter',
                      onTap: () => hub.sendInput({'type': 'key', 'key': 'enter'}),
                    ),
                    _DeckCircleBtn(
                      icon: Icons.close_rounded,
                      tooltip: 'Alt+F4',
                      onTap: () => hub.sendInput({'type': 'combo', 'keys': ['alt', 'f4']}),
                    ),
                  ],
                ),
              ],
            ),
          ),
          ),
          const SizedBox(height: 12),

          // Bento Row 3: PC App & Steam Game Library (with Image 1 Off-White Active Row!)
          BentoEntrance(
            delayMs: 180,
            child: BentoTile(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const BentoPillTag(text: 'PC Apps & Steam'),
                    BentoSecondaryButton(
                      label: 'Scan Steam',
                      icon: Icons.radar_rounded,
                      height: 32,
                      onPressed: hub.connected
                          ? () async {
                              final n = await hub.scanSteamGames();
                              if (context.mounted) {
                                ScaffoldMessenger.of(context).showSnackBar(
                                  SnackBar(content: Text('Ditemukan $n game Steam di PC')),
                                );
                              }
                            }
                          : null,
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                if (hub.apps.isEmpty)
                  const Padding(
                    padding: EdgeInsets.symmetric(vertical: 12),
                    child: Text(
                      'Hubungkan ke PC untuk melihat daftar aplikasi & game Steam.',
                      style: TextStyle(fontSize: 12.5, color: BentoColors.textMuted),
                    ),
                  )
                else
                  ...hub.apps.map((app) {
                    final active = app.id == hub.selectedAppId;
                    return Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: InkWell(
                        borderRadius: BorderRadius.circular(14),
                        onTap: () async {
                          try {
                            await hub.launchApp(app.id);
                            if (context.mounted) {
                              ScaffoldMessenger.of(context).showSnackBar(
                                SnackBar(content: Text('Menjalankan ${app.name} di PC')),
                              );
                            }
                          } catch (_) {}
                        },
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                          decoration: BoxDecoration(
                            color: active ? accent : BentoColors.recess,
                            borderRadius: BorderRadius.circular(14),
                            border: Border.all(color: active ? accent : BentoColors.border),
                          ),
                          child: Row(
                            children: [
                              Container(
                                width: 34,
                                height: 34,
                                decoration: BoxDecoration(
                                  color: active ? const Color(0xFF27272A) : BentoColors.surface2,
                                  shape: BoxShape.circle,
                                ),
                                child: Icon(
                                  app.kind == 'steam' ? Icons.sports_esports_rounded : Icons.apps_rounded,
                                  size: 16,
                                  color: BentoColors.text,
                                ),
                              ),
                              const SizedBox(width: 11),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      app.name,
                                      style: TextStyle(
                                        fontSize: 13,
                                        fontWeight: FontWeight.w600,
                                        color: active ? ink : BentoColors.text,
                                      ),
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                    Text(
                                      app.desc.isNotEmpty ? app.desc : app.cmd,
                                      style: TextStyle(
                                        fontSize: 11,
                                        color: active ? const Color(0xFF3F3F46) : BentoColors.textMuted,
                                      ),
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                  ],
                                ),
                              ),
                              Icon(
                                Icons.north_east_rounded,
                                size: 15,
                                color: active ? ink : BentoColors.textDim,
                              ),
                            ],
                          ),
                        ),
                      ),
                    );
                  }),
              ],
            ),
          ),
          ),
        ],
      ),
    );
  }
}

class _MetricCell extends StatelessWidget {
  final String label;
  final String value;
  const _MetricCell({required this.label, required this.value});

  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 10),
        decoration: BoxDecoration(
          color: BentoColors.recess,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: BentoColors.border),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              label,
              style: const TextStyle(fontSize: 9.5, fontWeight: FontWeight.w600, color: BentoColors.textMuted, letterSpacing: 0.6),
            ),
            const SizedBox(height: 4),
            Text(
              value,
              style: const TextStyle(
                fontSize: 14,
                fontWeight: FontWeight.w700,
                color: BentoColors.text,
                fontFeatures: [FontFeature.tabularFigures()],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _DeckCircleBtn extends StatelessWidget {
  final IconData icon;
  final String tooltip;
  final VoidCallback onTap;
  const _DeckCircleBtn({required this.icon, required this.tooltip, required this.onTap});

  @override
  Widget build(BuildContext context) {
    return Tooltip(
      message: tooltip,
      child: BentoPressScale(
        onTap: onTap,
        scaleDown: 0.88,
        child: Container(
          width: 44,
          height: 44,
          decoration: BoxDecoration(
            color: BentoColors.surface2,
            shape: BoxShape.circle,
            border: Border.all(color: BentoColors.borderHi),
          ),
          child: Icon(icon, size: 17, color: BentoColors.text),
        ),
      ),
    );
  }
}
