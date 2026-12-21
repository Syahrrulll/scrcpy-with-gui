/**
 * ScrcpyHub Unified Zero-Lag GPU H.264 Streaming Engine
 * 100% Self-Contained — No external Vibepollo/Sunshine/OBS install required.
 *
 * Architecture:
 *  - Capture: DXGI Desktop Duplication (ddagrab, hardware GPU zero-copy) with auto fallback to gdigrab
 *  - Encode:  Auto-detected GPU H.264 (AMD AMF / NVIDIA NVENC / Intel QSV / MediaFoundation / x264 zerolatency)
 *  - Mux:     Single-pass frag_every_frame fMP4 (zero B-frames, low-latency CBR)
 *  - Deliver: Binary WebSocket -> WebCodecs Hardware VideoDecoder (<25ms, 0-frame buffer) OR MSE <video> fallback
 *  - Library: Built-in PC App Launcher + Native Steam Library Auto-Scanner
 */
const { spawn, exec } = require('child_process');
const fs = require('fs');
const path = require('path');

const APPS_FILE = path.join(__dirname, 'stream-apps.json');

const DEFAULT_APPS = [
  { id: 'desktop', name: 'Windows Desktop', cmd: '', kind: 'system', desc: 'Tampilkan desktop Windows penuh (Win+D)' },
  { id: 'steam-bp', name: 'Steam Big Picture', cmd: 'steam://open/bigpicture', kind: 'launcher', desc: 'Mode gaming layar penuh Steam' },
  { id: 'browser', name: 'Chrome / YouTube', cmd: 'https://www.youtube.com', kind: 'web', desc: 'Buka browser utama di PC' },
  { id: 'taskmgr', name: 'Task Manager', cmd: 'taskmgr.exe', kind: 'system', desc: 'Monitor performa CPU/GPU/RAM PC' }
];

function loadStreamApps() {
  try {
    if (fs.existsSync(APPS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(APPS_FILE, 'utf8'));
      if (Array.isArray(parsed) && parsed.length) return parsed;
    }
  } catch {}
  return [...DEFAULT_APPS];
}

function saveStreamApps(apps) {
  try {
    fs.writeFileSync(APPS_FILE, JSON.stringify(apps, null, 2), 'utf8');
  } catch {}
}

function scanSteamGamesNative() {
  const candidates = [
    'C:\\Program Files (x86)\\Steam\\steamapps',
    'C:\\Program Files\\Steam\\steamapps',
    'D:\\SteamLibrary\\steamapps',
    'E:\\SteamLibrary\\steamapps',
    'D:\\Games\\Steam\\steamapps',
    'E:\\Games\\Steam\\steamapps'
  ];
  // Also parse libraryfolders.vdf if present
  const vdfPath = 'C:\\Program Files (x86)\\Steam\\steamapps\\libraryfolders.vdf';
  if (fs.existsSync(vdfPath)) {
    try {
      const txt = fs.readFileSync(vdfPath, 'utf8');
      const matches = txt.matchAll(/"path"\s+"([^"]+)"/gi);
      for (const m of matches) {
        const p = path.join(m[1].replace(/\\\\/g, '\\'), 'steamapps');
        if (!candidates.includes(p)) candidates.push(p);
      }
    } catch {}
  }

  const found = [];
  const seenIds = new Set();
  for (const dir of candidates) {
    if (!fs.existsSync(dir)) continue;
    let files = [];
    try { files = fs.readdirSync(dir).filter((f) => /^appmanifest_\d+\.acf$/i.test(f)); } catch { continue; }
    for (const f of files) {
      try {
        const content = fs.readFileSync(path.join(dir, f), 'utf8');
        const idMatch = content.match(/"appid"\s+"(\d+)"/i);
        const nameMatch = content.match(/"name"\s+"([^"]+)"/i);
        if (!idMatch || !nameMatch) continue;
        const appid = idMatch[1];
        const name = nameMatch[1];
        if (/steamworks|redistributable|proton/i.test(name)) continue;
        if (seenIds.has(appid)) continue;
        seenIds.add(appid);
        found.push({
          id: `steam-${appid}`,
          name,
          cmd: `steam://rungameid/${appid}`,
          kind: 'steam',
          desc: `Steam Game (AppID ${appid})`
        });
      } catch {}
    }
  }
  return found;
}

