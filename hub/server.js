const express = require('express');
const { exec, execFile, spawn, execSync } = require('child_process');
const path = require('path');
const { shell } = process.platform === 'win32' ? { shell: 'cmd.exe' } : { shell: '/bin/sh' };
const os = require('os');

function getTempMkvPath() {
  const tmpDir = os.tmpdir();
  return path.join(tmpDir, `scrcpy_webcam_${Date.now()}.mkv`);
}
const fs = require('fs');
const net = require('net');
const crypto = require('crypto');
const http = require('http');
const WebSocket = require('ws');
const OBSWebSocket = require('obs-websocket-js').default;
const virtualcamManager = require('./virtualcam-manager');
const { UnifiedStreamEngine } = require('./stream-engine');
const { parseFileList } = require('./parse');
const { SERIAL, PACKAGE, KEYCODE, HOST, shQuote, adbArgv, isAllowedHost, isAllowedOrigin } = require('./safety');

const app = express();
const server = http.createServer(app);
const PORT = 3007;
// This PC only by default. SCRCPYHUB_LAN=1 also opens it to the Wi-Fi, for the phone app
// without USB: then anyone on that network can control this PC and the phone.
const LAN = process.env.SCRCPYHUB_LAN === '1';
const lanHosts = () => LAN ? Object.values(os.networkInterfaces()).flat().filter(n => n && n.family === 'IPv4' && !n.internal).map(n => n.address) : [];
const wss = new WebSocket.Server({
  server,
  // Other websites may not open the phone shell, logcat or PC input
  verifyClient: ({ origin, req }) => isAllowedHost(req.headers.host, PORT, lanHosts()) && isAllowedOrigin(origin, PORT, lanHosts())
});
const BIN_SCRCPY = path.join(__dirname, '..', 'bin', 'scrcpy');
const BIN_FFMPEG = path.join(__dirname, '..', 'bin', 'ffmpeg');
const BIN_VCAM   = path.join(__dirname, '..', 'bin', 'vcam');
const ADB = path.join(BIN_SCRCPY, 'adb.exe').replace(/\\/g, '/');
const SCRCPY = path.join(BIN_SCRCPY, 'scrcpy.exe').replace(/\\/g, '/');
let webcamClients = [];

function resolveFfmpegPath() {
  const candidates = [
    process.env.FFMPEG_PATH,
    path.join(BIN_FFMPEG, 'ffmpeg.exe'),
    path.join(__dirname, 'ffmpeg.exe'),
    path.join(__dirname, '..', 'ffmpeg.exe'),
    'C:\\ffmpeg\\bin\\ffmpeg.exe',
    'C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe',
    'C:\\Program Files\\Softdeluxe\\Free Download Manager\\ffmpeg.exe',
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  try {
    const out = execSync('where ffmpeg', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const first = out.split(/\r?\n/)[0]?.trim();
    if (first && fs.existsSync(first)) return first;
  } catch {}
  return 'ffmpeg';
}

const FFMPEG = resolveFfmpegPath();
console.log(`[FFMPEG] Resolved binary: ${FFMPEG}`);

// ── OBS WebSocket Client ──────────────────────────────────────────────────────
const OBS_CONFIG_FILE = path.join(__dirname, 'obs-config.json');
const obs = new OBSWebSocket();
let obsConnected = false;

function loadOBSConfig() {
  try {
    return JSON.parse(fs.readFileSync(OBS_CONFIG_FILE, 'utf8'));
  } catch {
    return {
      host: 'localhost',
      port: 4455,
      password: '',
      sceneName: 'ScrcpyHub Webcam',
      sourceName: 'ScrcpyHub Stream',
      sourceUrl: 'http://localhost:3007/api/webcam/preview.mjpg'
    };
  }
}

// Check if OBS is running
async function isOBSRunning() {
  return new Promise((resolve) => {
    exec('tasklist /FI "IMAGENAME eq obs64.exe"', (err, stdout) => {
      if (err) return resolve(false);
      resolve(stdout.toLowerCase().includes('obs64.exe'));
    });
  });
}

// Launch OBS Studio
async function launchOBS() {
  const config = loadOBSConfig();
  const obsPath = config.obsPath || 'C:\\Program Files\\obs-studio\\bin\\64bit\\obs64.exe';
  
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(obsPath)) {
      return reject(new Error(`OBS not found at: ${obsPath}. Update obsPath in obs-config.json`));
    }
    
    try {
      console.log('[OBS] Launching OBS Studio...');
      const obsProcess = spawn(obsPath, ['--minimize-to-tray'], { 
        detached: true, 
        stdio: 'ignore' 
      });
      obsProcess.unref();
      
      // Wait 5 seconds for OBS to start
      setTimeout(() => {
        console.log('[OBS] OBS launched, waiting for startup...');
        resolve(true);
      }, 5000);
    } catch (e) {
      reject(e);
    }
  });
}

// Only pages served by this hub may call it (see safety.js)
app.use((req, res, next) => {
  if (isAllowedHost(req.headers.host, PORT, lanHosts()) && isAllowedOrigin(req.headers.origin, PORT, lanHosts())) return next();
  res.status(403).json({ error: 'Forbidden' });
});
app.use(express.json());
app.use((req, res, next) => { req.body ??= {}; next(); }); // Express 5 leaves it undefined without a JSON body
// Every route passes serial straight to adb or scrcpy: reject anything that is not a device serial
app.use((req, res, next) => {
  const bad = [req.body.serial, req.body.deviceSerial, req.query.serial, req.headers['x-serial']].some(v => v != null && v !== '' && !SERIAL.test(String(v)));
  if (bad) return res.status(400).json({ error: 'Invalid device serial' });
  next();
});
app.use(express.static(path.join(__dirname, 'public')));

// ── Favicon ───────────────────────────────────────────────────────────────────
app.get('/favicon.ico', (req, res) => {
  res.set('Content-Type', 'image/svg+xml');
  res.send(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#00d4ff"/><text x="50%" y="62%" font-size="18" text-anchor="middle" dominant-baseline="middle" fill="#000">⚡</text></svg>`);
});

// ── Helper: ADB & Device Discovery ────────────────────────────────────────────
const SAVED_DEVICES_FILE = path.join(__dirname, 'saved-devices.json');

function loadSavedDevices() {
  try {
    const data = JSON.parse(fs.readFileSync(SAVED_DEVICES_FILE, 'utf8'));
    return Array.isArray(data) ? data : [];
  } catch { return []; }
}

function saveSavedDevices(list) {
  try { fs.writeFileSync(SAVED_DEVICES_FILE, JSON.stringify(list, null, 2)); } catch {}
}

function upsertSavedDevice({ ip, port = 5555, model = 'Android Device', method = 'wifi' }) {
  if (!ip) return;
  const address = `${ip}:${port}`;
  const list = loadSavedDevices().filter(d => d.address !== address && d.ip !== ip);
  list.unshift({ address, ip, port: Number(port) || 5555, model: model || 'Android Device', method, lastConnected: new Date().toISOString() });
  saveSavedDevices(list.slice(0, 12));
}

function adb(args, timeoutMs = 10000, serial = null) {
  return new Promise((resolve, reject) => {
    let argv;
    try { argv = adbArgv(args, serial); } catch (e) { return reject(e.message); }
    // execFile: Windows never parses these values; see safety.js
    execFile(ADB, argv, { timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => {
      const out = (stdout || '').trim();
      const errTxt = (stderr || '').trim();
      // a timeout or overflow leaves partial output: report it instead of using it
      if (err && (!out || err.killed || err.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER')) return reject(errTxt || err.message);
      resolve(out || errTxt);
    });
  });
}

async function listAdbDevicesDetailed() {
  const raw = await adb('devices -l', 8000);
  const lines = raw.split(/\r?\n/).slice(1).filter(l => l.trim() && !l.startsWith('*'));
  return lines.map(line => {
    const parts = line.trim().split(/\s+/);
    const serial = parts[0];
    const state = parts[1] || 'unknown';
    const meta = parts.slice(2).join(' ');
    const modelMatch = meta.match(/model:([^\s]+)/);
    const productMatch = meta.match(/product:([^\s]+)/);
    const isWifi = /^\d+\.\d+\.\d+\.\d+:\d+$/.test(serial) || serial.includes('_adb-tls-connect');
    const cleanModel = modelMatch ? modelMatch[1].replace(/_/g, ' ') : (productMatch ? productMatch[1].replace(/_/g, ' ') : serial);
    return {
      serial,
      state,
      type: isWifi ? 'wifi' : 'usb',
      model: cleanModel,
      ip: isWifi && serial.includes(':') ? serial.split(':')[0] : null,
      port: isWifi && serial.includes(':') ? Number(serial.split(':')[1]) : null
    };
  });
}

async function getDeviceWifiIp(serial) {
  // Method 1: parse `ip route` in Node (no grep/head needed on Android)
  const routeRaw = await adb('shell ip route', 8000, serial).catch(() => '');
  for (const line of routeRaw.split(/\r?\n/)) {
    if (line.includes('wlan') || line.includes('src ')) {
      const m = line.match(/src\s+(\d+\.\d+\.\d+\.\d+)/);
      if (m && !m[1].startsWith('127.')) return m[1];
    }
  }
  // Method 2: fallback `ip -f inet addr show wlan0`
  const addrRaw = await adb('shell ip -f inet addr show wlan0', 8000, serial).catch(() => '');
  const m2 = addrRaw.match(/inet\s+(\d+\.\d+\.\d+\.\d+)/);
  if (m2 && !m2[1].startsWith('127.')) return m2[1];
  return null;
}

async function discoverMdnsServices() {
  const raw = await adb('mdns services', 8000).catch(() => '');
  const pairing = [];
  const connect = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('List of')) continue;
    // Typical format: "adb-SERIAL-xyz   _adb-tls-connect._tcp.   192.168.1.14:41235"
    const m = trimmed.match(/^(\S+)\s+(_adb-tls-(?:pairing|connect)\._tcp\.?)\s+(\d+\.\d+\.\d+\.\d+):(\d+)/);
    if (!m) continue;
    const entry = { name: m[1], service: m[2], ip: m[3], port: Number(m[4]), address: `${m[3]}:${m[4]}` };
    if (m[2].includes('pairing')) pairing.push(entry);
    else connect.push(entry);
  }
  return { pairing, connect };
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// ── Helper: broadcast WS ──────────────────────────────────────────────────────
function broadcast(data) {
  const msg = JSON.stringify(data);
  wss.clients.forEach(c => { if (c.readyState === WebSocket.OPEN) c.send(msg); });
}

// ── Device Info ───────────────────────────────────────────────────────────────
app.get('/api/device/status', async (req, res) => {
  try {
    const allDevices = await listAdbDevicesDetailed();
    const devices = allDevices.filter(d => d.state === 'device');
    res.json({ connected: devices.length > 0, devices, allDevices });
  } catch { res.json({ connected: false, devices: [], allDevices: [] }); }
});

// List all connected ADB devices (rich metadata + unauthorized/offline visibility)
app.get('/api/devices', async (req, res) => {
  try {
    const allDevices = await listAdbDevicesDetailed();
    const devices = allDevices.filter(d => d.state === 'device');
    res.json({ devices, allDevices });
  } catch { res.json({ devices: [], allDevices: [] }); }
});

// Get available cameras for selected device
app.get('/api/device/cameras', async (req, res) => {
  try {
    const serial = req.query.serial || null;
    if (!serial) return res.status(400).json({ error: 'No device selected', cameras: [] });
    // Use scrcpy --list-cameras to get available cameras
    const raw = await new Promise((resolve) => {
      execFile(SCRCPY, ['--serial', serial, '--list-cameras'], { timeout: 10000 }, (err, stdout, stderr) => {
        resolve((stdout || '') + '\n' + (stderr || ''));
      });
    });
    
    console.log('[DEBUG] Camera detection raw output:', raw);
    
    // Parse camera list from scrcpy output
    const cameras = [];
    const lines = raw.split('\n');
    lines.forEach(line => {
      // Format: "--camera-id=0    (back, 4032x3024@30fps)"
      const match = line.match(/--camera-id=(\d+)\s+\(([^)]+)\)/);
      if (match) {
        cameras.push({
          id: match[1],
          description: match[2]
        });
      }
    });
    
    res.json({ cameras });
  } catch (e) {
    console.error('[ERROR] Camera detection error:', e);
    res.json({ cameras: [] });
  }
});

app.get('/api/device/info', async (req, res) => {
  try {
    const serial = req.query.serial || null;
    if (!serial) return res.status(400).json({ error: 'No device selected' });
    const [brand, model, modelFallback, android, sdk, batteryRaw, meminfoRaw, storageRaw, wifiIpRaw, uptime,
           cpuTemp, wifiInfo, displayInfo, brightness, orientationRaw, audioVolumes, kernelVer, buildId, securityPatch] = await Promise.all([
      adb('shell getprop ro.product.brand', 10000, serial).catch(() => ''),
      adb('shell getprop ro.product.model', 10000, serial).catch(() => ''),
      adb('shell getprop ro.product.device', 10000, serial).catch(() => ''),
      adb('shell getprop ro.build.version.release', 10000, serial).catch(() => '?'),
      adb('shell getprop ro.build.version.sdk', 10000, serial).catch(() => '?'),
      adb('shell dumpsys battery', 10000, serial).catch(() => ''),
      adb('shell cat /proc/meminfo', 10000, serial).catch(() => ''),
      adb('shell df /data', 10000, serial).catch(() => ''),
      adb('shell ip route', 10000, serial).catch(() => ''),
      adb('shell cat /proc/uptime', 10000, serial).catch(() => '0'),
      // Enhanced info — CPU temp fallback from thermal_zone (primary is batteryRaw parsed below)
      adb('shell cat /sys/class/thermal/thermal_zone0/temp 2>/dev/null', 10000, serial).catch(() => ''),
      // WiFi: cmd wifi status works on Android 12+ without grep/pipe dependency
      adb('shell cmd wifi status 2>/dev/null', 10000, serial).catch(() => ''),
      // Display: wm size is the most reliable resolution source
      adb('shell wm size', 10000, serial).catch(() => ''),
      adb('shell settings get system screen_brightness', 10000, serial).catch(() => '0'),
      adb('shell dumpsys display', 10000, serial).catch(() => ''),
      adb('shell dumpsys audio', 10000, serial).catch(() => ''),
      adb('shell uname -r', 10000, serial).catch(() => ''),
      adb('shell getprop ro.build.id', 10000, serial).catch(() => ''),
      adb('shell getprop ro.build.version.security_patch', 10000, serial).catch(() => '')
    ]);

    // Use fallback model/brand for Sony devices that return empty model
    const resolvedModel = (model && model !== 'Unknown' && model.trim()) ? model.trim() : (modelFallback.trim() || 'Unknown');
    const resolvedBrand = (brand && brand.trim()) ? brand.charAt(0).toUpperCase() + brand.slice(1) : 'Android';

    // Parse Battery Level & Charging Status — robust for Sony
    let batteryLevel = 0;
    let isCharging = false;
    const levelMatch = batteryRaw.match(/level:\s*(\d+)/i);
    if (levelMatch) batteryLevel = parseInt(levelMatch[1]);
    // Sony sometimes uses different charging field format
    isCharging = batteryRaw.toLowerCase().includes('usb powered: true') ||
                 batteryRaw.toLowerCase().includes('ac powered: true') ||
                 batteryRaw.toLowerCase().includes('wireless powered: true') ||
                 batteryRaw.toLowerCase().includes('charge counter') && batteryRaw.includes('status: 2');

    // Parse RAM Info
    let totalRamKB = 0;
    let availRamKB = 0;
    const totalMatch = meminfoRaw.match(/MemTotal:\s*(\d+)/i);
    const availMatch = meminfoRaw.match(/MemAvailable:\s*(\d+)/i);
    if (totalMatch) totalRamKB = parseInt(totalMatch[1]);
    if (availMatch) availRamKB = parseInt(availMatch[1]);
    const usedRamKB = totalRamKB - availRamKB;

    // Parse Storage Info
    let storagePct = 0, storageUsed = '?', storageTotal = '?';
    if (storageRaw) {
      const lines = storageRaw.split('\n').filter(l => l.trim());
      if (lines.length >= 2) {
        const cols = lines[1].trim().split(/\s+/);
        if (cols.length >= 4) {
          const total = parseInt(cols[1]), used = parseInt(cols[2]);
          if (total > 0) {
            storagePct = Math.round((used/total)*100);
            storageUsed = (used/1024/1024).toFixed(1)+' GB';
            storageTotal = (total/1024/1024).toFixed(1)+' GB';
          }
        }
      }
    }

    // Parse Wifi IP
    let ip = null;
    if (wifiIpRaw) {
      const ipMatch = wifiIpRaw.match(/src\s+(\d+\.\d+\.\d+\.\d+)/);
      if (ipMatch) ip = ipMatch[1];
    }

    const uptimeSec = parseInt((uptime.split(' ')[0] || '0'));
    const uptimeHr = Math.floor(uptimeSec/3600);
    const uptimeMin = Math.floor((uptimeSec%3600)/60);

    // Read current settings state for UI dynamic toggles in Fix Center
    const [rotState, brightMode, touchesState, hapticState, powerSaver, gpsState, darkState,
           wifiState, btState, dataState, airplaneState, hotspotState] = await Promise.all([
      adb('shell settings get system accelerometer_rotation', 10000, serial).catch(() => '0'),
      adb('shell settings get system screen_brightness_mode', 10000, serial).catch(() => '0'),
      adb('shell settings get system show_touches', 10000, serial).catch(() => '0'),
      adb('shell settings get system haptic_feedback_enabled', 10000, serial).catch(() => '0'),
      adb('shell settings get global low_power', 10000, serial).catch(() => '0'),
      adb('shell settings get secure location_mode', 10000, serial).catch(() => '0'),
      adb('shell cmd uimode night', 10000, serial).catch(() => 'no'),
      adb('shell settings get global wifi_on', 10000, serial).catch(() => '0'),
      adb('shell settings get global bluetooth_on', 10000, serial).catch(() => '0'),
      adb('shell settings get global mobile_data', 10000, serial).catch(() => '0'),
      adb('shell settings get global airplane_mode_on', 10000, serial).catch(() => '0'),
      adb('shell settings get global tether_wifi_on', 10000, serial).catch(() => '0')
    ]);

    // Parse CPU temperature: primary = battery service (universal across all Android versions)
    // dumpsys battery reports temperature in tenths of degree C: 420 = 42.0°C
    let cpuTempC = 0;
    const battTempMatch = batteryRaw.match(/temperature:\s*(\d+)/i);
    if (battTempMatch) {
      cpuTempC = parseInt(battTempMatch[1]) / 10;
    } else {
      // Fallback: thermal_zone0 in millidegrees (e.g. 42000 = 42.0°C)
      const tempVal = parseInt(cpuTemp);
      if (!isNaN(tempVal) && tempVal > 0 && tempVal < 200000) {
        cpuTempC = tempVal / 1000;
      }
    }
    
    // Parse WiFi info — handles Android 12+ "cmd wifi status" and older dumpsys formats
    let wifiSSID = null, wifiSignal = null, wifiSpeed = null;
    
    // Android 12+: cmd wifi status format: ssid="SSID" bssid=XX rssi=-57 speed=300
    const wifiConnMatch = wifiInfo.match(/ssid="([^"]*)"[^,\n]*?rssi=(-?\d+)/i);
    if (wifiConnMatch) {
      if (wifiConnMatch[1]) wifiSSID = wifiConnMatch[1];
      wifiSignal = wifiConnMatch[2] + ' dBm';
    }
    
    const speedMatch = wifiInfo.match(/speed=(\d+)/i) || wifiInfo.match(/Link speed:\s*(\d+)/i);
    if (speedMatch) wifiSpeed = speedMatch[1] + ' Mbps';
    
    // Fallback: SSID from older dumpsys format or event log
    if (!wifiSSID) {
      const ssidFallback = wifiInfo.match(/SSID:\s*"?([^",\n<>]+)"?/)
        || wifiInfo.match(/ssid:\s+"([^"]+)"/);
      if (ssidFallback && ssidFallback[1] && !ssidFallback[1].includes('<unknown')) {
        wifiSSID = ssidFallback[1].trim().replace(/\\"/g, '"');
      }
    }
    
    // Fallback: RSSI from event log or other formats
    if (!wifiSignal) {
      const rssiMatch = wifiInfo.match(/rssi=(-?\d+)/i) || wifiInfo.match(/RSSI:\s*(-?\d+)/);
      if (rssiMatch) wifiSignal = rssiMatch[1] + ' dBm';
    }
    
    // Parse display resolution — displayInfo is now wm size output (most reliable)
    let displayRes = null;
    const wmMatch = displayInfo.match(/Physical size:\s*(\d+x\d+)/);
    if (wmMatch) displayRes = wmMatch[1];
    if (!displayRes) {
      // Fallback: any WxH pattern in wm size output (Override size or raw numbers)
      const resMatch = displayInfo.match(/(\d{3,4})x(\d{3,4})/);
      if (resMatch) displayRes = `${resMatch[1]}x${resMatch[2]}`;
    }
    
    const brightnessVal = parseInt(brightness) || 0;
    const brightnessPct = Math.round((brightnessVal / 255) * 100);
    
    let orientation = 'portrait';
    const orientMatch = orientationRaw.match(/(?:mCurrentOrientation|SurfaceOrientation|orientation)\s*[:=]\s*(\d)/i);
    if (orientMatch && (orientMatch[1] === '1' || orientMatch[1] === '3')) orientation = 'landscape';
    
    // Parse audio volumes (0-15 scale typically) — parsed directly in Node (no Windows pipe)
    let volumeMusic = 0, volumeRing = 0, volumeAlarm = 0;
    const parseStreamVol = (text, streamName) => {
      const idx = text.indexOf(streamName);
      if (idx === -1) return 0;
      const chunk = text.slice(idx, idx + 450);
      const spk = chunk.match(/(\d+)\s*\(speaker\)/i) || chunk.match(/Current:.*?:\s*(\d+)/i) || chunk.match(/index:\s*(\d+)/i);
      return spk ? parseInt(spk[1], 10) : 0;
    };
    volumeMusic = parseStreamVol(audioVolumes, 'STREAM_MUSIC');
    volumeRing = parseStreamVol(audioVolumes, 'STREAM_RING');
    volumeAlarm = parseStreamVol(audioVolumes, 'STREAM_ALARM');

    res.json({
      brand: resolvedBrand, model: resolvedModel, android, sdk,
      battery: batteryLevel, isCharging,
      ram: { total: Math.round(totalRamKB/1024), used: Math.round(usedRamKB/1024), pct: totalRamKB>0?Math.round((usedRamKB/totalRamKB)*100):0 },
      storage: { pct: storagePct, used: storageUsed, total: storageTotal },
      ip, uptime: `${uptimeHr}j ${uptimeMin}m`,
      // Enhanced info
      cpu: {
        temp: cpuTempC > 0 ? cpuTempC.toFixed(1) + '°C' : 'N/A'
      },
      network: {
        wifi: {
          ssid: wifiSSID || 'Not connected',
          signal: wifiSignal || 'N/A',
          linkSpeed: wifiSpeed || 'N/A'
        },
        ip: ip || 'N/A'
      },
      display: {
        resolution: displayRes || 'N/A',
        brightness: brightnessPct + '%',
        orientation
      },
      audio: {
        volumeMusic,
        volumeRing,
        volumeAlarm
      },
      system: {
        kernel: kernelVer.trim() || 'N/A',
        build: buildId.trim() || 'N/A',
        securityPatch: securityPatch.trim() || 'N/A'
      },
      states: {
        rotate: rotState.trim() === '1',
        autoBrightness: brightMode.trim() === '1',
        showTouches: touchesState.trim() === '1',
        haptic: hapticState.trim() === '1',
        batterySaver: powerSaver.trim() === '1',
        location: gpsState.trim() !== '0',
        darkMode: darkState.toLowerCase().includes('yes'),
        wifi: wifiState.trim() === '1',
        bluetooth: btState.trim() === '1',
        mobileData: dataState.trim() === '1',
        airplane: airplaneState.trim() === '1',
        hotspot: hotspotState.trim() === '1'
      }
    });
  } catch (e) { res.status(503).json({ error: 'Device not connected', detail: e.toString() }); }
});

