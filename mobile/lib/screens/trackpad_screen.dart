import 'package:flutter/material.dart';
import '../services/hub_client.dart';
import '../theme/bento_theme.dart';

class TrackpadScreen extends StatefulWidget {
  final HubClient hub;
  const TrackpadScreen({super.key, required this.hub});

  @override
  State<TrackpadScreen> createState() => _TrackpadScreenState();
}

class _TrackpadScreenState extends State<TrackpadScreen> {
  final _textCtrl = TextEditingController();
  double _cursorX = 0.5;
  double _cursorY = 0.5;
  double _sensitivity = 1.4;

  @override
  void dispose() {
    _textCtrl.dispose();
    super.dispose();
  }

  void _sendMove(Offset delta, Size padSize) {
    final dx = (delta.dx / padSize.width) * _sensitivity;
    final dy = (delta.dy / padSize.height) * _sensitivity;
    _cursorX = (_cursorX + dx).clamp(0.0, 1.0);
    _cursorY = (_cursorY + dy).clamp(0.0, 1.0);
    widget.hub.sendInput({'type': 'move', 'x': _cursorX, 'y': _cursorY});
  }

  void _sendTyped() {
    final txt = _textCtrl.text;
    if (txt.isEmpty) return;
    widget.hub.sendInput({'type': 'text', 'text': txt});
    _textCtrl.clear();
  }

  @override
  Widget build(BuildContext context) {
    final hub = widget.hub;
    final accent = hub.accentColor;

    return Padding(
      padding: const EdgeInsets.fromLTRB(14, 10, 14, 106),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              const Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Touchpad & Keyboard', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w700, letterSpacing: -0.5)),
                  Text('Kontrol mouse & keyboard PC instan', style: TextStyle(fontSize: 11.5, color: BentoColors.textMuted)),
                ],
              ),
              BentoPillTag(
                text: 'SENS ${_sensitivity.toStringAsFixed(1)}x',
                dotColor: hub.connected ? BentoColors.green : BentoColors.red,
              ),
            ],
          ),
          const SizedBox(height: 10),

          // Keyboard Input Row
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _textCtrl,
                  onSubmitted: (_) => _sendTyped(),
                  decoration: const InputDecoration(hintText: 'Ketik teks ke PC...'),
                ),
              ),
              const SizedBox(width: 8),
              BentoPrimaryButton(
                label: 'Send',
                accent: accent,
                fullWidth: false,
                height: 46,
                onPressed: _sendTyped,
              ),
            ],
          ),
          const SizedBox(height: 10),

          // Shortcut Keys Strip
          SizedBox(
            height: 36,
            child: ListView(
              scrollDirection: Axis.horizontal,
              children: [
                _KeyChip('ESC', () => hub.sendInput({'type': 'key', 'key': 'esc'})),
                _KeyChip('TAB', () => hub.sendInput({'type': 'key', 'key': 'tab'})),
                _KeyChip('ENTER', () => hub.sendInput({'type': 'key', 'key': 'enter'})),
                _KeyChip('BKSP', () => hub.sendInput({'type': 'key', 'key': 'backspace'})),
                _KeyChip('SPACE', () => hub.sendInput({'type': 'key', 'key': 'space'})),
                _KeyChip('WIN+D', () => hub.sendInput({'type': 'combo', 'keys': ['win', 'd']})),
                _KeyChip('ALT+TAB', () => hub.sendInput({'type': 'combo', 'keys': ['alt', 'tab']})),
                _KeyChip('ALT+F4', () => hub.sendInput({'type': 'combo', 'keys': ['alt', 'f4']})),
              ],
            ),
          ),
          const SizedBox(height: 10),

          // Matte Tactile Trackpad Surface
          Expanded(
            child: LayoutBuilder(
              builder: (context, constraints) {
                final padSize = Size(constraints.maxWidth, constraints.maxHeight);
                return GestureDetector(
                  onTap: () => hub.sendInput({'type': 'click', 'button': 'left', 'x': _cursorX, 'y': _cursorY}),
                  onDoubleTap: () {
                    hub.sendInput({'type': 'click', 'button': 'left', 'x': _cursorX, 'y': _cursorY});
                    hub.sendInput({'type': 'click', 'button': 'left', 'x': _cursorX, 'y': _cursorY});
                  },
                  onLongPress: () => hub.sendInput({'type': 'click', 'button': 'right', 'x': _cursorX, 'y': _cursorY}),
                  onPanUpdate: (d) => _sendMove(d.delta, padSize),
                  child: Container(
                    width: double.infinity,
                    decoration: BoxDecoration(
                      color: BentoColors.recess,
                      borderRadius: BorderRadius.circular(22),
                      border: Border.all(color: BentoColors.borderHi),
                    ),
                    child: Stack(
                      children: [
                        Center(
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(Icons.touch_app_rounded, size: 34, color: BentoColors.textMuted.withValues(alpha: 0.45)),
                              const SizedBox(height: 8),
                              const Text(
                                'Geser untuk kursor · Tap klik kiri · Tahan klik kanan',
                                style: TextStyle(fontSize: 11.5, color: BentoColors.textMuted),
                              ),
                            ],
                          ),
                        ),
                        Positioned(
                          right: 12,
                          bottom: 10,
                          child: Row(
                            children: [
                              IconButton(
                                icon: const Icon(Icons.remove_circle_outline, size: 18, color: BentoColors.textMuted),
                                onPressed: () => setState(() => _sensitivity = (_sensitivity - 0.2).clamp(0.6, 3.0)),
                              ),
                              IconButton(
                                icon: const Icon(Icons.add_circle_outline, size: 18, color: BentoColors.textMuted),
                                onPressed: () => setState(() => _sensitivity = (_sensitivity + 0.2).clamp(0.6, 3.0)),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                );
              },
            ),
          ),
          const SizedBox(height: 10),

          // Tactile Left / Right Mouse Buttons
          Row(
            children: [
              Expanded(
                child: SizedBox(
                  height: 48,
                  child: ElevatedButton(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: BentoColors.surface,
                      foregroundColor: BentoColors.text,
                      elevation: 0,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(14),
                        side: const BorderSide(color: BentoColors.borderHi),
                      ),
                    ),
                    onPressed: () => hub.sendInput({'type': 'click', 'button': 'left', 'x': _cursorX, 'y': _cursorY}),
                    child: const Text('Left Click', style: TextStyle(fontWeight: FontWeight.w600)),
                  ),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: SizedBox(
                  height: 48,
                  child: ElevatedButton(
                    style: ElevatedButton.styleFrom(
                      backgroundColor: BentoColors.surface,
                      foregroundColor: BentoColors.text,
                      elevation: 0,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(14),
                        side: const BorderSide(color: BentoColors.borderHi),
                      ),
                    ),
                    onPressed: () => hub.sendInput({'type': 'click', 'button': 'right', 'x': _cursorX, 'y': _cursorY}),
                    child: const Text('Right Click', style: TextStyle(fontWeight: FontWeight.w600)),
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _KeyChip extends StatelessWidget {
  final String label;
  final VoidCallback onTap;
  const _KeyChip(this.label, this.onTap);

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(right: 6),
      child: InkWell(
        borderRadius: BorderRadius.circular(999),
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 12),
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: BentoColors.surface,
            borderRadius: BorderRadius.circular(999),
            border: Border.all(color: BentoColors.border),
          ),
          child: Text(
            label,
            style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: BentoColors.textDim),
          ),
        ),
      ),
    );
  }
}