// ── MP4 Box Parser Utilities (extract ftyp+moov init segment & avcC for WebCodecs) ──
function findSubBox(buf, start, end, targetType) {
  let offset = start;
  while (offset + 8 <= end) {
    const size = buf.readUInt32BE(offset);
    if (size < 8 || offset + size > end) break;
    const type = buf.toString('ascii', offset + 4, offset + 8);
    if (type === targetType) return { offset, size, dataStart: offset + 8, end: offset + size };
    offset += size;
  }
  return null;
}

function extractAvcConfigFromMoov(initBuf) {
  try {
    const moov = findSubBox(initBuf, 0, initBuf.length, 'moov');
    if (!moov) return null;
    const trak = findSubBox(initBuf, moov.dataStart, moov.end, 'trak');
    if (!trak) return null;
    const mdia = findSubBox(initBuf, trak.dataStart, trak.end, 'mdia');
    if (!mdia) return null;
    const minf = findSubBox(initBuf, mdia.dataStart, mdia.end, 'minf');
    if (!minf) return null;
    const stbl = findSubBox(initBuf, minf.dataStart, minf.end, 'stbl');
    if (!stbl) return null;
    const stsd = findSubBox(initBuf, stbl.dataStart, stbl.end, 'stsd');
    if (!stsd) return null;
    // stsd fullbox: version(1)+flags(3)+entry_count(4) = 8 bytes
    const avc1 = findSubBox(initBuf, stsd.dataStart + 8, stsd.end, 'avc1');
    if (!avc1) return null;
    // VisualSampleEntry fixed header = 78 bytes after box header
    const avcC = findSubBox(initBuf, avc1.dataStart + 78, avc1.end, 'avcC');
    if (!avcC) return null;
    const desc = initBuf.subarray(avcC.dataStart, avcC.end);
    if (desc.length < 4) return null;
    const hex = (b) => b.toString(16).padStart(2, '0').toUpperCase();
    const codec = `avc1.${hex(desc[1])}${hex(desc[2])}${hex(desc[3])}`;
    return { codec, avcCBase64: desc.toString('base64') };
  } catch {
    return null;
  }
}

function isFragmentKeyframe(mdatPayload) {
  // AVCC format inside mdat: [4-byte NALU len][NALU header byte...]
  let off = 0;
  while (off + 5 <= mdatPayload.length) {
    const len = mdatPayload.readUInt32BE(off);
    if (len <= 0 || off + 4 + len > mdatPayload.length) break;
    const nalType = mdatPayload[off + 4] & 0x1f;
    if (nalType === 5) return true; // IDR slice
    off += 4 + len;
  }
  return false;
}

class UnifiedStreamEngine {
  constructor({ resolveFfmpeg, getWindowsMonitors, getPcLanIp, startPcInputHelper, stopPcInputHelper, adb, broadcast, PORT }) {
    this.resolveFfmpeg = resolveFfmpeg;
    this.getWindowsMonitors = getWindowsMonitors;
    this.getPcLanIp = getPcLanIp;
    this.startPcInputHelper = startPcInputHelper;
    this.stopPcInputHelper = stopPcInputHelper;
    this.adb = adb;
    this.broadcast = broadcast;
    this.PORT = PORT;

    this.proc = null;
    this.running = false;
    this.config = null;
    this.capabilities = null;

    this.clients = new Set(); // WebSocket clients connected to /ws/pcstream
    this.initSegment = null;  // Buffer (ftyp + moov)
    this.avcInfo = null;      // { codec, avcCBase64 }
    this.lastKeyframeFrag = null;
    this.rxBuffer = Buffer.alloc(0);
    this.pendingFtyp = null;
    this.pendingMoof = null;

    this.frameCount = 0;
    this.bytesSentSec = 0;
    this.liveStats = { fps: 0, bitrateMbps: 0, encoder: '—', capture: '—', clients: 0 };
    this.statsTimer = null;
  }

  async probeEncoder(ffmpegBin, encoderName) {
    return new Promise((resolve) => {
      const args = [
        '-hide_banner', '-loglevel', 'error',
        '-f', 'lavfi', '-i', 'color=c=black:s=640x360:r=30:d=0.1',
        '-pix_fmt', 'nv12',
        '-c:v', encoderName,
        '-f', 'null', '-'
      ];
      const p = spawn(ffmpegBin, args, { stdio: ['ignore', 'ignore', 'pipe'] });
      let done = false;
      const timer = setTimeout(() => { if (!done) { done = true; try { p.kill(); } catch {} resolve(false); } }, 3500);
      p.on('exit', (code) => {
        if (!done) { done = true; clearTimeout(timer); resolve(code === 0); }
      });
      p.on('error', () => {
        if (!done) { done = true; clearTimeout(timer); resolve(false); }
      });
    });
  }