// ── Quick Actions ─────────────────────────────────────────────────────────────
app.post('/api/action/screenshot', async (req, res) => {
  const serial = req.body.serial || req.query.serial || null;
  try {
    const ts = Date.now();
    const remote = `/sdcard/scrcpyhub_ss_${ts}.png`;
    const desktopPath = path.join(os.homedir(), 'Desktop');
    const local = path.join(desktopPath, `screenshot_${ts}.png`);
    await adb(`shell screencap -p ${remote}`, 10000, serial);
    await adb(['pull', remote, local], 30000, serial);
    await adb(`shell rm ${remote}`, 10000, serial);
    res.json({ success: true, path: local, folder: desktopPath, filename: `screenshot_${ts}.png` });
  } catch (e) { res.status(503).json({ error: e.toString() }); }
});

app.post('/api/action/brightness', async (req, res) => {
  const serial = req.body.serial || null;
  const rawVal = req.body.value !== undefined ? Number(req.body.value) : 128;
  const value = Math.max(0, Math.min(255, Number.isFinite(rawVal) ? Math.round(rawVal) : 128));
  try {
    await adb(`shell settings put system screen_brightness ${value}`, 10000, serial);
    res.json({ success: true, brightness: value });
  } catch (e) { res.status(503).json({ error: e.toString() }); }
});

app.post('/api/action/volume', async (req, res) => {
  const serial = req.body.serial || null;
  const stream = req.body.stream !== undefined ? Number(req.body.stream) : 3;
  if (!Number.isInteger(stream) || stream < 0 || stream > 20) return res.status(400).json({ error: 'Invalid stream' });
  const rawVal = req.body.value !== undefined ? Number(req.body.value) : 5;
  const value = Math.max(0, Math.min(30, Number.isFinite(rawVal) ? Math.round(rawVal) : 5));
  try {
    await adb(`shell media volume --stream ${stream} --set ${value}`, 10000, serial);
    res.json({ success: true, stream, volume: value });
  } catch (e) { res.status(503).json({ error: e.toString() }); }
});

// Phase 1.2: New Quick Action Endpoints
app.post('/api/action/mute', async (req, res) => {
  const serial = req.body.serial || null;
  try {
    await Promise.all([
      adb('shell media volume --stream music --set 0', 10000, serial),
      adb('shell media volume --stream ring --set 0', 10000, serial),
      adb('shell media volume --stream alarm --set 0', 10000, serial)
    ]);
    res.json({ success: true, message: 'All audio muted' });
  } catch (e) { res.status(503).json({ error: e.toString() }); }
});

app.post('/api/action/airplane', async (req, res) => {
  const serial = req.body.serial || null;
  try {
    const current = await adb('shell settings get global airplane_mode_on', 10000, serial);
    const newState = current.trim() === '1' ? '0' : '1';
    await adb(`shell settings put global airplane_mode_on ${newState}`, 10000, serial);
    await adb(`shell am broadcast -a android.intent.action.AIRPLANE_MODE --ez state ${newState === '1'}`, 10000, serial);
    res.json({ success: true, state: newState === '1' ? 'on' : 'off', message: `Airplane mode ${newState === '1' ? 'enabled' : 'disabled'}` });
  } catch (e) { res.status(503).json({ error: e.toString() }); }
});

app.post('/api/action/flashlight', async (req, res) => {
  const serial = req.body.serial || null;
  try {
    // Toggle flashlight using service call (works on most devices without root)
    const cmd = 'shell service call torch 0 i32 1 i32 1';
    await adb(cmd, 10000, serial);
    res.json({ success: true, message: 'Flashlight toggled' });
  } catch (e) { 
    res.status(503).json({ error: e.toString(), hint: 'May require root on some devices' }); 
  }
});

app.post('/api/action/open-app', async (req, res) => {
  const serial = req.body.serial || null;
  const { app } = req.body;
  const appIntents = {
    music: 'shell am start -a android.intent.action.MUSIC_PLAYER',
    'camera': 'shell am start -a android.media.action.IMAGE_CAPTURE',
    browser: 'shell am start -a android.intent.action.VIEW -d https://google.com',
    'settings': 'shell am start -a android.settings.SETTINGS'
  };
  try {
    if (!appIntents[app]) return res.status(400).json({ error: 'Invalid app name' });
    await adb(appIntents[app], 10000, serial);
    res.json({ success: true, app, message: `${app} opened` });
  } catch (e) { res.status(503).json({ error: e.toString() }); }
});

app.post('/api/action/clear-cache', async (req, res) => {
  const serial = req.body.serial || null;
  try {
    // Trim caches command (works without root on most devices)
    await adb('shell pm trim-caches 999G', 15000, serial);
    res.json({ success: true, message: 'Cache cleared successfully' });
  } catch (e) { 
    res.status(503).json({ error: e.toString(), hint: 'May require root on some devices' }); 
  }
});

app.post('/api/action/copy-notification', async (req, res) => {
  const serial = req.body.serial || null;
  try {
    const raw = await adb('shell dumpsys notification --noredact', 12000, serial)
      .catch(() => adb('shell dumpsys notification', 12000, serial));
    const lines = raw.split(/\r?\n/);
    const items = [];
    for (let i = 0; i < lines.length && items.length < 8; i++) {
      const m = lines[i].match(/NotificationRecord\([^)]*pkg=([^\s)]+)/);
      if (m) {
        const pkg = m[1];
        let title = '', text = '';
        for (let j = i + 1; j < Math.min(i + 25, lines.length); j++) {
          if (lines[j].includes('NotificationRecord(')) break;
          const tm = lines[j].match(/android\.title=String\s*\(([^)]+)\)/);
          const tx = lines[j].match(/android\.text=String\s*\(([^)]+)\)/);
          if (tm && !title) title = tm[1];
          if (tx && !text) text = tx[1];
        }
        items.push(title || text ? `[${pkg}] ${title}${text ? ': ' + text : ''}` : `[${pkg}]`);
      }
    }
    const cleaned = items.length ? items.join('\n') : 'Tidak ada notifikasi aktif';
    res.json({ success: true, notification: cleaned, message: items.length ? `${items.length} notifikasi disalin` : 'Tidak ada notifikasi aktif' });
  } catch (e) { res.status(503).json({ error: e.toString() }); }
});

