import 'dart:async';
import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import 'package:web_socket_channel/web_socket_channel.dart';

class PcAppItem {
  final String id;
  final String name;
  final String cmd;
  final String kind;
  final String desc;

  const PcAppItem({
    required this.id,
    required this.name,
    required this.cmd,
    required this.kind,
    required this.desc,
  });

  factory PcAppItem.fromJson(Map<String, dynamic> j) => PcAppItem(
        id: (j['id'] ?? '').toString(),
        name: (j['name'] ?? 'App').toString(),
        cmd: (j['cmd'] ?? '').toString(),
        kind: (j['kind'] ?? 'app').toString(),
        desc: (j['desc'] ?? '').toString(),
      );
}

class HubClient extends ChangeNotifier {
  static const _prefHostKey = 'scrcpyhub_host';
  static const _prefAccentKey = 'scrcpyhub_accent';

  String host = '192.168.1.5:3000';
  String activeBaseUrl = 'http://192.168.1.5:3000';
  Color accentColor = const Color(0xFFF4F4F5);

  bool connected = false;
  bool loading = false;
  bool scanningLan = false;
  bool streamRunning = false;
  bool usingAdbReverse = false;
  String statusMessage = 'Belum terhubung';

  String gpuName = 'Mendeteksi GPU...';
  String bestEncoder = 'H.264';
  String bestCapture = 'ddagrab';
  int liveFps = 0;
  double liveBitrateMbps = 0;

  // Stream settings
  String resolution = '1280x720';
  int targetFps = 60;
  int bitrateMbps = 12;

  List<PcAppItem> apps = [];
  List<Map<String, dynamic>> adbDevices = [];
  String selectedAppId = 'desktop';

  WebSocketChannel? _ws;
  Timer? _pollTimer;

  String get clientStreamUrl => '$activeBaseUrl/client.html';

  Future<void> init() async {
    final prefs = await SharedPreferences.getInstance();
    host = prefs.getString(_prefHostKey) ?? '192.168.1.5:3000';
    final savedColor = prefs.getInt(_prefAccentKey);
    if (savedColor != null) accentColor = Color(savedColor);
    notifyListeners();

    await autoConnect();
    _pollTimer?.cancel();
    _pollTimer = Timer.periodic(const Duration(seconds: 6), (_) {
      if (connected) refreshStatus(silent: true);
    });
  }

  @override
  void dispose() {
    _pollTimer?.cancel();
    _closeWs();
    super.dispose();
  }

  Future<void> setAccent(Color color) async {
    accentColor = color;
    notifyListeners();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setInt(_prefAccentKey, color.toARGB32());
  }