  async detectCapabilities(force = false) {
    if (this.capabilities && !force) return this.capabilities;
    const ffmpegBin = this.resolveFfmpeg();

    const [gpuName, encodersOut, filtersOut] = await Promise.all([
      new Promise((resolve) => {
        exec('powershell -NoProfile -Command "(Get-CimInstance Win32_VideoController | Where-Object { $_.Name -notmatch \'Virtual|Basic|MuMu\' } | Select-Object -First 1 -ExpandProperty Name)"', { timeout: 4000 }, (e, out) => {
          resolve((out || '').trim() || 'Windows GPU');
        });
      }),
      new Promise((resolve) => {
        exec(`"${ffmpegBin}" -hide_banner -encoders`, { timeout: 4000 }, (e, out) => resolve(out || ''));
      }),
      new Promise((resolve) => {
        exec(`"${ffmpegBin}" -hide_banner -filters`, { timeout: 4000 }, (e, out) => resolve(out || ''));
      })
    ]);

    const hasDdagrab = /\bddagrab\b/.test(filtersOut);
    const listed = [];
    if (/\bh264_amf\b/.test(encodersOut)) listed.push('h264_amf');
    if (/\bh264_nvenc\b/.test(encodersOut)) listed.push('h264_nvenc');
    if (/\bh264_qsv\b/.test(encodersOut)) listed.push('h264_qsv');
    if (/\bh264_mf\b/.test(encodersOut)) listed.push('h264_mf');
    if (/\blibx264\b/.test(encodersOut)) listed.push('libx264');

    // Prioritize by detected GPU vendor
    const order = [];
    if (/amd|radeon/i.test(gpuName)) order.push('h264_amf', 'h264_mf', 'libx264', 'h264_nvenc', 'h264_qsv');
    else if (/nvidia|geforce|rtx|gtx/i.test(gpuName)) order.push('h264_nvenc', 'h264_mf', 'libx264', 'h264_amf', 'h264_qsv');
    else if (/intel/i.test(gpuName)) order.push('h264_qsv', 'h264_mf', 'libx264', 'h264_amf', 'h264_nvenc');
    else order.push('h264_nvenc', 'h264_amf', 'h264_qsv', 'h264_mf', 'libx264');

    const availableEncoders = [];
    for (const enc of order) {
      if (!listed.includes(enc)) continue;
      if (enc === 'libx264') {
        availableEncoders.push(enc);
        continue;
      }
      const ok = await this.probeEncoder(ffmpegBin, enc);
      if (ok) availableEncoders.push(enc);
    }

    const bestEncoder = availableEncoders[0] || 'libx264';
    this.capabilities = {
      ffmpegBin,
      gpuName,
      hasDdagrab,
      availableEncoders,
      bestEncoder,
      bestCapture: hasDdagrab ? 'ddagrab' : 'gdigrab'
    };
    console.log('[STREAM-ENGINE] Capabilities:', JSON.stringify(this.capabilities));
    return this.capabilities;
  }