// Phase 2.1: New backend action endpoints
app.post('/api/action/hotspot', async (req, res) => {
  const serial = req.body.serial || null;
  try {
    const current = await adb('shell settings get global tether_wifi_on', 10000, serial).catch(() => '0');
    const isOn = current.trim() === '1';
    if (isOn) {
      try { await adb('shell cmd wifi stop-softap', 10000, serial); }
      catch { await adb('shell service call wifi 38 i32 0', 10000, serial); }
    } else {
      try { await adb('shell cmd wifi start-softap', 10000, serial); }
      catch { await adb('shell service call wifi 38 i32 1', 10000, serial); }
    }
    res.json({ success: true, state: isOn ? 'off' : 'on', message: `Hotspot ${isOn ? 'disabled' : 'enabled'}` });
  } catch (e) { res.status(503).json({ error: e.toString() }); }
});

app.post('/api/action/force-rotate', async (req, res) => {
  const serial = req.body.serial || null;
  try {
    const current = await adb('shell settings get system user_rotation', 10000, serial).catch(() => '0');
    const next = ((parseInt(current.trim()) || 0) + 1) % 4;
    await adb('shell settings put system accelerometer_rotation 0', 10000, serial);
    await adb(`shell settings put system user_rotation ${next}`, 10000, serial);
    const dirs = ['Portrait', 'Landscape', 'Portrait (Rev)', 'Landscape (Rev)'];
    res.json({ success: true, rotation: next, message: `Rotated to ${dirs[next]}` });
  } catch (e) { res.status(503).json({ error: e.toString() }); }
});

app.post('/api/action/restart-ui', async (req, res) => {
  const serial = req.body.serial || null;
  try {
    await adb('shell am force-stop com.android.systemui', 10000, serial);
    res.json({ success: true, message: 'SystemUI restarted' });
  } catch (e) { res.status(503).json({ error: e.toString() }); }
});

// ── RAM Inspector & Deep RAM Cleaner ──────────────────────────────────────────
function parseProcMeminfo(raw) {
  const getKB = (key) => {
    const m = raw.match(new RegExp(`^${key}:\\s*(\\d+)`, 'mi'));
    return m ? parseInt(m[1], 10) : 0;
  };
  const totalKB = getKB('MemTotal');
  const freeKB = getKB('MemFree');
  const availKB = getKB('MemAvailable') || (freeKB + getKB('Buffers') + getKB('Cached'));
  const buffersKB = getKB('Buffers');
  const cachedKB = getKB('Cached') + getKB('SReclaimable');
  const swapTotalKB = getKB('SwapTotal');
  const swapFreeKB = getKB('SwapFree');
  const usedKB = Math.max(0, totalKB - availKB);
  const toMB = (kb) => Math.round(kb / 1024);
  return {
    totalMb: toMB(totalKB),
    usedMb: toMB(usedKB),
    availableMb: toMB(availKB),
    freeMb: toMB(freeKB),
    cachedMb: toMB(buffersKB + cachedKB),
    swapTotalMb: toMB(swapTotalKB),
    swapUsedMb: toMB(Math.max(0, swapTotalKB - swapFreeKB)),
    usedPct: totalKB > 0 ? Math.round((usedKB / totalKB) * 100) : 0
  };
}

