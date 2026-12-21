import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'package:webview_flutter_android/webview_flutter_android.dart';
import '../services/hub_client.dart';
import '../theme/bento_theme.dart';

class StreamScreen extends StatefulWidget {
  final HubClient hub;
  const StreamScreen({super.key, required this.hub});

  @override
  State<StreamScreen> createState() => _StreamScreenState();
}

class _StreamScreenState extends State<StreamScreen> {
  bool _starting = false;

  Future<void> _launchFullscreenStream() async {
    final hub = widget.hub;
    setState(() => _starting = true);
    try {
      if (!hub.streamRunning) {
        await hub.startPcStream();
      }
      if (!mounted) return;
      await Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => FullscreenStreamPage(
            streamUrl: hub.clientStreamUrl,
            accent: hub.accentColor,
          ),
        ),
      );
      hub.refreshStatus(silent: true);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Gagal memulai stream: $e')),
        );
      }
    } finally {
      if (mounted) setState(() => _starting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final hub = widget.hub;
    final accent = hub.accentColor;

    return ListView(
      padding: const EdgeInsets.fromLTRB(14, 10, 14, 110),
      children: [
        const Text(
          'PC → HP GPU Stream',
          style: TextStyle(fontSize: 22, fontWeight: FontWeight.w700, letterSpacing: -0.6),
        ),
        const SizedBox(height: 4),
        Text(
          'Hardware ${hub.bestEncoder} · ${hub.usingAdbReverse ? "WebCodecs (<25ms)" : "MSE Hardware H.264"}',
          style: const TextStyle(fontSize: 12.5, color: BentoColors.textMuted),
        ),
        const SizedBox(height: 14),

        BentoTile(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Text('Stream Profile', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
                  BentoPillTag(
                    text: hub.streamRunning ? 'LIVE ${hub.liveFps} FPS' : 'STANDBY',
                    dotColor: hub.streamRunning ? BentoColors.green : BentoColors.textMuted,
                  ),
                ],
              ),
              const SizedBox(height: 16),

              const Text('Resolusi Output', style: TextStyle(fontSize: 11.5, color: BentoColors.textDim)),
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: ['1280x720', '1600x900', '1920x1080', 'native'].map((res) {
                  final sel = hub.resolution == res;
                  return ChoiceChip(
                    label: Text(res == 'native' ? 'Native PC' : res),
                    selected: sel,
                    showCheckmark: false,
                    backgroundColor: BentoColors.recess,
                    selectedColor: accent,
                    labelStyle: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                      color: sel ? BentoColors.inkFor(accent) : BentoColors.textDim,
                    ),
                    side: BorderSide(color: sel ? accent : BentoColors.border),
                    shape: const StadiumBorder(),
                    onSelected: (_) {
                      hub.resolution = res;
                      setState(() {});
                    },
                  );
                }).toList(),
              ),
              const SizedBox(height: 16),

              const Text('Target Frame Rate', style: TextStyle(fontSize: 11.5, color: BentoColors.textDim)),
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                children: [30, 60, 90].map((fps) {
                  final sel = hub.targetFps == fps;
                  return ChoiceChip(
                    label: Text('$fps FPS'),
                    selected: sel,
                    showCheckmark: false,
                    backgroundColor: BentoColors.recess,
                    selectedColor: accent,
                    labelStyle: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                      color: sel ? BentoColors.inkFor(accent) : BentoColors.textDim,
                    ),
                    side: BorderSide(color: sel ? accent : BentoColors.border),
                    shape: const StadiumBorder(),
                    onSelected: (_) {
                      hub.targetFps = fps;
                      setState(() {});
                    },
                  );
                }).toList(),
              ),
              const SizedBox(height: 16),

              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Text('Bitrate Video GPU', style: TextStyle(fontSize: 11.5, color: BentoColors.textDim)),
                  Text(
                    '${hub.bitrateMbps} Mbps',
                    style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, fontFeatures: [FontFeature.tabularFigures()]),
                  ),
                ],
              ),
              SliderTheme(
                data: SliderTheme.of(context).copyWith(
                  activeTrackColor: accent,
                  inactiveTrackColor: BentoColors.surface3,
                  thumbColor: accent,
                  overlayColor: accent.withValues(alpha: 0.16),
                  trackHeight: 4,
                ),
                child: Slider(
                  value: hub.bitrateMbps.toDouble(),
                  min: 4,
                  max: 35,
                  divisions: 31,
                  onChanged: (v) {
                    hub.bitrateMbps = v.round();
                    setState(() {});
                  },
                ),
              ),
              const SizedBox(height: 8),

              BentoPrimaryButton(
                label: _starting
                    ? 'Menghubungkan GPU...'
                    : (hub.streamRunning ? 'Masuk Layar Stream Fullscreen' : 'Start GPU Stream & Buka'),
                icon: Icons.fullscreen_rounded,
                accent: accent,
                onPressed: (!hub.connected || _starting) ? null : _launchFullscreenStream,
              ),
              if (hub.streamRunning) ...[
                const SizedBox(height: 10),
                SizedBox(
                  width: double.infinity,
                  child: BentoSecondaryButton(
                    label: 'Stop Host GPU Stream',
                    icon: Icons.stop_rounded,
                    danger: true,
                    onPressed: () => hub.stopPcStream(),
                  ),
                ),
              ],
            ],
          ),
        ),
        const SizedBox(height: 12),

        BentoTile(
          color: BentoColors.recess,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('Endpoint Stream Aktif', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
              const SizedBox(height: 6),
              Text(
                hub.clientStreamUrl,
                style: const TextStyle(fontSize: 12, color: BentoColors.textDim, fontFamily: 'monospace'),
              ),
              const SizedBox(height: 8),
              const Text(
                'Saat masuk mode Fullscreen, layar otomatis berputar ke Landscape dengan kontrol Direct Touch, Trackpad, Keyboard PC, dan WASD Gamepad.',
                style: TextStyle(fontSize: 11.5, color: BentoColors.textMuted),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class FullscreenStreamPage extends StatefulWidget {
  final String streamUrl;
  final Color accent;

  const FullscreenStreamPage({
    super.key,
    required this.streamUrl,
    required this.accent,
  });

  @override
  State<FullscreenStreamPage> createState() => _FullscreenStreamPageState();
}

class _FullscreenStreamPageState extends State<FullscreenStreamPage> {
  late final WebViewController _controller;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    SystemChrome.setEnabledSystemUIMode(SystemUiMode.immersiveSticky);
    SystemChrome.setPreferredOrientations([
      DeviceOrientation.landscapeLeft,
      DeviceOrientation.landscapeRight,
    ]);

    _controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(Colors.black)
      ..setNavigationDelegate(
        NavigationDelegate(
          onPageFinished: (_) {
            if (mounted) setState(() => _loading = false);
          },
        ),
      )
      ..loadRequest(Uri.parse(widget.streamUrl));

    if (_controller.platform is AndroidWebViewController) {
      final androidCtrl = _controller.platform as AndroidWebViewController;
      androidCtrl.setMediaPlaybackRequiresUserGesture(false);
    }
  }

  @override
  void dispose() {
    SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
    SystemChrome.setPreferredOrientations([
      DeviceOrientation.portraitUp,
      DeviceOrientation.portraitDown,
      DeviceOrientation.landscapeLeft,
      DeviceOrientation.landscapeRight,
    ]);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.black,
      body: Stack(
        children: [
          Positioned.fill(child: WebViewWidget(controller: _controller)),
          if (_loading)
            Center(
              child: CircularProgressIndicator(color: widget.accent, strokeWidth: 2.5),
            ),
          Positioned(
            top: 10,
            left: 10,
            child: SafeArea(
              child: InkWell(
                borderRadius: BorderRadius.circular(999),
                onTap: () => Navigator.of(context).pop(),
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                  decoration: BoxDecoration(
                    color: const Color(0xCC141416),
                    borderRadius: BorderRadius.circular(999),
                    border: Border.all(color: BentoColors.borderHi),
                  ),
                  child: const Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(Icons.arrow_back_rounded, size: 14, color: BentoColors.text),
                      SizedBox(width: 4),
                      Text('Back', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600)),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