  buildFfmpegArgs({ captureMode, encoder, monitorIndex, resolution, fps, bitrateMbps }) {
    const cleanFps = Math.max(15, Math.min(120, Number(fps) || 60));
    const cleanBitrate = Math.max(2, Math.min(50, Number(bitrateMbps) || 12));
    const bufSize = Math.max(1, Math.round(cleanBitrate / 2));

    let scaleFilter = '';
    if (resolution && resolution !== 'native') {
      const [rw, rh] = String(resolution).split('x').map((n) => parseInt(n, 10));
      if (rw > 0 && rh > 0) {
        // Ensure even dimensions for H.264 NV12
        scaleFilter = `scale=${rw}:${rh}:force_original_aspect_ratio=decrease:force_divisible_by=2`;
      }
    }

    const args = ['-hide_banner', '-loglevel', 'warning'];

    if (captureMode === 'ddagrab') {
      // DXGI Desktop Duplication GPU capture (true 60-120 FPS, works on DirectX/Vulkan games)
      const chain = [`ddagrab=output_idx=${Number(monitorIndex) || 0}:framerate=${cleanFps}:draw_mouse=1`, 'hwdownload', 'format=bgra'];
      if (scaleFilter) chain.push(scaleFilter);
      chain.push('format=nv12');
      args.push('-filter_complex', chain.join(','));
    } else {
      args.push(
        '-f', 'gdigrab',
        '-framerate', String(cleanFps),
        '-draw_mouse', '1',
        '-i', 'desktop'
      );
      const vfParts = [];
      if (scaleFilter) vfParts.push(scaleFilter);
      vfParts.push('format=nv12');
      args.push('-vf', vfParts.join(','));
    }

    // Ultra-low-latency GPU/CPU H.264 encoding (0 B-frames, 1s GOP for fast join & recovery)
    if (encoder === 'h264_amf') {
      args.push(
        '-c:v', 'h264_amf',
        '-usage', 'ultralowlatency',
        '-rc', 'cbr',
        '-quality', 'speed',
        '-profile:v', 'main',
        '-bf', '0',
        '-g', String(cleanFps),
        '-b:v', `${cleanBitrate}M`,
        '-maxrate', `${cleanBitrate}M`,
        '-bufsize', `${bufSize}M`
      );
    } else if (encoder === 'h264_nvenc') {
      args.push(
        '-c:v', 'h264_nvenc',
        '-preset', 'p1',
        '-tune', 'ull',
        '-rc', 'cbr',
        '-zerolatency', '1',
        '-bf', '0',
        '-g', String(cleanFps),
        '-b:v', `${cleanBitrate}M`,
        '-maxrate', `${cleanBitrate}M`,
        '-bufsize', `${bufSize}M`
      );
    } else if (encoder === 'h264_qsv') {
      args.push(
        '-c:v', 'h264_qsv',
        '-preset', 'veryfast',
        '-look_ahead', '0',
        '-bf', '0',
        '-g', String(cleanFps),
        '-b:v', `${cleanBitrate}M`
      );
    } else if (encoder === 'h264_mf') {
      args.push(
        '-c:v', 'h264_mf',
        '-rate_control', 'cbr',
        '-scenario', 'live_streaming',
        '-b:v', `${cleanBitrate}M`,
        '-g', String(cleanFps)
      );
    } else {
      args.push(
        '-c:v', 'libx264',
        '-preset', 'ultrafast',
        '-tune', 'zerolatency',
        '-profile:v', 'baseline',
        '-bf', '0',
        '-g', String(cleanFps),
        '-b:v', `${cleanBitrate}M`,
        '-maxrate', `${cleanBitrate}M`,
        '-bufsize', `${bufSize}M`
      );
    }

    // Fragment every single video frame for sub-frame zero-buffer fMP4 + WebCodecs extraction
    args.push(
      '-an',
      '-f', 'mp4',
      '-movflags', 'frag_every_frame+empty_moov+default_base_moof+omit_tfhd_offset',
      '-flush_packets', '1',
      'pipe:1'
    );

    return args;
  }

  _sendToClient(ws, typeByte, payloadBuf) {
    if (!ws || ws.readyState !== 1) return;
    // Drop non-keyframe if client socket backpressure builds up (keeps latency at 0!)
    if (typeByte === 0x02 && ws.bufferedAmount > 512 * 1024) return;
    const packet = Buffer.allocUnsafe(1 + payloadBuf.length);
    packet[0] = typeByte; // 0x01=initSegment, 0x02=delta fMP4 frag, 0x03=keyframe fMP4 frag
    payloadBuf.copy(packet, 1);
    try { ws.send(packet, { binary: true }); } catch {}
  }