function parseDumpsysMeminfo(raw, userPkgSet, foregroundPkg) {
  const lines = raw.split(/\r?\n/);
  const processes = [];
  const oomSummary = [];
  let section = null;
  let currentOomGroup = null;

  for (const line of lines) {
    if (line.startsWith('Total PSS by process:')) { section = 'proc'; continue; }
    if (line.startsWith('Total PSS by OOM adjustment:')) { section = 'oom'; continue; }
    if (line.startsWith('Total PSS by category:')) { section = 'cat'; continue; }
    if (line.startsWith('Total RAM:') || line.startsWith('Lost RAM:')) { section = 'summary'; continue; }

    if (section === 'proc') {
      // Example: "    412,520K: com.instagram.android (pid 12345 / activities)"
      const m = line.match(/^\s*([\d,]+)K:\s+([^\s(]+)(?:\s*\(([^)]*)\))?/);
      if (m) {
        const kb = parseInt(m[1].replace(/,/g, ''), 10);
        const procName = m[2].trim();
        const detail = (m[3] || '').trim();
        const pidMatch = detail.match(/pid\s+(\d+)/i);
        const basePkg = procName.split(':')[0];
        const isUserApp = userPkgSet.has(basePkg);
        const isForeground = Boolean(foregroundPkg && basePkg === foregroundPkg);
        const isProtected = !isUserApp || isForeground || /systemui|launcher|inputmethod|keyboard|adb|scrcpy/i.test(basePkg);
        processes.push({
          name: procName,
          package: basePkg,
          pid: pidMatch ? parseInt(pidMatch[1], 10) : null,
          mb: Math.round(kb / 1024),
          kb,
          detail,
          isUserApp,
          isForeground,
          canKill: isUserApp && !isProtected
        });
      }
    } else if (section === 'oom') {
      // Top-level OOM group line has 4 spaces, e.g. "  1,420,100K: Native"
      const m = line.match(/^\s{1,4}([\d,]+)K:\s+([A-Za-z][^(:]+)$/);
      if (m) {
        const kb = parseInt(m[1].replace(/,/g, ''), 10);
        currentOomGroup = { label: m[2].trim(), mb: Math.round(kb / 1024) };
        oomSummary.push(currentOomGroup);
      }
    }
  }

  // Merge multi-process entries by base package only for summary stats, keep detailed list sorted
  processes.sort((a, b) => b.kb - a.kb);
  const userRamMb = processes.filter(p => p.isUserApp).reduce((s, p) => s + p.mb, 0);
  const systemRamMb = processes.filter(p => !p.isUserApp).reduce((s, p) => s + p.mb, 0);

  return {
    topProcesses: processes.slice(0, 40),
    oomSummary: oomSummary.filter(o => o.mb > 0).slice(0, 10),
    userRamMb,
    systemRamMb
  };
}

async function getForegroundPackage(serial) {
  const raw = await adb('shell dumpsys window displays', 8000, serial)
    .catch(() => adb('shell dumpsys activity activities', 8000, serial))
    .catch(() => '');
  const m = raw.match(/mCurrentFocus=Window\{[^\}]*\s([a-zA-Z0-9._]+)\//)
    || raw.match(/mResumedActivity:.*?\s([a-zA-Z0-9._]+)\//)
    || raw.match(/topResumedActivity=.*?\s([a-zA-Z0-9._]+)\//);
  return m ? m[1] : null;
}

app.get('/api/ram/analyze', async (req, res) => {
  const serial = req.query.serial || null;
  if (!serial) return res.status(400).json({ error: 'No device selected' });
  try {
    const [meminfoRaw, dumpsysRaw, userPkgsRaw, foregroundPkg] = await Promise.all([
      adb('shell cat /proc/meminfo', 10000, serial),
      adb('shell dumpsys meminfo', 25000, serial),
      adb('shell pm list packages -3', 12000, serial).catch(() => ''),
      getForegroundPackage(serial)
    ]);

    const userPkgSet = new Set(
      userPkgsRaw.split(/\r?\n/)
        .map(l => l.replace(/^package:/, '').trim())
        .filter(Boolean)
    );

    const memory = parseProcMeminfo(meminfoRaw);
    const parsed = parseDumpsysMeminfo(dumpsysRaw, userPkgSet, foregroundPkg);
    res.json({
      success: true,
      serial,
      foregroundPkg,
      memory,
      ...parsed
    });
  } catch (e) {
    res.status(503).json({ success: false, error: e.toString() });
  }
});

app.post('/api/ram/clean', async (req, res) => {
  const serial = req.body.serial || req.query.serial || null;
  const mode = req.body.mode === 'deep' ? 'deep' : 'smart';
  const explicitPackages = Array.isArray(req.body.packages) ? req.body.packages : null;
  if (!serial) return res.status(400).json({ success: false, error: 'No device selected' });

  try {
    const beforeRaw = await adb('shell cat /proc/meminfo', 10000, serial);
    const before = parseProcMeminfo(beforeRaw);
    const stoppedApps = [];

    // Step 1: Safe background process cleanup (all modes)
    await adb('shell am kill-all', 12000, serial).catch(() => {});

    // Step 2: Deep mode or explicit package list -> force-stop heavy non-foreground user apps
    if (mode === 'deep' || (explicitPackages && explicitPackages.length > 0)) {
      let targets = explicitPackages;
      if (!targets) {
        const [dumpsysRaw, userPkgsRaw, foregroundPkg] = await Promise.all([
          adb('shell dumpsys meminfo', 25000, serial).catch(() => ''),
          adb('shell pm list packages -3', 12000, serial).catch(() => ''),
          getForegroundPackage(serial)
        ]);
        const userPkgSet = new Set(userPkgsRaw.split(/\r?\n/).map(l => l.replace(/^package:/, '').trim()).filter(Boolean));
        const parsed = parseDumpsysMeminfo(dumpsysRaw, userPkgSet, foregroundPkg);
        const uniquePkgs = new Set();
        parsed.topProcesses.forEach(p => {
          if (p.canKill && p.mb >= 20) uniquePkgs.add(p.package);
        });
        targets = [...uniquePkgs];
      }

      for (const pkg of targets) {
        if (!/^[a-zA-Z0-9._-]+$/.test(pkg)) continue;
        try {
          await adb(`shell am force-stop ${pkg}`, 8000, serial);
          stoppedApps.push(pkg);
        } catch {}
      }
    }

    // Step 3: Trim app caches (non-root safe)
    await adb('shell pm trim-caches 1024M', 15000, serial).catch(() => {});
    await sleep(1200);

    const afterRaw = await adb('shell cat /proc/meminfo', 10000, serial);
    const after = parseProcMeminfo(afterRaw);
    const freedMb = Math.max(0, after.availableMb - before.availableMb);

    res.json({
      success: true,
      mode,
      before,
      after,
      freedMb,
      stoppedApps,
      stoppedCount: stoppedApps.length,
      message: freedMb > 0
        ? `RAM dibersihkan: +${freedMb} MB tersedia (${stoppedApps.length} app dihentikan)`
        : `Background cache dibersihkan (${stoppedApps.length} app dihentikan; tersedia ${after.availableMb} MB)`
    });
  } catch (e) {
    res.status(503).json({ success: false, error: e.toString() });
  }
});

app.post('/api/action/clean-ram', async (req, res) => {
  const serial = req.body.serial || null;
  try {
    const beforeRaw = await adb('shell cat /proc/meminfo', 10000, serial).catch(() => '');
    const before = beforeRaw ? parseProcMeminfo(beforeRaw) : null;
    await adb('shell am kill-all', 10000, serial);
    await adb('shell pm trim-caches 1024M', 12000, serial).catch(() => {});
    await sleep(900);
    const afterRaw = await adb('shell cat /proc/meminfo', 10000, serial).catch(() => '');
    const after = afterRaw ? parseProcMeminfo(afterRaw) : null;
    const freedMb = (before && after) ? Math.max(0, after.availableMb - before.availableMb) : 0;
    res.json({
      success: true,
      freedMb,
      message: freedMb > 0
        ? `RAM dibersihkan: +${freedMb} MB bebas (tersedia ${after.availableMb} MB)`
        : 'Background apps & cache dibersihkan (buka tab RAM Cleaner untuk Deep Clean)'
    });
  } catch (e) { res.status(503).json({ error: e.toString() }); }
});

app.post('/api/action/dev-options', async (req, res) => {
  const serial = req.body.serial || null;
  try {
    await adb('shell am start -a android.settings.APPLICATION_DEVELOPMENT_SETTINGS', 10000, serial);
    res.json({ success: true, message: 'Developer Options opened' });
  } catch (e) { res.status(503).json({ error: e.toString() }); }
});

app.post('/api/action/min-brightness', async (req, res) => {
  const serial = req.body.serial || null;
  try {
    await adb('shell settings put system screen_brightness 2', 10000, serial);
    res.json({ success: true, message: 'Brightness minimized' });
  } catch (e) { res.status(503).json({ error: e.toString() }); }
});

app.post('/api/action/max-brightness', async (req, res) => {
  const serial = req.body.serial || null;
  try {
    await adb('shell settings put system screen_brightness 255', 10000, serial);
    res.json({ success: true, message: 'Brightness maximized' });
  } catch (e) { res.status(503).json({ error: e.toString() }); }
});

app.post('/api/action/reboot', async (req, res) => {
  const { mode } = req.body;
  const serial = req.body.serial || req.query.serial || null;
  if (!['normal', 'recovery', 'bootloader', 'fastboot', 'sideload'].includes(mode)) return res.status(400).json({ error: 'Invalid reboot mode' });
  try {
    if (mode === 'normal') await adb('reboot', 10000, serial);
    else await adb(`reboot ${mode}`, 10000, serial);
    res.json({ success: true });
  } catch (e) { res.status(503).json({ error: e.toString() }); }
});

app.post('/api/action/keyevent', async (req, res) => {
  const { key } = req.body;
  const serial = req.body.serial || req.query.serial || null;
  if (!KEYCODE.test(String(key))) return res.status(400).json({ error: 'Invalid key' });
  try { await adb(`shell input keyevent ${key}`, 10000, serial); res.json({ success: true }); }
  catch (e) { res.status(503).json({ error: e.toString() }); }
});

app.post('/api/action/text', async (req, res) => {
  const { text } = req.body;
  const serial = req.body.serial || req.query.serial || null;
  if (!text) return res.status(400).json({ error: 'Text is empty' });
  try {
    await adb(`shell input text ${shQuote(String(text).replace(/ /g, '%s'))}`, 10000, serial);
    res.json({ success: true });
  } catch (e) { res.status(503).json({ error: e.toString() }); }
});

// ── Screen Record ─────────────────────────────────────────────────────────────
let recordProcess = null;
app.post('/api/action/record/start', async (req, res) => {
  if (recordProcess) return res.json({ success: false, message: 'Already recording' });
  const serial = req.body.serial || req.query.serial || null;
  const ts = Date.now();
  const remote = `/sdcard/scrcpyhub_rec_${ts}.mp4`;
  try {
    const spawnArgs = adbArgv(['shell', 'screenrecord', '--bit-rate', '4M', remote], serial);
    recordProcess = { ts, remote, serial, proc: spawn(ADB, spawnArgs) };
    res.json({ success: true, remote });
  } catch (e) { res.status(503).json({ error: e.toString() }); }
});

app.post('/api/action/record/stop', async (req, res) => {
  if (!recordProcess) return res.json({ success: false, message: 'Not recording' });
  const { ts, remote, serial } = recordProcess;
  const targetSerial = serial || req.body.serial || null;
  // Gracefully send SIGINT inside Android so MP4 moov atom finalizes cleanly
  await adb('shell pkill -2 screenrecord', 6000, targetSerial).catch(() => {});
  try { recordProcess.proc.kill(); } catch {}
  recordProcess = null;
  await sleep(1800);
  try {
    const local = path.join(os.homedir(), 'Desktop', `recording_${ts}.mp4`);
    await adb(['pull', remote, local], 300000, targetSerial);
    await adb(`shell rm "${remote}"`, 10000, targetSerial).catch(() => {});
    res.json({ success: true, path: local });
  } catch (e) { res.status(503).json({ error: e.toString() }); }
});

app.get('/api/action/record/status', (req, res) => {
  res.json({ recording: recordProcess !== null, since: recordProcess ? recordProcess.ts : null });
});

// ── Open Folder in Windows Explorer ──────────────────────────────────────────
app.post('/api/open-folder', (req, res) => {
  const { filePath } = req.body;
  const target = typeof filePath === 'string' ? filePath.replace(/^%USERPROFILE%/i, os.homedir()) : '';
  if (!path.isAbsolute(target) || target.includes('"')) return res.status(400).json({ error: 'No path' });
  // Open folder and select the file (explorer.exe runs directly, never through cmd.exe)
  // explorer.exe exits with 1 even on success, so pick the form up front instead of retrying
  if (fs.existsSync(target) && fs.statSync(target).isFile()) execFile('explorer.exe', [`/select,"${target}"`], { windowsVerbatimArguments: true }, () => {});
  else execFile('explorer.exe', [fs.existsSync(target) ? target : path.dirname(target)], () => {});
  res.json({ success: true });
});

// ── Fix Center ────────────────────────────────────────────────────────────────
const runAdb = adb;
app.post('/api/fix/:name', async (req, res) => {
  const serial = req.body.serial || req.query.serial || null;
  const adb = (args) => runAdb(args, 10000, serial);
  
  const fixes = {
    // ── Screen & Display
    'safe-mode':           async () => { await adb('shell settings put global safe_boot_disallowed 1'); },
    'lid-sensor':          async () => { await adb('shell settings put global lid_behavior 0'); await adb('shell input keyevent KEYCODE_WAKEUP'); },
    'screen-always-on':    async () => { await adb('shell svc power stayon usb'); await adb('shell settings put system screen_off_timeout 2147483647'); },
    'wakeup':              async () => { await adb('shell input keyevent KEYCODE_WAKEUP'); },
    'reset-display':       async () => { await adb('shell settings put system screen_brightness 128'); await adb('shell settings put system screen_off_timeout 60000'); await adb('shell svc power stayon false'); },
    // NOTE: 'reset-lid' is intentionally REMOVED — it causes blank screen on Sony devices with stuck volume button!
    'dismiss-keyguard':    async () => { await adb('shell wm dismiss-keyguard'); },
    'auto-rotate-on':      async () => { await adb('shell settings put system accelerometer_rotation 1'); },
    'auto-rotate-off':     async () => { await adb('shell settings put system accelerometer_rotation 0'); },
    'auto-brightness-on':  async () => { await adb('shell settings put system screen_brightness_mode 1'); },
    'auto-brightness-off': async () => { await adb('shell settings put system screen_brightness_mode 0'); },
    'dark-mode-on':        async () => { await adb('shell cmd uimode night yes'); },
    'dark-mode-off':       async () => { await adb('shell cmd uimode night no'); },
    'immersive-on':        async () => { await adb('shell settings put global policy_control immersive.full=*'); },
    'immersive-off':       async () => { await adb('shell settings put global policy_control null*'); },
    'font-small':          async () => { await adb('shell settings put system font_scale 0.85'); },
    'font-normal':         async () => { await adb('shell settings put system font_scale 1.0'); },
    'font-large':          async () => { await adb('shell settings put system font_scale 1.15'); },
    'font-huge':           async () => { await adb('shell settings put system font_scale 1.3'); },
    // ── Sensor & Input
    'show-touches-on':     async () => { await adb('shell settings put system show_touches 1'); },
    'show-touches-off':    async () => { await adb('shell settings put system show_touches 0'); },
    'haptic-on':           async () => { await adb('shell settings put system haptic_feedback_enabled 1'); },
    'haptic-off':          async () => { await adb('shell settings put system haptic_feedback_enabled 0'); },
    'pointer-location-on': async () => { await adb('shell settings put system pointer_location 1'); },
    'pointer-location-off':async () => { await adb('shell settings put system pointer_location 0'); },
    'gps-on':              async () => { await adb('shell settings put secure location_mode 3'); },
    'gps-off':             async () => { await adb('shell settings put secure location_mode 0'); },
    // ── Performance & Developer
    'animation-off':       async () => { await adb('shell settings put global window_animation_scale 0'); await adb('shell settings put global transition_animation_scale 0'); await adb('shell settings put global animator_duration_scale 0'); },
    'animation-on':        async () => { await adb('shell settings put global window_animation_scale 1'); await adb('shell settings put global transition_animation_scale 1'); await adb('shell settings put global animator_duration_scale 1'); },
    'animation-fast':      async () => { await adb('shell settings put global window_animation_scale 0.5'); await adb('shell settings put global transition_animation_scale 0.5'); await adb('shell settings put global animator_duration_scale 0.5'); },
    'battery-saver-on':    async () => { await adb('shell settings put global low_power 1'); },
    'battery-saver-off':   async () => { await adb('shell settings put global low_power 0'); },
    'usb-debug-off':       async () => { await adb('shell settings put global adb_enabled 0'); },
    // ── Apps & System
    'kill-bg-apps':        async () => { await adb('shell am kill-all'); },
    'clear-notifications': async () => { await adb('shell service call notification 1'); },
    'force-gc':            async () => { await adb('shell am send-trim-memory all COMPLETE'); },
    // ── Connectivity
    'enable-wifi':         async () => { await adb('shell svc wifi enable'); },
    'disable-wifi':        async () => { await adb('shell svc wifi disable'); },
    'enable-bluetooth':    async () => { await adb('shell svc bluetooth enable'); },
    'disable-bluetooth':   async () => { await adb('shell svc bluetooth disable'); },
    'enable-data':         async () => { await adb('shell svc data enable'); },
    'disable-data':        async () => { await adb('shell svc data disable'); },
    'enable-nfc':          async () => { await adb('shell svc nfc enable'); },
    'disable-nfc':         async () => { await adb('shell svc nfc disable'); },
    'airplane-on':         async () => { await adb('shell settings put global airplane_mode_on 1'); await adb('shell am broadcast -a android.intent.action.AIRPLANE_MODE --ez state true'); },
    'airplane-off':        async () => { await adb('shell settings put global airplane_mode_on 0'); await adb('shell am broadcast -a android.intent.action.AIRPLANE_MODE --ez state false'); },
    // ── Hotspot / Tethering
    'hotspot-on':          async () => { 
      try { await adb('shell cmd wifi start-softap'); } 
      catch { await adb('shell service call wifi 38 i32 1'); } // fallback API
    },
    'hotspot-off':         async () => { 
      try { await adb('shell cmd wifi stop-softap'); } 
      catch { await adb('shell service call wifi 38 i32 0'); } // fallback API
    },
  };
  const fix = fixes[req.params.name];
  if (!fix) return res.status(404).json({ error: `Fix '${req.params.name}' not found` });
  try { await fix(); res.json({ success: true }); }
  catch (e) { res.status(503).json({ error: e.toString() }); }
});

// ── App Manager ───────────────────────────────────────────────────────────────
app.get('/api/apps', async (req, res) => {
  const { type, serial } = req.query;
  try {
    const flag = type === 'system' ? '-s' : type === 'user' ? '-3' : '';
    const raw = await adb(`shell pm list packages ${flag} -f`, 15000, serial);
    const apps = raw.split('\n').filter(l => l.startsWith('package:')).map(line => {
      const match = line.match(/package:(.+)=(.+)/);
      if (!match) return null;
      return { apk: match[1], package: match[2].trim() };
    }).filter(Boolean).sort((a,b) => a.package.localeCompare(b.package));
    res.json({ apps });
  } catch (e) { res.status(503).json({ error: 'Device not connected', apps: [] }); }
});

app.post('/api/apps/:pkg/uninstall', async (req, res) => {
  const serial = req.body.serial || req.query.serial || null;
  if (!PACKAGE.test(req.params.pkg)) return res.status(400).json({ error: 'Invalid package name' });
  try { await adb(['uninstall', req.params.pkg], 20000, serial); res.json({ success: true }); }
  catch (e) { res.status(503).json({ error: e.toString() }); }
});

app.post('/api/apps/:pkg/force-stop', async (req, res) => {
  const serial = req.body.serial || req.query.serial || null;
  if (!PACKAGE.test(req.params.pkg)) return res.status(400).json({ error: 'Invalid package name' });
  try { await adb(`shell am force-stop ${req.params.pkg}`, 10000, serial); res.json({ success: true }); }
  catch (e) { res.status(503).json({ error: e.toString() }); }
});

app.post('/api/apps/:pkg/clear', async (req, res) => {
  const serial = req.body.serial || req.query.serial || null;
  if (!PACKAGE.test(req.params.pkg)) return res.status(400).json({ error: 'Invalid package name' });
  try { await adb(`shell pm clear ${req.params.pkg}`, 10000, serial); res.json({ success: true }); }
  catch (e) { res.status(503).json({ error: e.toString() }); }
});

app.post('/api/apps/install', async (req, res) => {
  const { apkPath, serial } = req.body;
  if (typeof apkPath !== 'string' || !apkPath) return res.status(400).json({ error: 'Path APK kosong' });
  try { const result = await adb(['install', '-r', apkPath], 300000, serial); res.json({ success: true, result }); }
  catch (e) { res.status(503).json({ error: e.toString() }); }
});

// Browser-compatible raw binary APK upload & install (works in Chrome/Edge without Electron file.path)
app.post('/api/apps/install-upload', (req, res) => {
  const serial = req.headers['x-serial'] ? String(req.headers['x-serial']) : null;
  const origName = path.basename(String(req.headers['x-filename'] || 'upload.apk')).replace(/[^a-zA-Z0-9._-]/g, '_');
  const tmpApk = path.join(os.tmpdir(), `scrcpyhub_${Date.now()}_${origName}`);
  const out = fs.createWriteStream(tmpApk);

  req.pipe(out);
  out.on('finish', async () => {
    try {
      const result = await adb(['install', '-r', tmpApk], 300000, serial);
      try { fs.unlinkSync(tmpApk); } catch {}
      const ok = /success/i.test(result);
      if (!ok) return res.status(400).json({ success: false, error: result || 'APK install gagal' });
      res.json({ success: true, result });
    } catch (e) {
      try { fs.unlinkSync(tmpApk); } catch {}
      res.status(503).json({ success: false, error: e.toString() });
    }
  });
  out.on('error', (err) => {
    try { fs.unlinkSync(tmpApk); } catch {}
    res.status(500).json({ success: false, error: err.message });
  });
});

// ── File Manager ──────────────────────────────────────────────────────────────
app.get('/api/files', async (req, res) => {
  const dir = String(req.query.path || '/sdcard').replace(/\/+/g, '/');
  const lsDir = dir.endsWith('/') ? dir : `${dir}/`;
  const serial = req.query.serial || null;
  try {
    const raw = await adb(`shell ls -la ${shQuote(lsDir)}`, 15000, serial);
    // symlinked folders (like /sdcard) open like folders
    const entries = parseFileList(raw).map(e => ({ ...e, isDir: e.isDir || e.isLink }));
    res.json({ path: dir, entries });
  } catch (e) { res.status(503).json({ error: e.toString(), entries: [] }); }
});

app.post('/api/files/pull', async (req, res) => {
  const { remotePath, serial } = req.body;
  if (typeof remotePath !== 'string' || !remotePath) return res.status(400).json({ error: 'No path' });
  const { base, name, ext } = path.posix.parse(remotePath);
  let localPath = path.join(os.homedir(), 'Desktop', base);
  if (fs.existsSync(localPath)) localPath = path.join(os.homedir(), 'Desktop', `${name}_${Date.now()}${ext}`); // keep the existing file
  try { await adb(['pull', remotePath, localPath], 600000, serial); res.json({ success: true, path: localPath }); }
  catch (e) { res.status(503).json({ error: e.toString() }); }
});

app.delete('/api/files/delete', async (req, res) => {
  const { remotePath, serial } = req.body;
  if (typeof remotePath !== 'string' || !remotePath) return res.status(400).json({ error: 'No path' });
  try { await adb(`shell rm -rf ${shQuote(remotePath)}`, 10000, serial); res.json({ success: true }); }
  catch (e) { res.status(503).json({ error: e.toString() }); }
});

// ── File Preview & Cached Thumbnail Engine (Images, Videos, Audio, Text, PDF) ──
const PREVIEW_CACHE_DIR = path.join(os.tmpdir(), 'scrcpyhub_preview_cache');
const THUMB_CACHE_DIR = path.join(os.tmpdir(), 'scrcpyhub_thumb_cache');
try { fs.mkdirSync(PREVIEW_CACHE_DIR, { recursive: true }); } catch {}
try { fs.mkdirSync(THUMB_CACHE_DIR, { recursive: true }); } catch {}

const PREVIEW_MIME = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.webp': 'image/webp', '.gif': 'image/gif', '.bmp': 'image/bmp', '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.mkv': 'video/x-matroska', '.3gp': 'video/3gpp',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.flac': 'audio/flac',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8', '.log': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.xml': 'text/plain; charset=utf-8', '.prop': 'text/plain; charset=utf-8',
  '.sh': 'text/plain; charset=utf-8', '.js': 'text/plain; charset=utf-8', '.css': 'text/plain; charset=utf-8', '.html': 'text/plain; charset=utf-8'
};

function adbPullFileDirect(remotePath, localPath, serial, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const args = adbArgv(['pull', remotePath, localPath], serial);
    const p = spawn(ADB, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let err = '';
    let done = false;
    const timer = setTimeout(() => { if (!done) { done = true; try { p.kill(); } catch {} reject(new Error('ADB pull timeout')); } }, timeoutMs);
    p.stderr.on('data', d => { err += d.toString(); });
    p.on('exit', code => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (code === 0 && fs.existsSync(localPath)) resolve(localPath);
      else reject(new Error(err.trim() || `adb pull failed (${code})`));
    });
    p.on('error', e => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      reject(e);
    });
  });
}

function pruneCacheDir(dir, maxFiles = 80) {
  try {
    const items = fs.readdirSync(dir).map(name => {
      const full = path.join(dir, name);
      try { return { full, mtime: fs.statSync(full).mtimeMs }; } catch { return null; }
    }).filter(Boolean).sort((a, b) => b.mtime - a.mtime);
    for (let i = maxFiles; i < items.length; i++) {
      try { fs.unlinkSync(items[i].full); } catch {}
    }
  } catch {}
}

// Concurrency limiter (max 3 parallel ADB thumbnail pulls so large DCIM folders stay snappy!)
let thumbActive = 0;
const thumbQueue = [];
function runThumbJob(fn) {
  return new Promise((resolve, reject) => {
    const execNext = () => {
      thumbActive++;
      Promise.resolve().then(fn).then(resolve, reject).finally(() => {
        thumbActive--;
        if (thumbQueue.length) thumbQueue.shift()();
      });
    };
    if (thumbActive < 3) execNext();
    else thumbQueue.push(execNext);
  });
}