  Future<bool> setHost(String newHost) async {
    var clean = newHost.trim().replaceAll(RegExp(r'^https?://'), '').replaceAll(RegExp(r'/+$'), '');
    if (!clean.contains(':')) clean = '$clean:3000';
    host = clean;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_prefHostKey, host);
    notifyListeners();
    return autoConnect(preferDirectHost: true);
  }

  /// Tries localhost:3000 (ADB reverse = lowest latency WebCodecs!) then saved LAN IP
  Future<bool> autoConnect({bool preferDirectHost = false}) async {
    loading = true;
    statusMessage = 'Menghubungkan ke PC...';
    notifyListeners();

    final candidates = preferDirectHost
        ? ['http://$host', 'http://127.0.0.1:3000']
        : ['http://127.0.0.1:3000', 'http://$host'];

    for (final base in candidates) {
      final ok = await _probeHost(base);
      if (ok) {
        activeBaseUrl = base;
        usingAdbReverse = base.contains('127.0.0.1');
        connected = true;
        loading = false;
        statusMessage = usingAdbReverse ? 'ADB Reverse · Low Latency' : 'LAN Wi-Fi · $host';
        _connectWs();
        await Future.wait([refreshStatus(silent: true), loadApps(), loadAdbDevices()]);
        notifyListeners();
        return true;
      }
    }

    connected = false;
    loading = false;
    statusMessage = 'PC tidak ditemukan ($host)';
    notifyListeners();
    return false;
  }

  Future<bool> _probeHost(String baseUrl) async {
    try {
      final r = await http
          .get(Uri.parse('$baseUrl/api/pcstream/info'))
          .timeout(const Duration(milliseconds: 1600));
      if (r.statusCode == 200) {
        _applyInfoJson(jsonDecode(r.body) as Map<String, dynamic>);
        return true;
      }
    } catch (_) {}
    return false;
  }

  void _applyInfoJson(Map<String, dynamic> data) {
    streamRunning = data['running'] == true;
    final caps = data['capabilities'] as Map<String, dynamic>?;
    if (caps != null) {
      gpuName = (caps['gpuName'] ?? gpuName).toString();
      bestEncoder = (caps['bestEncoder'] ?? bestEncoder).toString().toUpperCase();
      bestCapture = (caps['bestCapture'] ?? bestCapture).toString();
    }
    final stats = data['stats'] as Map<String, dynamic>?;
    if (stats != null) {
      liveFps = (stats['fps'] as num?)?.toInt() ?? liveFps;
      liveBitrateMbps = (stats['bitrateMbps'] as num?)?.toDouble() ?? liveBitrateMbps;
    }
  }

  Future<void> refreshStatus({bool silent = false}) async {
    if (!silent) {
      loading = true;
      notifyListeners();
    }
    try {
      final r = await http
          .get(Uri.parse('$activeBaseUrl/api/pcstream/info'))
          .timeout(const Duration(seconds: 3));
      if (r.statusCode == 200) {
        _applyInfoJson(jsonDecode(r.body) as Map<String, dynamic>);
        connected = true;
      } else {
        connected = false;
      }
    } catch (_) {
      connected = false;
    } finally {
      loading = false;
      notifyListeners();
    }
  }

  /// Fast parallel LAN subnet scanner for ScrcpyHub :3000
  Future<String?> scanLanForPc() async {
    if (scanningLan) return null;
    scanningLan = true;
    statusMessage = 'Memindai jaringan LAN...';
    notifyListeners();

    try {
      // Determine subnet prefix from current host (e.g. 192.168.1)
      final parts = host.split(':').first.split('.');
      final prefix = (parts.length == 4) ? '${parts[0]}.${parts[1]}.${parts[2]}' : '192.168.1';
      String? foundIp;

      for (int batchStart = 1; batchStart <= 254 && foundIp == null; batchStart += 32) {
        final futures = <Future<void>>[];
        for (int i = batchStart; i < batchStart + 32 && i <= 254; i++) {
          final ip = '$prefix.$i:3000';
          futures.add(() async {
            if (foundIp != null) return;
            final ok = await _probeHost('http://$ip');
            if (ok && foundIp == null) foundIp = ip;
          }());
        }
        await Future.wait(futures);
      }

      if (foundIp != null) {
        await setHost(foundIp!);
        return foundIp;
      }
      statusMessage = 'Tidak ada server ScrcpyHub di $prefix.x:3000';
      return null;
    } finally {
      scanningLan = false;
      notifyListeners();
    }
  }

  Future<void> loadApps() async {
    try {
      final r = await http
          .get(Uri.parse('$activeBaseUrl/api/pcstream/apps'))
          .timeout(const Duration(seconds: 4));
      if (r.statusCode == 200) {
        final map = jsonDecode(r.body) as Map<String, dynamic>;
        final list = (map['apps'] as List?) ?? [];
        apps = list.map((e) => PcAppItem.fromJson(e as Map<String, dynamic>)).toList();
        notifyListeners();
      }
    } catch (_) {}
  }

  Future<void> loadAdbDevices() async {
    try {
      final r = await http
          .get(Uri.parse('$activeBaseUrl/api/devices'))
          .timeout(const Duration(seconds: 4));
      if (r.statusCode == 200) {
        final map = jsonDecode(r.body) as Map<String, dynamic>;
        final list = (map['devices'] as List?) ?? [];
        adbDevices = list.cast<Map<String, dynamic>>();
        notifyListeners();
      }
    } catch (_) {}
  }

  Future<String> startPcStream() async {
    final r = await http
        .post(
          Uri.parse('$activeBaseUrl/api/pcstream/start'),
          headers: {'Content-Type': 'application/json'},
          body: jsonEncode({
            'resolution': resolution,
            'fps': targetFps,
            'bitrateMbps': bitrateMbps,
            'encoder': 'auto',
            'capture': bestCapture,
          }),
        )
        .timeout(const Duration(seconds: 8));
    final map = jsonDecode(r.body) as Map<String, dynamic>;
    if (r.statusCode == 200 && map['success'] != false) {
      streamRunning = true;
      notifyListeners();
      return 'GPU $bestEncoder $targetFps FPS aktif!';
    }
    throw Exception(map['error'] ?? 'Gagal start stream');
  }

  Future<void> stopPcStream() async {
    await http
        .post(Uri.parse('$activeBaseUrl/api/pcstream/stop'))
        .timeout(const Duration(seconds: 4));
    streamRunning = false;
    liveFps = 0;
    liveBitrateMbps = 0;
    notifyListeners();
  }

  Future<void> launchApp(String appId) async {
    selectedAppId = appId;
    notifyListeners();
    await http.post(
      Uri.parse('$activeBaseUrl/api/pcstream/launch-app'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({'appId': appId}),
    );
  }

  Future<int> scanSteamGames() async {
    final r = await http
        .post(Uri.parse('$activeBaseUrl/api/pcstream/apps/scan-steam'))
        .timeout(const Duration(seconds: 6));
    final map = jsonDecode(r.body) as Map<String, dynamic>;
    await loadApps();
    return (map['found'] as num?)?.toInt() ?? 0;
  }

  Future<void> triggerPhoneAction(String action) async {
    await http.post(
      Uri.parse('$activeBaseUrl/api/action/$action'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({}),
    );
  }

  // ── Persistent Low-Latency WebSocket for Native Trackpad & Keyboard ─────────
  void _connectWs() {
    _closeWs();
    try {
      final wsUrl = activeBaseUrl.replaceFirst('http', 'ws');
      _ws = WebSocketChannel.connect(Uri.parse(wsUrl));
      _ws!.stream.listen(
        (msg) {
          if (msg is String) {
            try {
              final data = jsonDecode(msg) as Map<String, dynamic>;
              if (data['type'] == 'pcstream:stats') {
                liveFps = (data['fps'] as num?)?.toInt() ?? liveFps;
                liveBitrateMbps = (data['bitrateMbps'] as num?)?.toDouble() ?? liveBitrateMbps;
                notifyListeners();
              }
            } catch (_) {}
          }
        },
        onError: (_) {},
        onDone: () {},
      );
    } catch (_) {}
  }

  void _closeWs() {
    try {
      _ws?.sink.close();
    } catch (_) {}
    _ws = null;
  }

  void sendInput(Map<String, dynamic> payload) {
    if (_ws == null && connected) _connectWs();
    try {
      _ws?.sink.add(jsonEncode({'type': 'pcstream:input', 'payload': payload}));
    } catch (_) {}
  }
}