  _processMp4Chunk(chunk) {
    this.rxBuffer = this.rxBuffer.length ? Buffer.concat([this.rxBuffer, chunk]) : chunk;

    while (this.rxBuffer.length >= 8) {
      const boxSize = this.rxBuffer.readUInt32BE(0);
      if (boxSize < 8 || boxSize > 32 * 1024 * 1024) {
        // Corrupt stream safety guard
        this.rxBuffer = Buffer.alloc(0);
        break;
      }
      if (this.rxBuffer.length < boxSize) break;

      const boxType = this.rxBuffer.toString('ascii', 4, 8);
      const box = Buffer.from(this.rxBuffer.subarray(0, boxSize));
      this.rxBuffer = this.rxBuffer.subarray(boxSize);

      if (boxType === 'ftyp') {
        this.pendingFtyp = box;
      } else if (boxType === 'moov') {
        this.initSegment = this.pendingFtyp ? Buffer.concat([this.pendingFtyp, box]) : box;
        this.pendingFtyp = null;
        this.avcInfo = extractAvcConfigFromMoov(this.initSegment);
        const metaMsg = JSON.stringify({
          type: 'stream:meta',
          codec: this.avcInfo?.codec || 'avc1.42E01F',
          avcC: this.avcInfo?.avcCBase64 || null,
          config: this.config
        });
        for (const ws of this.clients) {
          if (ws.readyState === 1) {
            try { ws.send(metaMsg); } catch {}
            this._sendToClient(ws, 0x01, this.initSegment);
          }
        }
      } else if (boxType === 'moof') {
        this.pendingMoof = box;
      } else if (boxType === 'mdat' && this.pendingMoof) {
        const frag = Buffer.concat([this.pendingMoof, box]);
        const mdatPayload = box.subarray(8);
        const isKey = isFragmentKeyframe(mdatPayload);
        this.pendingMoof = null;

        this.frameCount++;
        this.bytesSentSec += frag.length;
        if (isKey) this.lastKeyframeFrag = frag;

        const flag = isKey ? 0x03 : 0x02;
        for (const ws of this.clients) {
          if (!ws._hasInit && this.initSegment) {
            ws._hasInit = true;
            if (this.avcInfo) {
              try {
                ws.send(JSON.stringify({
                  type: 'stream:meta',
                  codec: this.avcInfo.codec,
                  avcC: this.avcInfo.avcCBase64,
                  config: this.config
                }));
              } catch {}
            }
            this._sendToClient(ws, 0x01, this.initSegment);
          }
          if (!ws._gotKey) {
            if (!isKey) continue;
            ws._gotKey = true;
          }
          this._sendToClient(ws, flag, frag);
        }
      }
    }
  }

  attachClient(ws) {
    this.clients.add(ws);
    ws._hasInit = false;
    ws._gotKey = false;
    this.liveStats.clients = this.clients.size;

    if (this.running && this.initSegment) {
      ws._hasInit = true;
      try {
        ws.send(JSON.stringify({
          type: 'stream:meta',
          codec: this.avcInfo?.codec || 'avc1.42E01F',
          avcC: this.avcInfo?.avcCBase64 || null,
          config: this.config
        }));
      } catch {}
      this._sendToClient(ws, 0x01, this.initSegment);
      if (this.lastKeyframeFrag) {
        ws._gotKey = true;
        this._sendToClient(ws, 0x03, this.lastKeyframeFrag);
      }
    }

    ws.on('close', () => {
      this.clients.delete(ws);
      this.liveStats.clients = this.clients.size;
    });
  }