app.get('/api/files/preview', async (req, res) => {
  const remotePath = req.query.path;
  const serial = req.query.serial || null;
  const sizeHint = req.query.size || '';
  if (typeof remotePath !== 'string' || !remotePath) return res.status(400).json({ error: 'Missing path' });

  const ext = path.posix.extname(remotePath).toLowerCase().replace(/[^.\w]/g, '');
  const mime = PREVIEW_MIME[ext] || 'application/octet-stream';
  const key = crypto.createHash('md5').update(`${serial || ''}:${remotePath}:${sizeHint}`).digest('hex');
  const cachedFile = path.join(PREVIEW_CACHE_DIR, `${key}${ext || '.bin'}`);

  try {
    if (!fs.existsSync(cachedFile)) {
      await adbPullFileDirect(remotePath, cachedFile, serial, 45000);
      pruneCacheDir(PREVIEW_CACHE_DIR, 45);
    }
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'private, max-age=300');
    // a phone file (svg, html) must never run script on the hub's own address
    res.setHeader('Content-Security-Policy', 'sandbox');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(cachedFile);
  } catch (e) {
    res.status(503).json({ error: e.message || String(e) });
  }
});

app.get('/api/files/thumb', async (req, res) => {
  const remotePath = req.query.path;
  const serial = req.query.serial || null;
  const sizeHint = req.query.size || '';
  if (typeof remotePath !== 'string' || !remotePath) return res.status(400).end();

  const ext = path.extname(remotePath).toLowerCase();
  const isImage = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp'].includes(ext);
  const isVideo = ['.mp4', '.webm', '.mov', '.mkv', '.3gp'].includes(ext);
  if (!isImage && !isVideo) return res.status(415).end();

  const key = crypto.createHash('md5').update(`${serial || ''}:${remotePath}:${sizeHint}`).digest('hex');
  const thumbFile = path.join(THUMB_CACHE_DIR, `${key}.jpg`);

  if (fs.existsSync(thumbFile)) {
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.sendFile(thumbFile);
  }

  try {
    await runThumbJob(async () => {
      if (fs.existsSync(thumbFile)) return;
      const tmpSrc = path.join(PREVIEW_CACHE_DIR, `${key}${ext}`);
      if (!fs.existsSync(tmpSrc)) {
        await adbPullFileDirect(remotePath, tmpSrc, serial, 30000);
      }
      const ff = resolveFfmpegPath();
      await new Promise((resolve, reject) => {
        const ffArgs = isVideo
          ? ['-hide_banner', '-loglevel', 'error', '-ss', '00:00:00.5', '-i', tmpSrc, '-frames:v', '1', '-vf', 'scale=280:-2:force_original_aspect_ratio=decrease', '-q:v', '5', '-y', thumbFile]
          : ['-hide_banner', '-loglevel', 'error', '-i', tmpSrc, '-frames:v', '1', '-vf', 'scale=280:-2:force_original_aspect_ratio=decrease', '-q:v', '5', '-y', thumbFile];
        const p = spawn(ff, ffArgs, { stdio: ['ignore', 'ignore', 'pipe'] });
        const timer = setTimeout(() => { try { p.kill(); } catch {} reject(new Error('thumb timeout')); }, 10000);
        p.on('exit', code => {
          clearTimeout(timer);
          if (code === 0 && fs.existsSync(thumbFile)) resolve();
          else if (isImage && fs.existsSync(tmpSrc)) {
            // Fallback to serving source image directly if ffmpeg failed on exotic format
            try { fs.copyFileSync(tmpSrc, thumbFile); resolve(); } catch (e) { reject(e); }
          } else reject(new Error(`ffmpeg thumb failed (${code})`));
        });
        p.on('error', e => { clearTimeout(timer); reject(e); });
      });
      pruneCacheDir(THUMB_CACHE_DIR, 200);
      pruneCacheDir(PREVIEW_CACHE_DIR, 45);
    });
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.sendFile(thumbFile);
  } catch {
    res.status(404).end();
  }
});

// ── Wireless ADB & Smart Connect ──────────────────────────────────────────────
app.post('/api/wireless/enable', async (req, res) => {
  const serial = req.body.serial || req.query.serial || null;
  try {
    await adb('tcpip 5555', 10000, serial);
    await sleep(1200);
    const ip = await getDeviceWifiIp(serial);
    res.json({ success: true, ip, port: 5555 });
  } catch (e) { res.status(503).json({ error: e.toString() }); }
});

// 1-Click USB -> Wi-Fi Auto-Switch (tcpip 5555 + detect IP + auto adb connect + save)
app.post('/api/wireless/auto-switch', async (req, res) => {
  try {
    const all = await listAdbDevicesDetailed();
    const readyUsb = all.filter(d => d.state === 'device' && d.type === 'usb');
    const targetSerial = req.body.serial || (readyUsb[0] && readyUsb[0].serial);
    if (!targetSerial) {
      return res.status(400).json({ error: 'Tidak ada perangkat USB yang terhubung. Colokkan kabel USB dulu atau gunakan mode Pairing Tanpa Kabel.' });
    }
    const targetDev = all.find(d => d.serial === targetSerial);
    const ip = await getDeviceWifiIp(targetSerial);
    if (!ip) {
      return res.status(400).json({ error: 'IP Wi-Fi HP tidak terdeteksi. Pastikan HP sudah terhubung ke jaringan Wi-Fi yang sama dengan PC.' });
    }
    await adb('tcpip 5555', 10000, targetSerial);
    await sleep(1800);
    const connectOut = await adb(['connect', `${ip}:5555`], 15000);
    const ok = connectOut.toLowerCase().includes('connected');
    if (ok) {
      upsertSavedDevice({ ip, port: 5555, model: targetDev?.model || 'Android Device', method: 'usb-switch' });
    }
    res.json({
      success: ok,
      ip,
      port: 5555,
      serial: `${ip}:5555`,
      model: targetDev?.model || 'Android Device',
      result: connectOut
    });
  } catch (e) { res.status(503).json({ error: e.toString() }); }
});

// Auto-discover Wireless Debugging devices via ADB mDNS (Android 11+)
app.get('/api/wireless/discover', async (req, res) => {
  try {
    const found = await discoverMdnsServices();
    res.json({ success: true, ...found });
  } catch (e) { res.status(503).json({ success: false, pairing: [], connect: [], error: e.toString() }); }
});

// Android 11+ Wireless Debugging Pairing (no USB required!)
app.post('/api/wireless/pair', async (req, res) => {
  try {
    let { address, ip, port, code } = req.body || {};
    if (address && address.includes(':')) {
      const [h, p] = address.trim().split(':');
      ip = ip || h;
      port = port || p;
    }
    const cleanIp = String(ip || '').trim();
    const cleanPort = String(port || '').trim();
    const cleanCode = String(code || '').replace(/\s+/g, '').trim();
    if (!/^\d+\.\d+\.\d+\.\d+$/.test(cleanIp) || !/^\d+$/.test(cleanPort)) {
      return res.status(400).json({ error: 'Format IP:Port pairing tidak valid (contoh: 192.168.1.14:37429).' });
    }
    if (!/^\d{6}$/.test(cleanCode)) {
      return res.status(400).json({ error: 'Kode pairing harus 6 digit angka dari menu Wireless Debugging HP.' });
    }

    const pairOut = await adb(['pair', `${cleanIp}:${cleanPort}`, cleanCode], 20000);
    const paired = pairOut.toLowerCase().includes('successfully paired');
    if (!paired) {
      return res.status(400).json({ success: false, error: pairOut || 'Pairing gagal. Pastikan kode 6 digit & port pairing masih aktif.' });
    }

    // Try to auto-discover the connect port for the same IP via mDNS
    await sleep(1000);
    let autoConnected = false;
    let connectAddress = null;
    let connectOut = '';
    const mdns = await discoverMdnsServices();
    const match = mdns.connect.find(s => s.ip === cleanIp);
    if (match) {
      connectOut = await adb(['connect', match.address], 15000).catch(e => String(e));
      autoConnected = connectOut.toLowerCase().includes('connected');
      if (autoConnected) {
        connectAddress = match.address;
        const devs = await listAdbDevicesDetailed().catch(() => []);
        const d = devs.find(x => x.serial === match.address);
        upsertSavedDevice({ ip: match.ip, port: match.port, model: d?.model || 'Android Device', method: 'pairing' });
      }
    }

    res.json({
      success: true,
      paired: true,
      autoConnected,
      connectAddress,
      pairResult: pairOut,
      connectResult: connectOut
    });
  } catch (e) { res.status(503).json({ success: false, error: e.toString() }); }
});

app.post('/api/wireless/connect', async (req, res) => {
  try {
    let { address, ip, port } = req.body || {};
    if (address) {
      const trimmed = String(address).trim();
      if (trimmed.includes(':')) {
        const [h, p] = trimmed.split(':');
        ip = h; port = p;
      } else {
        ip = trimmed; port = port || 5555;
      }
    }
    const cleanIp = String(ip || '').trim();
    const cleanPort = Number(port) || 5555;
    if (!cleanIp) return res.status(400).json({ success: false, error: 'Masukkan IP address perangkat.' });
    if (!HOST.test(cleanIp) || !Number.isInteger(cleanPort) || cleanPort < 1 || cleanPort > 65535) return res.status(400).json({ success: false, error: 'IP atau port tidak valid.' });

    const target = `${cleanIp}:${cleanPort}`;
    const result = await adb(['connect', target], 15000);
    const ok = result.toLowerCase().includes('connected');
    if (ok) {
      const devs = await listAdbDevicesDetailed().catch(() => []);
      const found = devs.find(d => d.serial === target);
      upsertSavedDevice({ ip: cleanIp, port: cleanPort, model: found?.model || 'Android Device', method: 'manual' });
    }
    res.json({ success: ok, serial: target, result });
  } catch (e) { res.status(503).json({ success: false, error: e.toString() }); }
});

app.post('/api/wireless/disconnect', async (req, res) => {
  const { serial, ip, port } = req.body || {};
  try {
    const target = serial || (ip ? `${ip}:${port || 5555}` : '');
    if (target && !SERIAL.test(target)) return res.status(400).json({ error: 'Invalid IP or port' });
    const r = target ? await adb(['disconnect', target], 10000) : await adb('disconnect', 10000);
    res.json({ success: true, result: r });
  } catch (e) { res.status(503).json({ error: e.toString() }); }
});

app.get('/api/wireless/saved', (req, res) => {
  res.json({ devices: loadSavedDevices() });
});

app.delete('/api/wireless/saved/:address', (req, res) => {
  const addr = decodeURIComponent(req.params.address);
  saveSavedDevices(loadSavedDevices().filter(d => d.address !== addr));
  res.json({ success: true });
});

app.post('/api/adb/restart', async (req, res) => {
  try {
    await adb('kill-server', 8000).catch(() => {});
    await sleep(600);
    await adb('start-server', 10000);
    const allDevices = await listAdbDevicesDetailed().catch(() => []);
    res.json({ success: true, devices: allDevices.filter(d => d.state === 'device'), allDevices });
  } catch (e) { res.status(503).json({ success: false, error: e.toString() }); }
});

app.post('/api/adb/kill', async (req, res) => {
  try {
    await adb('kill-server', 8000);
    res.json({ success: true });
  } catch (e) { res.status(503).json({ success: false, error: e.toString() }); }
});

// ── Scrcpy ────────────────────────────────────────────────────────────────────
let scrcpyProcess = null;
let ffmpegWebcamProcess = null;
let ffmpegVcamProcess = null;
let vcamBridgeProcess = null;

let webcamPipeServer = null;
function killAllWebcamSubprocesses() {
  if (webcamPipeServer) { try { webcamPipeServer.close(); } catch {} webcamPipeServer = null; }
  if (scrcpyProcess) { try { scrcpyProcess.kill(); } catch {} scrcpyProcess = null; }
  if (ffmpegWebcamProcess) { try { ffmpegWebcamProcess.kill(); } catch {} ffmpegWebcamProcess = null; }
  if (ffmpegVcamProcess) { try { ffmpegVcamProcess.kill(); } catch {} ffmpegVcamProcess = null; }
  if (vcamBridgeProcess) { try { vcamBridgeProcess.kill(); } catch {} vcamBridgeProcess = null; }
}

function buildWebcamFilterChain(opts) {
  const filters = [];
  if (opts.flipHorizontal || opts.flipH) filters.push('hflip');
  if (opts.flipVertical || opts.flipV) filters.push('vflip');
  const z = Number(opts.zoom || 1.0);
  if (z > 1.01) {
    filters.push(`scale=iw*${z}:ih*${z}`);
    filters.push(`crop=iw/${z}:ih/${z}`);
  }
  return filters;
}

