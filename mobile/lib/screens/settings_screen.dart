import 'package:flutter/material.dart';
import '../services/hub_client.dart';
import '../theme/bento_theme.dart';

class SettingsScreen extends StatefulWidget {
  final HubClient hub;
  const SettingsScreen({super.key, required this.hub});

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  late final TextEditingController _hostCtrl;

  @override
  void initState() {
    super.initState();
    _hostCtrl = TextEditingController(text: widget.hub.host);
  }

  @override
  void dispose() {
    _hostCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final hub = widget.hub;
    final accent = hub.accentColor;

    return ListView(
      padding: const EdgeInsets.fromLTRB(14, 10, 14, 110),
      children: [
        const Text(
          'Host & Settings',
          style: TextStyle(fontSize: 22, fontWeight: FontWeight.w700, letterSpacing: -0.6),
        ),
        const SizedBox(height: 4),
        const Text(
          'Hubungkan ScrcpyHub Mobile ke PC Windows (LAN Wi-Fi atau ADB Reverse)',
          style: TextStyle(fontSize: 12.5, color: BentoColors.textMuted),
        ),
        const SizedBox(height: 14),

        // Host Connection Bento Tile
        BentoTile(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Text('Alamat Server PC', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
                  BentoPillTag(
                    text: hub.connected ? 'CONNECTED' : 'DISCONNECTED',
                    dotColor: hub.connected ? BentoColors.green : BentoColors.red,
                  ),
                ],
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _hostCtrl,
                keyboardType: TextInputType.url,
                decoration: const InputDecoration(
                  hintText: '192.168.1.5:3007',
                  prefixIcon: Icon(Icons.dns_rounded, size: 18, color: BentoColors.textMuted),
                ),
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  Expanded(
                    child: BentoPrimaryButton(
                      label: hub.loading ? 'Menghubungkan...' : 'Connect PC',
                      icon: Icons.link_rounded,
                      accent: accent,
                      onPressed: hub.loading
                          ? null
                          : () async {
                              final ok = await hub.setHost(_hostCtrl.text);
                              if (context.mounted) {
                                ScaffoldMessenger.of(context).showSnackBar(
                                  SnackBar(content: Text(ok ? 'Terhubung ke ${hub.activeBaseUrl}!' : 'PC tidak merespons di ${_hostCtrl.text}')),
                                );
                              }
                            },
                    ),
                  ),
                  const SizedBox(width: 8),
                  BentoSecondaryButton(
                    label: hub.scanningLan ? 'Scanning...' : 'Scan LAN',
                    icon: Icons.radar_rounded,
                    height: 46,
                    onPressed: hub.scanningLan
                        ? null
                        : () async {
                            final found = await hub.scanLanForPc();
                            if (found != null) _hostCtrl.text = found;
                            if (context.mounted) {
                              ScaffoldMessenger.of(context).showSnackBar(
                                SnackBar(content: Text(found != null ? 'PC ditemukan di $found!' : 'Tidak ditemukan server :3007 di jaringan ini.')),
                              );
                            }
                          },
                  ),
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),

        // Monochrome Accent Selector Tile
        BentoTile(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('Tactile Surface Accent', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
              const SizedBox(height: 4),
              const Text('Pilih aksen kontras tinggi (Monochrome / Industrial)', style: TextStyle(fontSize: 11.5, color: BentoColors.textMuted)),
              const SizedBox(height: 12),
              Wrap(
                spacing: 10,
                runSpacing: 10,
                children: BentoColors.accentPresets.entries.map((e) {
                  final sel = hub.accentColor.toARGB32() == e.value.toARGB32();
                  return GestureDetector(
                    onTap: () => hub.setAccent(e.value),
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                      decoration: BoxDecoration(
                        color: sel ? e.value : BentoColors.recess,
                        borderRadius: BorderRadius.circular(999),
                        border: Border.all(color: sel ? e.value : BentoColors.borderHi),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Container(
                            width: 10,
                            height: 10,
                            decoration: BoxDecoration(
                              color: e.value,
                              shape: BoxShape.circle,
                              border: Border.all(color: Colors.black26),
                            ),
                          ),
                          const SizedBox(width: 7),
                          Text(
                            e.key,
                            style: TextStyle(
                              fontSize: 11.5,
                              fontWeight: FontWeight.w600,
                              color: sel ? BentoColors.inkFor(e.value) : BentoColors.textDim,
                            ),
                          ),
                        ],
                      ),
                    ),
                  );
                }).toList(),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),

        // PC & ADB Diagnostics Tile
        BentoTile(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('Diagnostics', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
              const SizedBox(height: 10),
              _DiagRow('Active Base URL', hub.activeBaseUrl),
              _DiagRow('Connection Mode', hub.usingAdbReverse ? 'ADB Reverse (WebCodecs Ready)' : 'Wi-Fi LAN (MSE H.264)'),
              _DiagRow('Host GPU', hub.gpuName),
              _DiagRow('Hardware Encoder', hub.bestEncoder),
              _DiagRow('ADB Devices on PC', '${hub.adbDevices.length} connected'),
            ],
          ),
        ),
      ],
    );
  }
}

class _DiagRow extends StatelessWidget {
  final String k;
  final String v;
  const _DiagRow(this.k, this.v);

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 5),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(k, style: const TextStyle(fontSize: 12, color: BentoColors.textMuted)),
          const SizedBox(width: 12),
          Flexible(
            child: Text(
              v,
              style: const TextStyle(fontSize: 12, color: BentoColors.text, fontWeight: FontWeight.w600),
              textAlign: TextAlign.right,
              overflow: TextOverflow.ellipsis,
            ),
          ),
        ],
      ),
    );
  }
}