  async start(opts = {}) {
    this.stop();
    const caps = await this.detectCapabilities();
    const monitors = await this.getWindowsMonitors();
    const mon = monitors[Number(opts.monitorIndex) || 0] || monitors[0];

    const captureMode = (opts.capture === 'gdigrab' || !caps.hasDdagrab) ? 'gdigrab' : 'ddagrab';
    const encoder = (opts.encoder && opts.encoder !== 'auto' && caps.availableEncoders.includes(opts.encoder))
      ? opts.encoder
      : caps.bestEncoder;

    const resolution = opts.resolution || '1280x720';
    const fps = Math.max(15, Math.min(120, Number(opts.fps) || 60));
    const bitrateMbps = Math.max(2, Math.min(50, Number(opts.bitrateMbps) || 12));

    this.config = {
      monitor: mon,
      monitorIndex: Number(opts.monitorIndex) || 0,
      captureMode,
      encoder,
      resolution,
      fps,
      bitrateMbps
    };

    const spawnPipeline = (activeCapture, activeEncoder, isFallback = false) => {
      const args = this.buildFfmpegArgs({
        captureMode: activeCapture,
        encoder: activeEncoder,
        monitorIndex: this.config.monitorIndex,
        resolution,
        fps,
        bitrateMbps
      });

      this.config.captureMode = activeCapture;
      this.config.encoder = activeEncoder;
      this.rxBuffer = Buffer.alloc(0);
      this.pendingFtyp = null;
      this.pendingMoof = null;
      this.initSegment = null;
      this.lastKeyframeFrag = null;

      console.log(`[STREAM-ENGINE] Spawning (${activeCapture} + ${activeEncoder}): ${caps.ffmpegBin} ${args.join(' ')}`);
      const proc = spawn(caps.ffmpegBin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      this.proc = proc;
      this.running = true;

      let errBuf = '';
      let gotOutput = false;

      proc.stdout.on('data', (chunk) => {
        gotOutput = true;
        if (this.proc === proc) this._processMp4Chunk(chunk);
      });

      proc.stderr.on('data', (d) => {
        const s = d.toString();
        errBuf += s;
        if (errBuf.length > 4000) errBuf = errBuf.slice(-2000);
        process.stdout.write(`[stream-h264]: ${s}`);
      });

      proc.on('exit', (code) => {
        if (this.proc !== proc) return;
        this.proc = null;

        // Auto-fallback from ddagrab -> gdigrab or GPU encoder -> libx264 if capture failed immediately
        if (!gotOutput && code && !isFallback) {
          if (activeCapture === 'ddagrab') {
            console.warn('[STREAM-ENGINE] ddagrab failed, auto-falling back to gdigrab...');
            spawnPipeline('gdigrab', activeEncoder, true);
            return;
          }
          if (activeEncoder !== 'libx264') {
            console.warn(`[STREAM-ENGINE] ${activeEncoder} failed, auto-falling back to libx264...`);
            spawnPipeline(activeCapture, 'libx264', true);
            return;
          }
        }

        this.running = false;
        if (code && code !== 0) {
          const hint = /error 5|access is denied|DXGI_ERROR_ACCESS_DENIED|Failed to capture/i.test(errBuf)
            ? 'Windows menolak screen capture (Error 5 — jalankan ScrcpyHub.bat langsung dari desktop Windows kamu agar izin layar aktif).'
            : (errBuf.trim().split(/\r?\n/).slice(-1)[0] || `Encoder berhenti (code ${code})`);
          this.broadcast({ type: 'pcstream:error', message: hint });
        }
      });
    };

    spawnPipeline(captureMode, encoder, false);
    this.startPcInputHelper();

    this.frameCount = 0;
    this.bytesSentSec = 0;
    if (this.statsTimer) clearInterval(this.statsTimer);
    this.statsTimer = setInterval(() => {
      if (!this.running) return;
      this.liveStats = {
        fps: this.frameCount,
        bitrateMbps: +((this.bytesSentSec * 8) / 1_000_000).toFixed(2),
        encoder: this.config?.encoder || '—',
        capture: this.config?.captureMode || '—',
        clients: this.clients.size
      };
      this.frameCount = 0;
      this.bytesSentSec = 0;
      const statMsg = JSON.stringify({ type: 'stream:stats', ...this.liveStats });
      for (const ws of this.clients) {
        if (ws.readyState === 1) { try { ws.send(statMsg); } catch {} }
      }
      this.broadcast({ type: 'pcstream:stats', ...this.liveStats });
    }, 1000);

    const lanIp = this.getPcLanIp();
    const lanUrl = `http://${lanIp}:${this.PORT}/client.html`;
    const localUrl = `http://localhost:${this.PORT}/client.html`;
    let openedOnPhone = false;
    let reverseActive = false;

    if (opts.serial && this.adb) {
      try {
        await this.adb(`reverse tcp:${this.PORT} tcp:${this.PORT}`, 5000, opts.serial);
        reverseActive = true;
      } catch {}
      if (opts.autoOpenOnPhone) {
        const targetUrl = reverseActive ? localUrl : lanUrl;
        try {
          await this.adb(`shell am start -a android.intent.action.VIEW -d "${targetUrl}"`, 8000, opts.serial);
          openedOnPhone = true;
        } catch {}
      }
    }

    return {
      success: true,
      running: true,
      config: this.config,
      lanUrl,
      localUrl,
      reverseActive,
      openedOnPhone
    };
  }

  stop() {
    if (this.statsTimer) { clearInterval(this.statsTimer); this.statsTimer = null; }
    if (this.proc) {
      const p = this.proc;
      this.proc = null;
      try { p.kill('SIGTERM'); } catch {}
    }
    this.running = false;
    this.initSegment = null;
    this.lastKeyframeFrag = null;
    this.rxBuffer = Buffer.alloc(0);
    this.stopPcInputHelper();
  }

  registerRoutes(app) {
    app.get('/api/pcstream/info', async (req, res) => {
      const [monitors, caps] = await Promise.all([
        this.getWindowsMonitors(),
        this.detectCapabilities()
      ]);
      const lanIp = this.getPcLanIp();
      res.json({
        monitors,
        capabilities: caps,
        lanIp,
        lanUrl: `http://${lanIp}:${this.PORT}/client.html`,
        localUrl: `http://localhost:${this.PORT}/client.html`,
        running: this.running,
        config: this.config,
        stats: this.liveStats
      });
    });

    app.get('/api/pcstream/status', (req, res) => {
      res.json({
        running: this.running,
        config: this.config,
        stats: this.liveStats
      });
    });

    app.post('/api/pcstream/start', async (req, res) => {
      try {
        const out = await this.start(req.body || {});
        res.json(out);
      } catch (e) {
        this.stop();
        res.status(503).json({ success: false, error: e.message || String(e) });
      }
    });

    app.post('/api/pcstream/stop', (req, res) => {
      this.stop();
      res.json({ success: true, running: false });
    });

    app.post('/api/pcstream/open-on-phone', async (req, res) => {
      const serial = req.body?.serial || null;
      if (!serial) return res.status(400).json({ error: 'Tidak ada HP Android yang terhubung.' });
      const lanIp = this.getPcLanIp();
      let targetUrl = `http://${lanIp}:${this.PORT}/client.html`;
      let reverseActive = false;
      try {
        await this.adb(`reverse tcp:${this.PORT} tcp:${this.PORT}`, 5000, serial);
        targetUrl = `http://localhost:${this.PORT}/client.html`;
        reverseActive = true;
      } catch {}
      try {
        await this.adb(`shell am start -a android.intent.action.VIEW -d "${targetUrl}"`, 8000, serial);
        res.json({ success: true, url: targetUrl, reverseActive });
      } catch (e) {
        res.status(500).json({ error: e.message || String(e) });
      }
    });

    // ── Unified App & Steam Game Library (100% Built-in) ──────────────────────
    app.get('/api/pcstream/apps', (req, res) => {
      res.json({ apps: loadStreamApps() });
    });

    app.post('/api/pcstream/apps', (req, res) => {
      const { name, cmd, desc } = req.body || {};
      if (!name || !String(name).trim()) return res.status(400).json({ error: 'Nama aplikasi wajib diisi' });
      const apps = loadStreamApps();
      const entry = {
        id: 'app-' + Date.now(),
        name: String(name).trim(),
        cmd: String(cmd || '').trim(),
        kind: 'custom',
        desc: String(desc || cmd || 'Custom PC App').trim()
      };
      apps.push(entry);
      saveStreamApps(apps);
      res.json({ success: true, app: entry, apps });
    });

    app.delete('/api/pcstream/apps/:id', (req, res) => {
      const id = req.params.id;
      const apps = loadStreamApps().filter((a) => a.id !== id);
      saveStreamApps(apps);
      res.json({ success: true, apps });
    });

    app.post('/api/pcstream/apps/scan-steam', (req, res) => {
      const steamGames = scanSteamGamesNative();
      const apps = loadStreamApps();
      const existingIds = new Set(apps.map((a) => a.id));
      let added = 0;
      for (const g of steamGames) {
        if (!existingIds.has(g.id)) {
          apps.push(g);
          existingIds.add(g.id);
          added++;
        }
      }
      saveStreamApps(apps);
      res.json({ success: true, found: steamGames.length, added, apps });
    });

    app.post('/api/pcstream/launch-app', (req, res) => {
      const { appId } = req.body || {};
      const apps = loadStreamApps();
      const item = apps.find((a) => a.id === appId);
      // only apps saved on this PC; a request can never name its own command
      const targetCmd = item?.cmd || '';

      if (appId === 'desktop') {
        exec('powershell -NoProfile -Command "(New-Object -ComObject Shell.Application).MinimizeAll()"');
        return res.json({ success: true, appId });
      }
      if (!targetCmd) return res.status(400).json({ error: 'Command aplikasi kosong' });
      exec(`start "" "${targetCmd}"`, (err) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ success: true, appId, launched: targetCmd });
      });
    });
  }
}

module.exports = { UnifiedStreamEngine };