app.post('/api/scrcpy/start', async (req, res) => {
  if (global.stopWebcamStream) {
    global.stopWebcamStream();
    global.stopWebcamStream = null;
  }
  killAllWebcamSubprocesses();
  
  const opts = req.body;
  const args = [];
  
  // Base config (skip for camera mode since it uses different sizing args)
  if (opts.maxSize && opts.videoSource !== 'camera') args.push('--max-size', opts.maxSize);
  if (opts.bitrate) args.push('--video-bit-rate', opts.bitrate + 'M');
  if (opts.maxFps && opts.videoSource !== 'camera') args.push('--max-fps', opts.maxFps);
  if (['0','90','180','270'][opts.rotation]) args.push('--orientation', ['0','90','180','270'][opts.rotation]);

  
  if (opts.videoSource === 'camera') {
    // ── WEBCAM MODE: scrcpy reads camera → pipes MKV to ffmpeg → MJPEG HTTP stream for browser preview
    args.push('--video-source', 'camera');
    
    // Phase 1.2: Camera detection and fallback logic
    let cameraId = opts.cameraId !== undefined ? opts.cameraId : 0;
    try {
      const cameraListArgs = ['--video-source=camera', ...(opts.deviceSerial ? ['--serial', opts.deviceSerial] : []), '--list-cameras'];
      const cameraList = await new Promise((resolve, reject) => {
        execFile(SCRCPY, cameraListArgs, { timeout: 5000 }, (err, stdout, stderr) => {
          if (err && !stdout && !stderr) return reject(err);
          resolve(stdout + stderr);
        });
      });
      
      const availableCameras = [...cameraList.matchAll(/--camera-id=(\d+)/g)].map(m => parseInt(m[1]));
      console.log(`[WEBCAM] Available cameras: ${availableCameras.join(', ')}`);
      
      if (availableCameras.length > 0 && !availableCameras.includes(cameraId)) {
        console.warn(`[WEBCAM] Camera ID ${cameraId} not available, using ${availableCameras[0]}`);
        cameraId = availableCameras[0];
      }
    } catch (e) {
      console.warn('[WEBCAM] Could not detect cameras, using default ID:', cameraId);
    }
    
    args.push('--camera-id', cameraId);
    const camSize = opts.cameraSize || '1280x720';
    const camFps  = opts.cameraFps  || 30;
    args.push(`--camera-size=${camSize}`, `--camera-fps=${camFps}`);
    args.push('--no-audio');
    args.push('--no-control'); // Prevent control issues that crash scrcpy
    if (!opts.showWindow) {
      args.push('--no-window');  // Headless mode (default)
    }
    if (opts.deviceSerial) args.push('--serial', opts.deviceSerial);

    try {
      // Phase 1.1: Check and grant camera permission to prevent disconnection
      try {
        const permCheck = await adb('shell pm list permissions -g', 10000, opts.deviceSerial).catch(() => '');
        if (!permCheck.includes('android.permission.CAMERA') || !permCheck.includes('granted')) {
          console.warn('[WEBCAM] Camera permission not fully granted, attempting to grant...');
          await adb('shell pm grant com.android.shell android.permission.CAMERA', 10000, opts.deviceSerial).catch(() => {});
        } else {
          console.log('[WEBCAM] Camera permission verified');
        }
      } catch (permErr) {
        console.warn('[WEBCAM] Could not verify camera permission:', permErr.message);
      }
      
      console.log(`[WEBCAM] scrcpy args: ${args.join(' ')}`);
      
      // Keep state for auto-reconnect
      let webcamActive = true;
      let reconnectTimer = null;
      let cameraCrashCount = 0;
      let usingFallback = false;
      const vcamMethod = opts.method || virtualcamManager.getMethod() || 'obs-driver';
      const [outW, outH] = String(camSize).split('x').map(n => parseInt(n, 10) || 720);
      const vcamW = outW || 1280;
      const vcamH = outH || 720;
      const vcamFps = Math.max(15, Math.min(60, parseInt(camFps, 10) || 30));
      const baseFilters = buildWebcamFilterChain(opts);

      function startWebcamPipeline() {
        if (!webcamActive) return;
        console.log(`[WEBCAM] Spawning scrcpy + NamedPipe + ffmpeg (${FFMPEG}) pipeline [method=${vcamMethod}]...`);

        // 1. Spawn ffmpeg for Browser MJPEG preview (yuvj420p required for FFmpeg 7/8/9 mjpeg!)
        const previewArgs = ['-hide_banner', '-loglevel', 'warning', '-f', 'matroska', '-i', 'pipe:0'];
        if (baseFilters.length) previewArgs.push('-vf', baseFilters.join(','));
        previewArgs.push('-pix_fmt', 'yuvj420p', '-f', 'mpjpeg', '-q:v', '4', '-r', '15', 'pipe:1');

        ffmpegWebcamProcess = spawn(FFMPEG, previewArgs, { stdio: ['pipe', 'pipe', 'pipe'] });
        ffmpegWebcamProcess.stdout.on('data', chunk => {
          webcamClients.forEach(c => { try { c.write(chunk); } catch {} });
        });
        ffmpegWebcamProcess.stderr.on('data', d => process.stdout.write(`[ffmpeg-preview]: ${d}`));

        // 1b. Spawn Standalone DirectShow Virtual Camera feeder (no OBS Studio required!)
        if (vcamMethod === 'obs-driver') {
          const bridgePath = path.join(__dirname, 'scripts', 'vcam-bridge.py');
          if (fs.existsSync(bridgePath)) {
            const vcamFilters = [
              ...baseFilters,
              `scale=${vcamW}:${vcamH}:force_original_aspect_ratio=decrease`,
              `pad=${vcamW}:${vcamH}:(ow-iw)/2:(oh-ih)/2`
            ];
            const vcamFfmpegArgs = [
              '-hide_banner', '-loglevel', 'warning',
              '-f', 'matroska', '-i', 'pipe:0',
              '-vf', vcamFilters.join(','),
              '-pix_fmt', 'rgb24',
              '-r', String(vcamFps),
              '-f', 'rawvideo',
              'pipe:1'
            ];
            ffmpegVcamProcess = spawn(FFMPEG, vcamFfmpegArgs, { stdio: ['pipe', 'pipe', 'pipe'] });
            vcamBridgeProcess = spawn('python', [bridgePath, '--width', String(vcamW), '--height', String(vcamH), '--fps', String(vcamFps)], {
              stdio: ['pipe', 'pipe', 'pipe']
            });

            ffmpegVcamProcess.stdout.on('data', rawChunk => {
              if (vcamBridgeProcess && vcamBridgeProcess.stdin && !vcamBridgeProcess.stdin.destroyed) {
                try { vcamBridgeProcess.stdin.write(rawChunk); } catch {}
              }
            });
            ffmpegVcamProcess.stderr.on('data', d => process.stdout.write(`[ffmpeg-vcam]: ${d}`));

            vcamBridgeProcess.stdout.on('data', d => {
              const line = d.toString().trim();
              console.log(`[vcam-bridge]: ${line}`);
              if (line.startsWith('VCAM_READY:')) {
                const parts = line.split(':');
                broadcast({ type: 'webcam:vcam_status', ok: true, device: parts[1] || 'ScrcpyHub Virtual Camera', detail: parts[2] || '' });
              } else if (line.startsWith('VCAM_ERROR:DRIVER_NOT_REGISTERED')) {
                broadcast({ type: 'webcam:vcam_status', ok: false, code: 'DRIVER_NOT_REGISTERED', message: 'Driver Virtual Camera belum diregister di Windows. Klik dua kali Install-Webcam-Driver.bat lalu klik Yes (UAC).' });
              } else if (line.startsWith('VCAM_ERROR:')) {
                broadcast({ type: 'webcam:vcam_status', ok: false, code: 'ERROR', message: line });
              }
            });
            vcamBridgeProcess.stderr.on('data', d => process.stdout.write(`[vcam-bridge err]: ${d}`));
            vcamBridgeProcess.on('exit', () => {
              if (ffmpegVcamProcess) { try { ffmpegVcamProcess.kill(); } catch {} ffmpegVcamProcess = null; }
            });
          }
        }

        // 2. Native Windows Named Pipe so scrcpy writes pure binary MKV (no stray "-" file & no log mixing!)
        const pipeName = `\\\\.\\pipe\\scrcpyhub_cam_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
        const pipeSrv = net.createServer((sock) => {
          sock.on('data', (chunk) => {
            if (ffmpegWebcamProcess && ffmpegWebcamProcess.stdin && !ffmpegWebcamProcess.stdin.destroyed) {
              try { ffmpegWebcamProcess.stdin.write(chunk); } catch {}
            }
            if (ffmpegVcamProcess && ffmpegVcamProcess.stdin && !ffmpegVcamProcess.stdin.destroyed) {
              try { ffmpegVcamProcess.stdin.write(chunk); } catch {}
            }
          });
          sock.on('error', () => {});
        });
        webcamPipeServer = pipeSrv;

        // 3. Setup exit handlers to trigger pipeline restart
        let pipelineCleaned = false;
        function restartPipeline(origin) {
          if (pipelineCleaned || !webcamActive) return;
          pipelineCleaned = true;
          console.log(`[WEBCAM] Pipeline broke via ${origin}. Cleaning and reconnecting in 1.5s...`);
          killAllWebcamSubprocesses();

          if (origin === 'scrcpy' && !usingFallback && opts.videoSource === 'camera') {
            cameraCrashCount++;
            if (cameraCrashCount >= 2) {
              console.log('[WEBCAM] Camera source keeps failing. Falling back to Screen Mirroring (display source)...');
              usingFallback = true;
              args.length = 0;
              args.push('--video-source', 'display');
              if (opts.deviceSerial) args.push('--serial', opts.deviceSerial);
              args.push('--no-audio', '--no-control', '--no-window');
              broadcast({
                type: 'webcam:warning',
                message: 'Kamera HP diblokir sistem Android. Beralih otomatis ke Screen Mirroring — buka aplikasi Kamera di HP kamu.'
              });
            }
          }
          reconnectTimer = setTimeout(startWebcamPipeline, 1500);
        }

        pipeSrv.listen(pipeName, () => {
          const runArgs = [...args.map(String), `--record=${pipeName}`, '--record-format=mkv'];
          scrcpyProcess = spawn(SCRCPY, runArgs, {
            cwd: BIN_SCRCPY,
            windowsHide: !opts.showWindow,
            stdio: ['ignore', 'pipe', 'pipe']
          });
          scrcpyProcess.stdout.on('data', d => process.stdout.write(`[scrcpy-cam]: ${d}`));
          scrcpyProcess.stderr.on('data', d => process.stdout.write(`[scrcpy-cam]: ${d}`));
          scrcpyProcess.on('exit', () => restartPipeline('scrcpy'));
          scrcpyProcess.on('error', () => restartPipeline('scrcpy error'));
        });

        ffmpegWebcamProcess.on('exit', () => restartPipeline('ffmpeg'));
        ffmpegWebcamProcess.on('error', () => restartPipeline('ffmpeg error'));
      }

      startWebcamPipeline();

      // Register cleanup for stop endpoint
      global.stopWebcamStream = () => {
        webcamActive = false;
        if (reconnectTimer) clearTimeout(reconnectTimer);
        killAllWebcamSubprocesses();
      };
      

      
      // OBS Automation: Connect, setup scene, and start virtual camera
      let obsStatus = { connected: false, sceneSetup: false, virtualCamStarted: false };
      if (opts.enableOBS !== false) {
        try {
          const config = loadOBSConfig();
          if (!obsConnected) {
            await obs.connect(`ws://${config.host}:${config.port}`, config.password);
            obsConnected = true;
            console.log('[OBS] Connected to OBS WebSocket');
          }
          obsStatus.connected = true;
          
          // Setup scene with media source
          try {
            let sceneExists = false;
            try { await obs.call('GetSceneItemList', { sceneName: config.sceneName }); sceneExists = true; } catch {}
            if (!sceneExists) await obs.call('CreateScene', { sceneName: config.sceneName });
            
            try {
              await obs.call('CreateInput', {
                sceneName: config.sceneName,
                inputName: config.sourceName,
                inputKind: 'ffmpeg_source',
                inputSettings: { is_local_file: false, input: config.sourceUrl, input_format: 'mjpeg', reconnect_delay_sec: 2, hw_decode: true }
              });
            } catch (e) { if (!e.message.includes('already exists')) throw e; }
            console.log('[OBS] Scene setup complete');
            obsStatus.sceneSetup = true;
          } catch (e) { console.error('[OBS] Scene setup error:', e.message); }
          
          // Wait for Media Source to initialize and start rendering
          console.log('[OBS] Waiting 2s for source to load...');
          await new Promise(resolve => setTimeout(resolve, 2000));
          
          // Start virtual camera
          try {
            await obs.call('SetCurrentProgramScene', { sceneName: config.sceneName });
            await obs.call('StartVirtualCam');
            console.log('[OBS] Virtual Camera started');
            obsStatus.virtualCamStarted = true;
          } catch (e) { console.error('[OBS] Virtual camera error:', e.message); }
        } catch (e) {
          console.error('[OBS] Connection failed:', e.message);
          obsConnected = false;
        }
      }
      
      // Store initial settings for future real-time updates
      lastWebcamSettings = {
        cameraId: opts.cameraId,
        cameraSize: opts.cameraSize || '1280x720',
        cameraFps: opts.cameraFps || 30,
        deviceSerial: opts.deviceSerial,
        rotation: opts.rotation || 0,
        flipH: Boolean(opts.flipHorizontal),
        flipV: Boolean(opts.flipVertical),
        zoom: Number(opts.zoom || 1.0),
        method: vcamMethod
      };
      
      res.json({ success: true, mode: 'webcam', method: vcamMethod, pid: scrcpyProcess?.pid || null, obs: obsStatus });
    } catch (e) {
      killAllWebcamSubprocesses();
      res.status(503).json({ error: e.toString() });
    }
  } else {
    // ── MIRROR / HARDWARE MOUSE+KEYBOARD CONTROL MODE (no blank console window!)
    if (opts.controlOnly !== 'otg' && !opts.deviceSerial) {
      return res.status(400).json({ error: 'No device selected for mirroring' });
    }
    if (scrcpyProcess) {
      try { scrcpyProcess.kill(); } catch {}
      scrcpyProcess = null;
    }

    let finalArgs;
    const applyAudioMode = (targetArgs) => {
      const am = opts.audioMode || (opts.noAudio ? 'phone' : 'pc');
      if (am === 'phone') targetArgs.push('--no-audio');
      else if (am === 'both') targetArgs.push('--audio-dup');
    };
    if (opts.controlOnly === 'aoa') {
      // Mirror WITH screen visible + USB AOAv2 physical external mouse & keyboard (draws real cursor on Android 16!)
      if (opts.stayAwake !== false) args.push('-w');
      applyAudioMode(args);
      args.push('--mouse=aoa', '--keyboard=aoa', '--window-title', 'ScrcpyHub USB Mouse — KLIK di jendela ini untuk kursor HP (Alt = lepas)');
      if (opts.deviceSerial && !opts.deviceSerial.includes(':')) args.push('--serial', opts.deviceSerial);
      finalArgs = args;
    } else if (opts.controlOnly === 'uhid') {
      if (opts.stayAwake !== false) args.push('-w');
      applyAudioMode(args);
      args.push('--mouse=uhid', '--keyboard=uhid', '--window-title', 'ScrcpyHub UHID — KLIK di jendela ini (Alt = lepas)');
      if (opts.deviceSerial) args.push('--serial', opts.deviceSerial);
      finalArgs = args;
    } else if (opts.controlOnly === 'otg') {
      // Pure USB AOAv2 OTG hardware mouse + keyboard (no ADB & no screen capture)
      finalArgs = ['--otg', '--window-title', 'ScrcpyHub USB OTG — KLIK di jendela ini untuk kursor HP (Alt = lepas)'];
      if (opts.deviceSerial && !opts.deviceSerial.includes(':')) finalArgs.push('--serial', opts.deviceSerial);
    } else {
      if (opts.stayAwake) args.push('-w');
      applyAudioMode(args);
      if (opts.fullscreen) args.push('-f');
      if (opts.record) args.push('--record', path.join(os.homedir(),'Desktop',`record_${Date.now()}.mp4`));
      if (opts.noControl) args.push('--no-control');
      if (opts.alwaysOnTop) args.push('--always-on-top');
      if (opts.borderless) args.push('--window-borderless');
      if (opts.uhid) args.push('--mouse=uhid', '--keyboard=uhid');
      if (opts.deviceSerial) args.push('--serial', opts.deviceSerial);
      finalArgs = args;
    }

    try {
      const scrcpyRoot = BIN_SCRCPY;
      const strArgs = finalArgs.map(String);
      console.log(`[SCRCPY] Launching ${opts.controlOnly || 'mirror'}: ${SCRCPY} ${strArgs.join(' ')}`);
      const proc = spawn(SCRCPY, strArgs, {
        cwd: scrcpyRoot,
        windowsHide: false,
        stdio: ['ignore', 'pipe', 'pipe']
      });
      scrcpyProcess = proc;
      const pid = proc.pid;
      let errBuf = '';
      proc.stdout.on('data', d => process.stdout.write(`[scrcpy]: ${d}`));
      proc.stderr.on('data', d => {
        const s = d.toString();
        errBuf += s;
        process.stderr.write(`[scrcpy-err]: ${s}`);
      });
      proc.on('exit', (code) => {
        if (scrcpyProcess === proc) scrcpyProcess = null;
        broadcast({ type: 'scrcpy:stopped', code });
        if (code && code !== 0) {
          const lastErr = errBuf.trim().split(/\r?\n/).slice(-1)[0] || `scrcpy exited (${code})`;
          broadcast({ type: 'scrcpy:error', message: lastErr });
        }
      });
      proc.on('error', (err) => {
        if (scrcpyProcess === proc) scrcpyProcess = null;
        broadcast({ type: 'scrcpy:error', message: err.message });
      });
      res.json({ success: true, mode: opts.controlOnly || 'mirror', pid, args: strArgs });
    } catch (e) { res.status(503).json({ error: e.toString() }); }
  }
});

app.post('/api/scrcpy/stop', async (req, res) => {
  let killed = false;
  
  // Use cleanup function if available (webcam mode with auto-reconnect)
  if (global.stopWebcamStream) {
    global.stopWebcamStream();
    global.stopWebcamStream = null;
    killed = true;
  } else {
    if (scrcpyProcess) { scrcpyProcess.kill(); scrcpyProcess = null; killed = true; }
    if (ffmpegWebcamProcess) { ffmpegWebcamProcess.kill(); ffmpegWebcamProcess = null; killed = true; }
  }
  
  // Stop OBS Virtual Camera if connected
  if (obsConnected) {
    try { await obs.call('StopVirtualCam'); } catch {}
  }
  
  if (killed) res.json({ success: true });
  else res.json({ success: false, message: 'Not running' });
});

app.get('/api/scrcpy/status', (req, res) => {
  res.json({ running: scrcpyProcess !== null });
});

app.post('/api/action/pointer-location', async (req, res) => {
  const serial = req.body?.serial || null;
  try {
    const cur = (await adb('shell settings get system pointer_location', 5000, serial)).trim();
    const next = cur === '1' ? '0' : '1';
    await adb(`shell settings put system pointer_location ${next}`, 5000, serial);
    res.json({ success: true, enabled: next === '1' });
  } catch (e) {
    res.status(503).json({ success: false, error: e.toString() });
  }
});

// ── Settings ──────────────────────────────────────────────────────────────────
const SETTINGS_FILE = path.join(__dirname, 'settings.json');
const defaultSettings = { theme: 'dark', accentColor: '#f4f4f5', autoRefresh: true, refreshInterval: 15, notifications: true };

function loadSettings() {
  try { return { ...defaultSettings, ...JSON.parse(fs.readFileSync(SETTINGS_FILE,'utf8')) }; }
  catch { return defaultSettings; }
}

app.get('/api/settings', (req, res) => res.json({ ...loadSettings(), desktopPath: path.join(os.homedir(), 'Desktop') }));
app.post('/api/settings', (req, res) => {
  const settings = { ...loadSettings(), ...req.body };
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2));
  res.json({ success: true, settings });
});

// ── Check ffmpeg availability ────────────────────────────────────────────────
app.get('/api/check/ffmpeg', (req, res) => {
  exec(`"${FFMPEG}" -version`, (err, stdout) => {
    if (err) return res.json({ available: false, path: FFMPEG, message: 'ffmpeg tidak ditemukan. Install ffmpeg atau letakkan ffmpeg.exe di folder hub/.' });
    const ver = (stdout.match(/ffmpeg version ([\S]+)/)||['','unknown'])[1];
    res.json({ available: true, version: ver, path: FFMPEG });
  });
});

// ── OBS WebSocket API ─────────────────────────────────────────────────────────
app.post('/api/obs/connect', async (req, res) => {
  const config = loadOBSConfig();
  try {
    // Check if OBS is running, auto-launch if needed
    const obsRunning = await isOBSRunning();
    if (!obsRunning && config.autoStartOBS) {
      try {
        console.log('[OBS] OBS not running, auto-launching...');
        await launchOBS();
      } catch (launchErr) {
        return res.status(503).json({ 
          success: false, 
          error: launchErr.message, 
          hint: 'Gagal launch OBS. Pastikan obsPath di obs-config.json benar.' 
        });
      }
    }
    
    if (obsConnected) await obs.disconnect().catch(() => {});
    await obs.connect(`ws://${config.host}:${config.port}`, config.password);
    obsConnected = true;
    res.json({ success: true, message: 'OBS terhubung' });
  } catch (e) {
    obsConnected = false;
    res.status(503).json({ success: false, error: e.message, hint: 'Pastikan OBS Studio berjalan dan WebSocket server aktif di Tools > WebSocket Server Settings' });
  }
});

app.get('/api/obs/status', async (req, res) => {
  if (!obsConnected) return res.json({ connected: false, virtualCamActive: false });
  try {
    const vcamStatus = await obs.call('GetVirtualCamStatus');
    res.json({ connected: true, virtualCamActive: vcamStatus.outputActive });
  } catch (e) {
    obsConnected = false;
    res.json({ connected: false, virtualCamActive: false, error: e.message });
  }
});

app.post('/api/obs/setup-scene', async (req, res) => {
  if (!obsConnected) return res.status(503).json({ error: 'OBS not connected' });
  const config = loadOBSConfig();
  try {
    // Check if scene exists
    let sceneExists = false;
    try {
      await obs.call('GetSceneItemList', { sceneName: config.sceneName });
      sceneExists = true;
    } catch {}
    
    if (!sceneExists) {
      await obs.call('CreateScene', { sceneName: config.sceneName });
    }
    
    // Add media source if not exists
    try {
      await obs.call('CreateInput', {
        sceneName: config.sceneName,
        inputName: config.sourceName,
        inputKind: 'ffmpeg_source',
        inputSettings: {
          is_local_file: false,
          local_file: '',
          input: config.sourceUrl,
          input_format: 'mjpeg',
          reconnect_delay_sec: 2,
          hw_decode: true
        }
      });
    } catch (e) {
      if (!e.message.includes('already exists')) throw e;
    }
    
    res.json({ success: true, scene: config.sceneName, source: config.sourceName });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/obs/start-virtualcam', async (req, res) => {
  if (!obsConnected) return res.status(503).json({ error: 'OBS not connected' });
  const config = loadOBSConfig();
  try {
    await obs.call('SetCurrentProgramScene', { sceneName: config.sceneName });
    await obs.call('StartVirtualCam');
    res.json({ success: true, message: 'OBS Virtual Camera aktif' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/obs/stop-virtualcam', async (req, res) => {
  if (!obsConnected) return res.json({ success: false, message: 'OBS not connected' });
  try {
    await obs.call('StopVirtualCam');
    res.json({ success: true, message: 'OBS Virtual Camera dihentikan' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/vcam/method', (req, res) => {
  const { method } = req.body;
  const validMethods = ['obs-automation', 'obs-driver', 'preview-only'];
  
  if (!method || !validMethods.includes(method)) {
    return res.status(400).json({ error: 'Invalid method' });
  }
  
  virtualcamManager.setMethod(method);
  res.json({ success: true, method });
});

// ── Webcam MJPEG Live Preview Route ──────────────────────────────────────────
app.get('/api/webcam/preview.mjpg', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'multipart/x-mixed-replace; boundary=ffmpeg',
    'Cache-Control': 'no-cache',
    'Connection': 'close',
    'Pragma': 'no-cache'
  });
  
  webcamClients.push(res);
  
  req.on('close', () => {
    webcamClients = webcamClients.filter(c => c !== res);
  });
});

// ── Virtual Webcam Driver registration (UAC-elevated on Windows) ─────────────
app.post('/api/webcam/register', (req, res) => {
  const { action } = req.body;
  const dll64 = path.join(BIN_VCAM, 'obs-virtualcam-module64.dll');
  const dll32 = path.join(BIN_VCAM, 'obs-virtualcam-module32.dll');

  if (!fs.existsSync(dll64)) {
    return res.status(404).json({ success: false, error: 'obs-virtualcam-module64.dll tidak ditemukan di folder bin/vcam/!' });
  }

  const reg32 = fs.existsSync('C:\\Windows\\SysWOW64\\regsvr32.exe')
    ? 'C:\\Windows\\SysWOW64\\regsvr32.exe'
    : 'regsvr32.exe';
  const flag = action === 'uninstall' ? '/u /s' : '/s';
  const tmpBat = path.join(os.tmpdir(), `scrcpyhub_vcam_${action}_${Date.now()}.bat`);
  const batLines = [
    '@echo off',
    `regsvr32.exe ${flag} "${dll64}"`,
    fs.existsSync(dll32) ? `"${reg32}" ${flag} "${dll32}"` : '',
  ].filter(Boolean);
  if (action !== 'uninstall') {
    batLines.push(
      `reg add "HKLM\\SOFTWARE\\Classes\\CLSID\\{A3FCE0F5-3493-419F-958A-ABA1250EC20B}" /ve /t REG_SZ /d "ScrcpyHub Virtual Camera" /f`,
      `reg add "HKLM\\SOFTWARE\\Classes\\CLSID\\{860BB310-5D01-11D0-BD3B-00A0C911CE86}\\Instance\\{A3FCE0F5-3493-419F-958A-ABA1250EC20B}" /v "FriendlyName" /t REG_SZ /d "ScrcpyHub Virtual Camera" /f`,
      `reg add "HKLM\\SOFTWARE\\Classes\\Wow6432Node\\CLSID\\{A3FCE0F5-3493-419F-958A-ABA1250EC20B}" /ve /t REG_SZ /d "ScrcpyHub Virtual Camera" /f`,
      `reg add "HKLM\\SOFTWARE\\Classes\\Wow6432Node\\CLSID\\{860BB310-5D01-11D0-BD3B-00A0C911CE86}\\Instance\\{A3FCE0F5-3493-419F-958A-ABA1250EC20B}" /v "FriendlyName" /t REG_SZ /d "ScrcpyHub Virtual Camera" /f`
    );
  }
  fs.writeFileSync(tmpBat, batLines.join('\r\n'), 'utf8');

  const psCmd = `powershell -NoProfile -Command "Start-Process cmd.exe -ArgumentList '/c','\"${tmpBat}\"' -Verb RunAs -Wait"`;
  exec('net session >nul 2>&1', (adminErr) => {
    const runCmd = !adminErr ? `cmd.exe /c "${tmpBat}"` : psCmd;
    exec(runCmd, { timeout: 45000 }, (err) => {
      try { fs.unlinkSync(tmpBat); } catch {}
      if (err) {
        const msg = /request is not supported/i.test(err.message)
          ? 'Popup UAC tidak bisa muncul karena server sedang berjalan di sesi background. Klik dua kali Install-Webcam-Driver.bat (atau jalankan ScrcpyHub.bat) langsung dari Windows Explorer.'
          : ('Registrasi dibatalkan atau butuh izin Administrator (UAC): ' + err.message);
        return res.status(500).json({ success: false, error: msg });
      }
      exec('reg query "HKCR\\CLSID\\{A3FCE0F5-3493-419F-958A-ABA1250EC20B}" 2>nul', (qErr) => {
        const isReg = !qErr;
        if (action === 'install' && !isReg) {
          return res.status(500).json({ success: false, error: 'Driver belum terdaftar di registry. Pastikan kamu klik Yes pada jendela Administrator (UAC).' });
        }
        res.json({
          success: true,
          registered: isReg,
          message: action === 'install'
            ? 'ScrcpyHub Virtual Camera (Standalone, tanpa OBS Studio) berhasil terdaftar! Pilih langsung di Zoom / Discord / Meet.'
            : 'ScrcpyHub Virtual Camera berhasil di-uninstall.'
        });
      });
    });
  });
});

// Check virtual camera driver status
app.get('/api/webcam/driver-status', (req, res) => {
  const dll64 = path.join(BIN_VCAM, 'obs-virtualcam-module64.dll');
  const dll32 = path.join(BIN_VCAM, 'obs-virtualcam-module32.dll');
  const exists64 = fs.existsSync(dll64);
  const exists32 = fs.existsSync(dll32);

  exec('reg query "HKCR\\CLSID\\{A3FCE0F5-3493-419F-958A-ABA1250EC20B}" 2>nul || reg query "HKCR\\CLSID\\{27B05C2D-93DC-474A-A5DA-9BBA34CB2A9C}" 2>nul || reg query "HKLM\\SOFTWARE\\Classes\\CLSID\\{A3FCE0F7-2A34-406F-9686-2007872A4E08}" 2>nul', (err) => {
    const registered = !err;
    res.json({
      dll64: { exists: exists64, path: dll64 },
      dll32: { exists: exists32, path: dll32 },
      registered,
      status: !exists64 ? 'missing' : registered ? 'ready' : 'unregistered',
      message: !exists64 ? 'DLL not found' : registered ? 'Driver installed — Virtual camera ready' : 'DLL tersedia tapi belum diregister — klik Install Driver'
    });
  });
});

// Get list of all DirectShow capture devices (cameras) on Windows via ffmpeg dshow listing (supports ffmpeg 4.x & 5+)
app.get('/api/webcam/system-drivers', (req, res) => {
  exec(`"${FFMPEG}" -list_devices true -f dshow -i dummy`, (err, stdout, stderr) => {
    const output = (stdout || '') + '\n' + (stderr || '');
    const devices = [];
    let inVideoSection = false;

    for (const line of output.split(/\r?\n/)) {
      if (/DirectShow video devices/i.test(line)) { inVideoSection = true; continue; }
      if (/DirectShow audio devices/i.test(line)) { inVideoSection = false; continue; }
      if (/Alternative name/i.test(line)) continue;

      // Modern ffmpeg 5+ format: "Name" (video)
      const m5 = line.match(/"([^"]+)"\s*\((video|none)\)/i);
      if (m5) {
        const name = m5[1];
        const type = m5[2].toLowerCase() === 'video' ? 'Video Input (Camera)' : 'DirectShow Filter';
        if (!devices.some(d => d.name === name)) devices.push({ name, type });
        continue;
      }
      // ffmpeg 4.x format inside DirectShow video devices section:  "Name"
      if (inVideoSection) {
        const m4 = line.match(/\]\s+"([^"]+)"\s*$/);
        if (m4 && !devices.some(d => d.name === m4[1])) {
          devices.push({ name: m4[1], type: 'Video Input (Camera)' });
        }
      }
    }
    res.json({ success: true, devices });
  });
});

// ── Saved Files (Screenshot / Recording) ─────────────────────────────────────
app.get('/api/saved-files', (req, res) => {
  const desktop = path.join(os.homedir(), 'Desktop');
  try {
    const allFiles = fs.readdirSync(desktop)
      .filter(f => f.startsWith('screenshot_') || f.startsWith('recording_') || f.startsWith('record_'))
      .map(f => {
        const fp = path.join(desktop, f);
        const stat = fs.statSync(fp);
        return { name: f, path: fp, size: stat.size, mtime: stat.mtimeMs };
      })
      .sort((a, b) => b.mtime - a.mtime)
      .slice(0, 20); // max 20 file terbaru
    res.json({ files: allFiles });
  } catch (e) { res.json({ files: [] }); }
});

// ── Real-Time Webcam Settings Restart ─────────────────────────────────────────
let lastWebcamSettings = null;

async function restartWebcamWithSettings(ws, settings) {
  console.log('[WEBCAM] Restarting with new settings:', settings);
  
  // Kill existing processes cleanly (including Named Pipe & Virtual Cam bridge)
  killAllWebcamSubprocesses();
  await new Promise(resolve => setTimeout(resolve, 400));

  const args = ['--video-source', 'camera'];
  if (settings.cameraId !== undefined) args.push('--camera-id', String(settings.cameraId));
  const camSize = (lastWebcamSettings && lastWebcamSettings.cameraSize) || '1280x720';
  const camFps = (lastWebcamSettings && lastWebcamSettings.cameraFps) || 30;
  args.push(`--camera-size=${camSize}`, `--camera-fps=${camFps}`);
  if (settings.rotation !== undefined) {
    args.push('--orientation', ['0', '90', '180', '270'][settings.rotation]);
  }
  args.push('--no-audio', '--no-control', '--no-window');
  if (lastWebcamSettings && lastWebcamSettings.deviceSerial) {
    args.push('--serial', lastWebcamSettings.deviceSerial);
  }

  const filterChain = buildWebcamFilterChain(settings);
  const ffmpegArgs = ['-hide_banner', '-loglevel', 'warning', '-f', 'matroska', '-i', 'pipe:0'];
  if (filterChain.length > 0) ffmpegArgs.push('-vf', filterChain.join(','));
  ffmpegArgs.push('-pix_fmt', 'yuvj420p', '-f', 'mpjpeg', '-q:v', '4', '-r', '15', 'pipe:1');

  console.log(`[WEBCAM] Restarting NamedPipe + ffmpeg (${FFMPEG}) with filters: ${filterChain.join(',') || 'none'}`);
  ffmpegWebcamProcess = spawn(FFMPEG, ffmpegArgs, { stdio: ['pipe', 'pipe', 'pipe'] });
  ffmpegWebcamProcess.stdout.on('data', chunk => {
    webcamClients.forEach(c => { try { c.write(chunk); } catch {} });
  });
  ffmpegWebcamProcess.stderr.on('data', d => process.stdout.write(`[ffmpeg-webcam]: ${d}`));
  ffmpegWebcamProcess.on('error', err => console.error('[ffmpeg-webcam] ERROR:', err));

  const vcamMethod = (lastWebcamSettings && lastWebcamSettings.method) || 'obs-driver';
  if (vcamMethod === 'obs-driver') {
    const bridgePath = path.join(__dirname, 'scripts', 'vcam-bridge.py');
    const [outW, outH] = String(camSize).split('x').map(n => parseInt(n, 10) || 720);
    const vcamW = outW || 1280;
    const vcamH = outH || 720;
    const vcamFps = Math.max(15, Math.min(60, parseInt(camFps, 10) || 30));
    if (fs.existsSync(bridgePath)) {
      const vcamFilters = [
        ...filterChain,
        `scale=${vcamW}:${vcamH}:force_original_aspect_ratio=decrease`,
        `pad=${vcamW}:${vcamH}:(ow-iw)/2:(oh-ih)/2`
      ];
      ffmpegVcamProcess = spawn(FFMPEG, [
        '-hide_banner', '-loglevel', 'warning', '-f', 'matroska', '-i', 'pipe:0',
        '-vf', vcamFilters.join(','), '-pix_fmt', 'rgb24', '-r', String(vcamFps), '-f', 'rawvideo', 'pipe:1'
      ], { stdio: ['pipe', 'pipe', 'pipe'] });
      vcamBridgeProcess = spawn('python', [bridgePath, '--width', String(vcamW), '--height', String(vcamH), '--fps', String(vcamFps)], {
        stdio: ['pipe', 'pipe', 'pipe']
      });
      ffmpegVcamProcess.stdout.on('data', rawChunk => {
        if (vcamBridgeProcess && vcamBridgeProcess.stdin && !vcamBridgeProcess.stdin.destroyed) {
          try { vcamBridgeProcess.stdin.write(rawChunk); } catch {}
        }
      });
    }
  }

  const pipeName = `\\\\.\\pipe\\scrcpyhub_cam_upd_${Date.now()}`;
  const pipeSrv = net.createServer((sock) => {
    sock.on('data', (chunk) => {
      if (ffmpegWebcamProcess && ffmpegWebcamProcess.stdin && !ffmpegWebcamProcess.stdin.destroyed) {
        try { ffmpegWebcamProcess.stdin.write(chunk); } catch {}
      }
      if (ffmpegVcamProcess && ffmpegVcamProcess.stdin && !ffmpegVcamProcess.stdin.destroyed) {
        try { ffmpegVcamProcess.stdin.write(chunk); } catch {}
      }
    });
    sock.on('error', () => {});
  });
  webcamPipeServer = pipeSrv;
  pipeSrv.listen(pipeName, () => {
    scrcpyProcess = spawn(SCRCPY, [...args, `--record=${pipeName}`, '--record-format=mkv'], {
      cwd: BIN_SCRCPY,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    scrcpyProcess.stderr.on('data', d => process.stdout.write(`[scrcpy-webcam]: ${d}`));
  });
  
  // Store settings for future restarts
  lastWebcamSettings = { ...lastWebcamSettings, ...settings };
  
  // Notify client via WebSocket
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ 
      type: 'webcam:updated', 
      message: 'Webcam restarted successfully',
      settings 
    }));
  }
  
  console.log('[WEBCAM] Restart complete');
}

// ── PC -> HP Stream Studio (VibeStream: Self-Hosted Vibepollo-Style Engine) ──
let pcStreamProcess = null;
let pcInputProcess = null;
let pcStreamClients = [];
let pcStreamConfig = null;

function getPcLanIp() {
  const nets = os.networkInterfaces();
  let fallback = '127.0.0.1';
  for (const name of Object.keys(nets)) {
    for (const ni of nets[name] || []) {
      if (ni.family === 'IPv4' && !ni.internal) {
        if (/wi-?fi|wlan|ethernet/i.test(name) && !ni.address.startsWith('169.254')) return ni.address;
        if (!ni.address.startsWith('169.254') && fallback === '127.0.0.1') fallback = ni.address;
      }
    }
  }
  return fallback;
}

function getWindowsMonitors() {
  return new Promise((resolve) => {
    const ps = `Add-Type -AssemblyName System.Windows.Forms; $i=0; [System.Windows.Forms.Screen]::AllScreens | ForEach-Object { [PSCustomObject]@{ index=$i; name=$_.DeviceName; primary=$_.Primary; x=$_.Bounds.X; y=$_.Bounds.Y; width=$_.Bounds.Width; height=$_.Bounds.Height } | ConvertTo-Json -Compress; $i++ }`;
    exec(`powershell -NoProfile -Command "${ps.replace(/"/g, '\\"')}"`, { timeout: 5000 }, (err, stdout) => {
      if (err || !stdout) return resolve([{ index: 0, name: 'Primary Display', primary: true, x: 0, y: 0, width: 1920, height: 1080 }]);
      const monitors = stdout.split(/\r?\n/).filter(l => l.trim().startsWith('{')).map(l => {
        try { return JSON.parse(l); } catch { return null; }
      }).filter(Boolean);
      resolve(monitors.length ? monitors : [{ index: 0, name: 'Primary Display', primary: true, x: 0, y: 0, width: 1920, height: 1080 }]);
    });
  });
}

function startPcInputHelper() {
  if (pcInputProcess) return;
  const helperPath = path.join(__dirname, 'scripts', 'pc-input-helper.ps1');
  if (!fs.existsSync(helperPath)) return;
  pcInputProcess = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', helperPath], {
    stdio: ['pipe', 'pipe', 'pipe']
  });
  pcInputProcess.stdout.on('data', d => console.log(`[pc-input]: ${d.toString().trim()}`));
  pcInputProcess.stderr.on('data', d => console.error(`[pc-input err]: ${d.toString().trim()}`));
  pcInputProcess.on('exit', () => { pcInputProcess = null; });
}

function stopPcInputHelper() {
  if (pcInputProcess) { try { pcInputProcess.kill(); } catch {} pcInputProcess = null; }
}

function sendPcInput(payload) {
  if (!pcInputProcess) startPcInputHelper();
  if (pcInputProcess && pcInputProcess.stdin && !pcInputProcess.stdin.destroyed) {
    const mon = streamEngine.config?.monitor;
    const msgObj = mon
      ? { ...payload, bx: mon.x, by: mon.y, bw: mon.width, bh: mon.height }
      : payload;
    try { pcInputProcess.stdin.write(JSON.stringify(msgObj) + '\n'); } catch {}
  }
}

const streamEngine = new UnifiedStreamEngine({
  resolveFfmpeg: resolveFfmpegPath,
  getWindowsMonitors,
  getPcLanIp,
  startPcInputHelper,
  stopPcInputHelper,
  adb,
  broadcast,
  PORT
});
streamEngine.registerRoutes(app);

// ── ScrcpyHub Mobile Native Android APK (1-Click ADB Install & Direct Download) ──
const MOBILE_APK_CANDIDATES = [
  path.join(__dirname, '..', 'releases', 'ScrcpyHub-Mobile.apk'),
  path.join(__dirname, '..', 'mobile', 'build', 'app', 'outputs', 'flutter-apk', 'app-release.apk')
];
function resolveMobileApk() {
  for (const p of MOBILE_APK_CANDIDATES) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

app.get('/api/mobile/apk-status', (req, res) => {
  const apk = resolveMobileApk();
  const sizeMB = apk ? +(fs.statSync(apk).size / (1024 * 1024)).toFixed(1) : 0;
  res.json({
    ready: Boolean(apk),
    path: apk,
    sizeMB,
    downloadUrl: '/download/scrcpyhub-mobile.apk'
  });
});

app.get('/download/scrcpyhub-mobile.apk', (req, res) => {
  const apk = resolveMobileApk();
  if (!apk) return res.status(404).send('APK belum dibuild.');
  res.download(apk, 'ScrcpyHub-Mobile.apk');
});

app.post('/api/mobile/install-apk', async (req, res) => {
  const apk = resolveMobileApk();
  if (!apk) return res.status(404).json({ error: 'APK belum dibuild di mobile/build/app/outputs/flutter-apk/app-release.apk' });
  const serial = req.body?.serial || null;
  if (!serial) return res.status(400).json({ error: 'Hubungkan HP Android dulu di Connect Hub (USB atau Wireless ADB).' });
  try {
    await adb(`reverse tcp:${PORT} tcp:${PORT}`, 5000, serial).catch(() => {});
    const out = await adb(['install', '-r', apk], 300000, serial);
    await adb('shell monkey -p com.scrcpyhub.scrcpyhub_mobile -c android.intent.category.LAUNCHER 1', 8000, serial).catch(() => {});
    res.json({ success: true, output: out, message: 'ScrcpyHub Mobile APK terinstall & langsung dibuka di HP!' });
  } catch (e) {
    res.status(500).json({ success: false, error: e.message || String(e) });
  }
});

// ── WebSocket (Terminal + Logcat + Unified H.264 PC Stream & Input) ───────────
wss.on('connection', (ws, req) => {
  if (req && req.url && req.url.startsWith('/ws/pcstream')) {
    streamEngine.attachClient(ws);
    ws.on('message', (msg) => {
      try {
        const data = JSON.parse(msg.toString());
        if (data.type === 'pcstream:input' && data.payload) {
          sendPcInput(data.payload);
        }
      } catch {}
    });
    return;
  }

  let shellProcess = null;
  let logcatProcess = null;
  ws.activeSerial = null;

  ws.on('message', msg => {
    try {
      const data = JSON.parse(msg);

      if (data.type === 'select_device') {
        ws.activeSerial = data.serial || null;
        console.log(`[WS] Client targeted device serial: ${ws.activeSerial || '(none)'}`);
      }

      if (data.type === 'webcam:update-settings') {
        // Real-time webcam settings update
        if (!scrcpyProcess || !ffmpegWebcamProcess) {
          ws.send(JSON.stringify({ type: 'webcam:error', message: 'Webcam not running' }));
          return;
        }
        
        console.log('[WS] Webcam settings update requested:', data.settings);
        ws.send(JSON.stringify({ type: 'webcam:updating', message: 'Restarting webcam with new settings...' }));
        
        // Graceful restart with new settings
        restartWebcamWithSettings(ws, data.settings).catch(err => {
          console.error('[WS] Webcam restart failed:', err);
          ws.send(JSON.stringify({ type: 'webcam:error', message: err.message }));
        });
      }

      if (data.type === 'pcstream:input' && data.payload) {
        sendPcInput(data.payload);
      }

      if (data.type === 'shell_start') {
        if (shellProcess) shellProcess.kill();
        const serial = data.serial || ws.activeSerial || null;
        const spawnArgs = adbArgv(['shell'], serial);
        shellProcess = spawn(ADB, spawnArgs, { stdio: ['pipe','pipe','pipe'] });
        shellProcess.stdout.on('data', d => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type:'output', data: d.toString() })));
        shellProcess.stderr.on('data', d => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type:'error', data: d.toString() })));
        shellProcess.on('close', () => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type:'closed' })));
        ws.send(JSON.stringify({ type:'ready' }));
      }
      if (data.type === 'shell_input' && shellProcess) shellProcess.stdin.write(data.data + '\n');
      if (data.type === 'shell_close' && shellProcess) { shellProcess.kill(); shellProcess = null; }

      if (data.type === 'logcat_start') {
        if (logcatProcess) logcatProcess.kill();
        const filter = /^[\w.*:-]+$/.test(String(data.filter)) ? String(data.filter) : '*:V';
        const serial = data.serial || ws.activeSerial || null;
        const spawnArgs = adbArgv(['shell', 'logcat', '-v', 'brief', filter], serial);
        logcatProcess = spawn(ADB, spawnArgs);
        logcatProcess.stdout.on('data', d => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type:'logcat', data: d.toString() })));
        ws.send(JSON.stringify({ type:'logcat_ready' }));
      }
      if (data.type === 'logcat_stop' && logcatProcess) { logcatProcess.kill(); logcatProcess = null; }
    } catch {}
  });

  ws.on('close', () => {
    if (shellProcess) shellProcess.kill();
    if (logcatProcess) logcatProcess.kill();
  });
});

// ── Device Monitor (poll 3s) ──────────────────────────────────────────────────
let lastDeviceState = null;
let lastDeviceSig = '';
setInterval(async () => {
  if (wss.clients.size === 0) return;
  try {
    const allDevices = await listAdbDevicesDetailed();
    const readyDevices = allDevices.filter(d => d.state === 'device');
    const connected = readyDevices.length > 0;
    const sig = JSON.stringify(allDevices.map(d => `${d.serial}:${d.state}`));

    if (connected !== lastDeviceState) {
      lastDeviceState = connected;
      broadcast({ type: 'device_status', connected });
    }
    if (sig !== lastDeviceSig) {
      lastDeviceSig = sig;
      broadcast({ type: 'devices_update', devices: readyDevices, allDevices });
    }
    
    if (connected) {
      wss.clients.forEach(async (client) => {
        if (client.readyState !== WebSocket.OPEN) return;
        const serial = client.activeSerial;
        if (!serial) return;
        
        try {
          const battRaw = await adb('shell dumpsys battery', 5000, serial).catch(() => '');
          const lvlMatch = battRaw.match(/level:\s*(\d+)/i);
          const level = lvlMatch ? parseInt(lvlMatch[1], 10) : 0;
          const charging = /usb powered:\s*true|ac powered:\s*true|wireless powered:\s*true/i.test(battRaw);
          const recording = recordProcess !== null;
          client.send(JSON.stringify({ type:'battery', level, charging, recording }));
        } catch (err) {
          // Silent catch to prevent flooding logs on disconnects
        }
      });
    }
  } catch { 
    if (lastDeviceState !== false) { 
      lastDeviceState = false; 
      broadcast({ type:'device_status', connected: false }); 
    } 
  }
}, 3000);

server.listen(PORT, LAN ? '0.0.0.0' : '127.0.0.1', () => { // this PC only unless SCRCPYHUB_LAN=1
  console.log(`\n⚡ ScrcpyHub v2.0 berjalan di http://localhost:${PORT}\n`);
});
