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
const http = require('http');
const WebSocket = require('ws');
const OBSWebSocket = require('obs-websocket-js').default;
const virtualcamManager = require('./virtualcam-manager');
const { SERIAL, PACKAGE, KEYCODE, HOST, shQuote, adbArgv, isAllowedHost, isAllowedOrigin } = require('./safety');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({
  server,
  // Other websites may not open the phone shell or logcat
  verifyClient: ({ origin, req }) => isAllowedHost(req.headers.host, PORT) && isAllowedOrigin(origin, PORT)
});

const PORT = 3006;
const ADB = path.join(__dirname, '..', 'adb.exe').replace(/\\/g, '/');
const SCRCPY = path.join(__dirname, '..', 'scrcpy.exe').replace(/\\/g, '/');
let webcamClients = [];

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
      sourceUrl: `http://localhost:${PORT}/api/webcam/preview.mjpg`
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
  if (isAllowedHost(req.headers.host, PORT) && isAllowedOrigin(req.headers.origin, PORT)) return next();
  res.status(403).json({ error: 'Forbidden' });
});
app.use(express.json());
app.use((req, res, next) => { req.body ??= {}; next(); }); // Express 5 leaves it undefined without a JSON body
app.use(express.static(path.join(__dirname, 'public')));

// ── Favicon ───────────────────────────────────────────────────────────────────
app.get('/favicon.ico', (req, res) => {
  res.set('Content-Type', 'image/svg+xml');
  res.send(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#00d4ff"/><text x="50%" y="62%" font-size="18" text-anchor="middle" dominant-baseline="middle" fill="#000">⚡</text></svg>`);
});

// ── Helper: ADB ───────────────────────────────────────────────────────────────
function adb(args, timeoutMs = 10000, serial = null) {
  return new Promise((resolve, reject) => {
    execFile(ADB, adbArgv(args, serial), (err, stdout, stderr) => {
      if (err && !stdout) return reject(stderr || err.message);
      resolve(stdout.trim());
    });
  });
}

// ── Helper: broadcast WS ──────────────────────────────────────────────────────
function broadcast(data) {
  const msg = JSON.stringify(data);
  wss.clients.forEach(c => { if (c.readyState === WebSocket.OPEN) c.send(msg); });
}

// ── Device Info ───────────────────────────────────────────────────────────────
app.get('/api/device/status', async (req, res) => {});

// List all connected ADB devices
app.get('/api/devices', async (req, res) => {
  try {
    const raw = await adb('devices');
    const lines = raw.split('\n').slice(1).filter(l => l.trim());
    const devices = lines.map(line => {
      const parts = line.trim().split(/\s+/);
      return { serial: parts[0], state: parts[1] };
    }).filter(d => d.state === 'device');
    res.json({ devices });
  } catch { res.json({ devices: [] }); }
});

// Get available cameras for selected device
app.get('/api/device/cameras', async (req, res) => {
  try {
    const serial = req.query.serial || null;
    if (!serial) return res.status(400).json({ error: 'No device selected', cameras: [] });
    if (!SERIAL.test(serial)) return res.status(400).json({ error: 'Invalid device serial', cameras: [] });
    // Use scrcpy --list-cameras to get available cameras
    const raw = await new Promise((resolve) => {
      execFile(SCRCPY, ['--serial', serial, '--list-cameras'], (err, stdout, stderr) => {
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
      adb('shell dumpsys input | grep SurfaceOrientation', 10000, serial).catch(() => ''),
      adb('shell dumpsys audio | grep -E "STREAM_MUSIC:|STREAM_RING:|STREAM_ALARM:"', 10000, serial).catch(() => ''),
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
    if (orientationRaw.includes('1') || orientationRaw.includes('3')) orientation = 'landscape';
    
    // Parse audio volumes (0-15 scale typically)
    let volumeMusic = 0, volumeRing = 0, volumeAlarm = 0;
    const musicMatch = audioVolumes.match(/STREAM_MUSIC:[^\n]*?(\d+)\s*\(speaker\)/);
    const ringMatch = audioVolumes.match(/STREAM_RING:[^\n]*?(\d+)/);
    const alarmMatch = audioVolumes.match(/STREAM_ALARM:[^\n]*?(\d+)/);
    if (musicMatch) volumeMusic = parseInt(musicMatch[1]);
    if (ringMatch) volumeRing = parseInt(ringMatch[1]);
    if (alarmMatch) volumeAlarm = parseInt(alarmMatch[1]);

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
    await adb(['pull', remote, local], 10000, serial);
    await adb(`shell rm ${remote}`, 10000, serial);
    res.json({ success: true, path: local, folder: desktopPath, filename: `screenshot_${ts}.png` });
  } catch (e) { res.status(503).json({ error: e.toString() }); }
});

app.post('/api/action/brightness', async (req, res) => {
  const serial = req.body.serial || null;
  const value = req.body.value ?? 128;
  if (!Number.isInteger(value) || value < 0 || value > 255) return res.status(400).json({ error: 'Brightness must be 0-255' });
  try {
    await adb(`shell settings put system screen_brightness ${value}`, 10000, serial);
    res.json({ success: true, brightness: value });
  } catch (e) { res.status(503).json({ error: e.toString() }); }
});

app.post('/api/action/volume', async (req, res) => {
  const serial = req.body.serial || null;
  const stream = req.body.stream ?? 3;
  const value = req.body.value ?? 10;
  if (![stream, value].every(n => Number.isInteger(n) && n >= 0 && n <= 100)) return res.status(400).json({ error: 'Invalid stream or volume' });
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
    const notif = await adb('shell dumpsys notification | grep -A 5 "NotificationRecord" | head -20', 10000, serial);
    const cleaned = notif.replace(/\r/g, '').substring(0, 500);
    res.json({ success: true, notification: cleaned, message: 'Notification data retrieved' });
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

app.post('/api/action/clean-ram', async (req, res) => {
  const serial = req.body.serial || null;
  try {
    await adb('shell am kill-all', 10000, serial);
    try { await adb('shell pm trim-caches 999G', 10000, serial); } catch {} // best-effort cache trim
    res.json({ success: true, message: 'RAM cleaned & background apps killed' });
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

app.post('/api/action/brightness', async (req, res) => {
  const { value } = req.body;
  try { await adb(`shell settings put system screen_brightness ${value}`); res.json({ success: true }); }
  catch (e) { res.status(503).json({ error: e.toString() }); }
});

app.post('/api/action/volume', async (req, res) => {
  const { stream, value } = req.body;
  try { await adb(`shell media volume --stream ${stream} --set ${value}`); res.json({ success: true }); }
  catch (e) { res.status(503).json({ error: e.toString() }); }
});

app.post('/api/action/text', async (req, res) => {
  const { text } = req.body;
  try {
    if (typeof text !== 'string' || !text) return res.status(400).json({ error: 'No text' });
    await adb(`shell input text ${shQuote(text.replace(/ /g, '%s'))}`);
    res.json({ success: true });
  } catch (e) { res.status(503).json({ error: e.toString() }); }
});

// ── Screen Record ─────────────────────────────────────────────────────────────
let recordProcess = null;
app.post('/api/action/record/start', async (req, res) => {
  if (recordProcess) return res.json({ success: false, message: 'Already recording' });
  const ts = Date.now();
  const remote = `/sdcard/scrcpyhub_rec_${ts}.mp4`;
  try {
    recordProcess = { ts, remote, proc: spawn(ADB, ['shell', 'screenrecord', '--bit-rate', '4M', remote]) };
    res.json({ success: true, remote });
  } catch (e) { res.status(503).json({ error: e.toString() }); }
});

app.post('/api/action/record/stop', async (req, res) => {
  if (!recordProcess) return res.json({ success: false, message: 'Not recording' });
  const { ts, remote } = recordProcess;
  recordProcess.proc.kill('SIGINT');
  recordProcess = null;
  await new Promise(r => setTimeout(r, 2000));
  try {
    const local = path.join(os.homedir(), 'Desktop', `recording_${ts}.mp4`);
    await adb(['pull', remote, local]);
    await adb(`shell rm "${remote}"`);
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
  execFile('explorer.exe', [`/select,"${target}"`], { windowsVerbatimArguments: true }, (err) => {
    if (err) execFile('explorer.exe', [path.dirname(target)], () => {}); // fallback: just open folder
  });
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
  if (typeof apkPath !== 'string' || !apkPath) return res.status(400).json({ error: 'No APK path' });
  try { const result = await adb(['install', '-r', apkPath], 30000, serial); res.json({ success: true, result }); }
  catch (e) { res.status(503).json({ error: e.toString() }); }
});

// ── File Manager ──────────────────────────────────────────────────────────────
app.get('/api/files', async (req, res) => {
  const dir = req.query.path || '/sdcard';
  const serial = req.query.serial || null;
  try {
    const raw = await adb(`shell ls -la ${shQuote(dir)} 2>/dev/null`, 15000, serial);
    const entries = raw.split('\n').filter(l => l.trim() && !l.startsWith('total')).map(line => {
      const parts = line.trim().split(/\s+/);
      if (parts.length < 8) return null;
      const isDir = line.startsWith('d');
      const isLink = line.startsWith('l');
      const size = parseInt(parts[4]) || 0;
      const name = parts.slice(7).join(' ').split(' -> ')[0];
      if (name === '.' || name === '..') return null;
      return { name, isDir, isLink, size, perms: parts[0], date: `${parts[5]} ${parts[6]}` };
    }).filter(Boolean).sort((a,b) => {
      if (a.isDir && !b.isDir) return -1;
      if (!a.isDir && b.isDir) return 1;
      return a.name.localeCompare(b.name);
    });
    res.json({ path: dir, entries });
  } catch (e) { res.status(503).json({ error: e.toString(), entries: [] }); }
});

app.post('/api/files/pull', async (req, res) => {
  const { remotePath, serial } = req.body;
  if (typeof remotePath !== 'string' || !remotePath) return res.status(400).json({ error: 'No path' });
  const filename = path.basename(remotePath);
  const localPath = path.join(os.homedir(), 'Desktop', filename);
  try { await adb(['pull', remotePath, localPath], 30000, serial); res.json({ success: true, path: localPath }); }
  catch (e) { res.status(503).json({ error: e.toString() }); }
});

app.delete('/api/files/delete', async (req, res) => {
  const { remotePath, serial } = req.body;
  if (typeof remotePath !== 'string' || !remotePath) return res.status(400).json({ error: 'No path' });
  try { await adb(`shell rm -rf ${shQuote(remotePath)}`, 10000, serial); res.json({ success: true }); }
  catch (e) { res.status(503).json({ error: e.toString() }); }
});

// ── Wireless ADB ──────────────────────────────────────────────────────────────
app.post('/api/wireless/enable', async (req, res) => {
  const serial = req.body.serial || req.query.serial || null;
  try {
    await adb('tcpip 5555', 10000, serial);
    const ipRaw = await adb('shell ip route | grep wlan | head -1', 10000, serial).catch(() => '');
    const ipMatch = ipRaw.match(/src (\d+\.\d+\.\d+\.\d+)/);
    const ip = ipMatch ? ipMatch[1] : null;
    res.json({ success: true, ip, port: 5555 });
  } catch (e) { res.status(503).json({ error: e.toString() }); }
});

app.post('/api/wireless/connect', async (req, res) => {
  const { ip } = req.body;
  const port = Number(req.body.port || 5555);
  if (!HOST.test(String(ip)) || !Number.isInteger(port) || port < 1 || port > 65535) return res.status(400).json({ error: 'Invalid IP or port' });
  try {
    const result = await adb(['connect', `${ip}:${port}`], 15000);
    res.json({ success: result.includes('connected'), result });
  } catch (e) { res.status(503).json({ error: e.toString() }); }
});

app.post('/api/wireless/disconnect', async (req, res) => {
  const { ip } = req.body;
  const port = Number(req.body.port || 5555);
  if (!HOST.test(String(ip)) || !Number.isInteger(port) || port < 1 || port > 65535) return res.status(400).json({ error: 'Invalid IP or port' });
  try { const r = await adb(['disconnect', `${ip}:${port}`]); res.json({ success: true, result: r }); }
  catch (e) { res.status(503).json({ error: e.toString() }); }
});

// ── Scrcpy ────────────────────────────────────────────────────────────────────
let scrcpyProcess = null;
let ffmpegWebcamProcess = null;

app.post('/api/scrcpy/start', async (req, res) => {
  if (global.stopWebcamStream) {
    global.stopWebcamStream();
    global.stopWebcamStream = null;
  }
  if (scrcpyProcess) { try { scrcpyProcess.kill(); } catch {} scrcpyProcess = null; }
  if (ffmpegWebcamProcess) { try { ffmpegWebcamProcess.kill(); } catch {} ffmpegWebcamProcess = null; }
  
  const opts = req.body;
  if (opts.deviceSerial && !SERIAL.test(opts.deviceSerial)) return res.status(400).json({ error: 'Invalid device serial' });
  const args = [];
  
  // Base config (skip for camera mode since it uses different sizing args)
  if (opts.maxSize && opts.videoSource !== 'camera') args.push('--max-size', opts.maxSize);
  if (opts.bitrate) args.push('--video-bit-rate', opts.bitrate + 'M');
  if (opts.maxFps && opts.videoSource !== 'camera') args.push('--max-fps', opts.maxFps);
  if (opts.rotation !== undefined) args.push('--orientation', ['0','90','180','270'][opts.rotation]);

  
  if (opts.videoSource === 'camera') {
    // ── WEBCAM MODE: scrcpy reads camera → pipes MKV to ffmpeg → MJPEG HTTP stream for browser preview
    args.push('--video-source', 'camera');
    
    // Phase 1.2: Camera detection and fallback logic
    let cameraId = opts.cameraId !== undefined ? opts.cameraId : 0;
    try {
      const cameraList = await new Promise((resolve, reject) => {
        execFile(SCRCPY, ['--video-source=camera', `--serial=${opts.deviceSerial || ''}`, '--list-cameras'], { timeout: 5000 }, (err, stdout, stderr) => {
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
    args.push('--record=-', '--record-format=mkv');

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
      
      // Auto-reconnect: restart BOTH scrcpy and ffmpeg when camera stream fails/disconnects
      function startWebcamPipeline() {
        if (!webcamActive) return;
        console.log('[WEBCAM] Spawning scrcpy + ffmpeg streaming pipeline...');
        
        // 1. Spawn ffmpeg
        ffmpegWebcamProcess = spawn('ffmpeg', [
          '-loglevel', 'warning',
          '-f', 'matroska', '-i', 'pipe:0',
          '-f', 'mpjpeg', '-q:v', '3', '-r', '12',
          'pipe:1'
        ], { stdio: ['pipe', 'pipe', 'pipe'] });
        
        // Stream MJPEG frames to all browser preview clients
        ffmpegWebcamProcess.stdout.on('data', chunk => {
          webcamClients.forEach(c => { try { c.write(chunk); } catch {} });
        });
        
        ffmpegWebcamProcess.stderr.on('data', d => process.stdout.write(`[ffmpeg-webcam]: ${d}`));
        
        // 2. Spawn scrcpy
        scrcpyProcess = spawn(SCRCPY, args, { stdio: ['ignore', 'pipe', 'pipe'] });
        
        // Write scrcpy video output directly to ffmpeg stdin
        scrcpyProcess.stdout.on('data', chunk => {
          if (ffmpegWebcamProcess && ffmpegWebcamProcess.stdin && !ffmpegWebcamProcess.stdin.destroyed) {
            try { ffmpegWebcamProcess.stdin.write(chunk); } catch {}
          }
        });
        
        scrcpyProcess.stderr.on('data', d => process.stdout.write(`[scrcpy-cam]: ${d}`));
        
        // 3. Setup exit handlers to trigger pipeline restart
        let pipelineCleaned = false;
        function restartPipeline(origin) {
          if (pipelineCleaned || !webcamActive) return;
          pipelineCleaned = true;
          console.log(`[WEBCAM] Pipeline broke via ${origin}. Cleaning and reconnecting in 1.5s...`);
          
          // Kill processes
          if (scrcpyProcess) { try { scrcpyProcess.kill(); } catch {} scrcpyProcess = null; }
          if (ffmpegWebcamProcess) { try { ffmpegWebcamProcess.kill(); } catch {} ffmpegWebcamProcess = null; }
          
          if (origin === 'scrcpy' && !usingFallback && opts.videoSource === 'camera') {
            cameraCrashCount++;
            if (cameraCrashCount >= 2) {
              console.log('[WEBCAM] Camera source keeps failing. Falling back to Screen Mirroring (display source)...');
              usingFallback = true;
              
              // Modify args to use screen mirroring (display source)
              args.length = 0;
              args.push('--video-source', 'display');
              if (opts.deviceSerial) args.push('--serial', opts.deviceSerial);
              args.push('--no-audio', '--no-control', '--no-window');
              args.push('--record=-', '--record-format=mkv');
              
              // Broadcast fallback warning to frontend via WebSocket
              wss.clients.forEach(ws => {
                if (ws.readyState === WebSocket.OPEN) {
                  ws.send(JSON.stringify({ 
                    type: 'webcam:warning', 
                    message: '⚠️ Kamera HP diblokir sistem Android. Beralih otomatis ke Screen Mirroring! Silakan BUKA aplikasi Kamera di HP Anda.'
                  }));
                }
              });
            }
          }
          
          reconnectTimer = setTimeout(startWebcamPipeline, 1500);
        }
        
        scrcpyProcess.on('exit', () => restartPipeline('scrcpy'));
        scrcpyProcess.on('error', () => restartPipeline('scrcpy error'));
        ffmpegWebcamProcess.on('exit', () => restartPipeline('ffmpeg'));
        ffmpegWebcamProcess.on('error', () => restartPipeline('ffmpeg error'));
      }
      
      startWebcamPipeline(); // Initial start
      
      // Register cleanup for stop endpoint
      global.stopWebcamStream = () => {
        webcamActive = false;
        if (reconnectTimer) clearTimeout(reconnectTimer);
        if (scrcpyProcess) { try { scrcpyProcess.kill(); } catch {} scrcpyProcess = null; }
        if (ffmpegWebcamProcess) { try { ffmpegWebcamProcess.kill(); } catch {} ffmpegWebcamProcess = null; }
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
        flipH: false,
        flipV: false,
        zoom: 1.0
      };
      
      res.json({ success: true, mode: 'webcam', pid: scrcpyProcess.pid, obs: obsStatus });
    } catch (e) {
      if (scrcpyProcess) { scrcpyProcess.kill(); scrcpyProcess = null; }
      if (ffmpegWebcamProcess) { ffmpegWebcamProcess.kill(); ffmpegWebcamProcess = null; }
      res.status(503).json({ error: e.toString() });
    }
  } else {
    // ── MIRROR MODE: normal screen mirroring
    if (!opts.deviceSerial) {
      return res.status(400).json({ error: 'No device selected for mirroring' });
    }
    if (opts.stayAwake) args.push('-w');
    if (opts.noAudio) args.push('--no-audio');
    if (opts.fullscreen) args.push('-f');
    if (opts.record) args.push('--record', path.join(os.homedir(),'Desktop',`record_${Date.now()}.mp4`));
    if (opts.noControl) args.push('--no-control');
    if (opts.alwaysOnTop) args.push('--always-on-top');
    if (opts.borderless) args.push('--window-borderless');
    if (opts.deviceSerial) args.push('--serial', opts.deviceSerial); // Multi-device support
    try {
      scrcpyProcess = spawn(SCRCPY, args, { detached: true, stdio: 'ignore' });
      scrcpyProcess.unref();
      res.json({ success: true, mode: 'mirror', pid: scrcpyProcess.pid, args });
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

// ── Settings ──────────────────────────────────────────────────────────────────
const SETTINGS_FILE = path.join(__dirname, 'settings.json');
const defaultSettings = { theme: 'dark', accentColor: '#00d4ff', autoRefresh: true, refreshInterval: 10, notifications: true };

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
  exec('ffmpeg -version', (err, stdout) => {
    if (err) return res.json({ available: false, message: 'ffmpeg tidak ditemukan di PATH. Install ffmpeg terlebih dahulu.' });
    const ver = (stdout.match(/ffmpeg version ([\S]+)/)||['','unknown'])[1];
    res.json({ available: true, version: ver });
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

// ── Virtual Webcam Driver registration ───────────────────────────────────────
app.post('/api/webcam/register', (req, res) => {
  const { action } = req.body;
  const dll64 = path.join(__dirname, 'obs-virtualcam-module64.dll');
  const dll32 = path.join(__dirname, 'obs-virtualcam-module32.dll');
  
  if (!fs.existsSync(dll64) || !fs.existsSync(dll32)) {
    return res.status(404).json({ success: false, error: 'DLL files are missing in hub directory!' });
  }
  
  const reg32 = fs.existsSync('C:\\Windows\\SysWOW64\\regsvr32.exe') 
    ? 'C:\\Windows\\SysWOW64\\regsvr32.exe' 
    : 'regsvr32.exe';

  if (action === 'install') {
    // Register both 64-bit and 32-bit DLLs via regsvr32
    exec(`regsvr32.exe /s "${dll64}"`, (err64, stdout64, stderr64) => {
      if (err64) {
        console.error('[DRV] 64-bit registration failed:', err64.message);
        return res.status(500).json({ success: false, error: '64-bit DLL registration failed: ' + err64.message });
      }
      
      exec(`"${reg32}" /s "${dll32}"`, (err32, stdout32, stderr32) => {
        if (err32) {
          console.error('[DRV] 32-bit registration failed:', err32.message);
          return res.status(500).json({ success: false, error: '32-bit DLL registration failed: ' + err32.message });
        }
        
        // Customize the Virtual Camera Name to "ScrcpyHub Virtual Camera" in all registry paths
        const renameCmds = [
          `reg add "HKLM\\SOFTWARE\\Classes\\CLSID\\{A3FCE0F5-3493-419F-958A-ABA1250EC20B}" /ve /t REG_SZ /d "ScrcpyHub Virtual Camera" /f`,
          `reg add "HKLM\\SOFTWARE\\Classes\\CLSID\\{860BB310-5D01-11D0-BD3B-00A0C911CE86}\\Instance\\{A3FCE0F5-3493-419F-958A-ABA1250EC20B}" /v "FriendlyName" /t REG_SZ /d "ScrcpyHub Virtual Camera" /f`,
          `reg add "HKLM\\SOFTWARE\\Classes\\Wow6432Node\\CLSID\\{A3FCE0F5-3493-419F-958A-ABA1250EC20B}" /ve /t REG_SZ /d "ScrcpyHub Virtual Camera" /f`,
          `reg add "HKLM\\SOFTWARE\\Classes\\Wow6432Node\\CLSID\\{860BB310-5D01-11D0-BD3B-00A0C911CE86}\\Instance\\{A3FCE0F5-3493-419F-958A-ABA1250EC20B}" /v "FriendlyName" /t REG_SZ /d "ScrcpyHub Virtual Camera" /f`,
          `reg add "HKCU\\Software\\Classes\\CLSID\\{A3FCE0F5-3493-419F-958A-ABA1250EC20B}" /ve /t REG_SZ /d "ScrcpyHub Virtual Camera" /f`,
          `reg add "HKCU\\Software\\Classes\\CLSID\\{860BB310-5D01-11D0-BD3B-00A0C911CE86}\\Instance\\{A3FCE0F5-3493-419F-958A-ABA1250EC20B}" /v "FriendlyName" /t REG_SZ /d "ScrcpyHub Virtual Camera" /f`
        ];
        
        let completed = 0;
        let errorOccurred = false;
        
        renameCmds.forEach(cmd => {
          exec(cmd, (regErr) => {
            if (regErr) {
              console.error(`[DRV] Reg modify failed: ${cmd}`, regErr.message);
              errorOccurred = true;
            }
            completed++;
            if (completed === renameCmds.length) {
              res.json({ 
                success: !errorOccurred, 
                message: errorOccurred ? 'DLLs registered, but friendly name customization failed.' : 'ScrcpyHub Virtual Camera (32 & 64-bit) registered successfully!' 
              });
            }
          });
        });
      });
    });
  } else {
    // Unregister both DLLs and clean up registry keys
    exec(`regsvr32.exe /u /s "${dll64}"`, () => {
      exec(`"${reg32}" /u /s "${dll32}"`, () => {
        const cleanCmds = [
          `reg delete "HKLM\\SOFTWARE\\Classes\\CLSID\\{A3FCE0F5-3493-419F-958A-ABA1250EC20B}" /f`,
          `reg delete "HKLM\\SOFTWARE\\Classes\\CLSID\\{860BB310-5D01-11D0-BD3B-00A0C911CE86}\\Instance\\{A3FCE0F5-3493-419F-958A-ABA1250EC20B}" /f`,
          `reg delete "HKLM\\SOFTWARE\\Classes\\Wow6432Node\\CLSID\\{A3FCE0F5-3493-419F-958A-ABA1250EC20B}" /f`,
          `reg delete "HKLM\\SOFTWARE\\Classes\\Wow6432Node\\CLSID\\{860BB310-5D01-11D0-BD3B-00A0C911CE86}\\Instance\\{A3FCE0F5-3493-419F-958A-ABA1250EC20B}" /f`,
          `reg delete "HKCU\\Software\\Classes\\CLSID\\{A3FCE0F5-3493-419F-958A-ABA1250EC20B}" /f`,
          `reg delete "HKCU\\Software\\Classes\\CLSID\\{860BB310-5D01-11D0-BD3B-00A0C911CE86}\\Instance\\{A3FCE0F5-3493-419F-958A-ABA1250EC20B}" /v "FriendlyName" /f`
        ];
        cleanCmds.forEach(cmd => exec(cmd, () => {}));
        res.json({ success: true, message: 'ScrcpyHub Virtual Camera uninstalled and registry cleaned.' });
      });
    });
  }
});

// Check virtual camera driver status
app.get('/api/webcam/driver-status', (req, res) => {
  const dll64 = path.join(__dirname, 'obs-virtualcam-module64.dll');
  const dll32 = path.join(__dirname, 'obs-virtualcam-module32.dll');
  const exists64 = fs.existsSync(dll64);
  const exists32 = fs.existsSync(dll32);
  
  // Check Windows registry for OBS Virtual Camera CLSIDs:
  // {A3FCE0F5-3493-419F-958A-ABA1250EC20B} (OBS standalone filter CLSID), {27B05C2D-93DC-474A-A5DA-9BBA34CB2A9C} (OBS VirtualCam), or DirectShow Filter registration
  exec('reg query "HKCR\\CLSID\\{A3FCE0F5-3493-419F-958A-ABA1250EC20B}" 2>nul || reg query "HKCR\\CLSID\\{27B05C2D-93DC-474A-A5DA-9BBA34CB2A9C}" 2>nul || reg query "HKLM\\SOFTWARE\\Classes\\CLSID\\{A3FCE0F7-2A34-406F-9686-2007872A4E08}" 2>nul', (err, stdout) => {
    const registered = !err;
    res.json({
      dll64: { exists: exists64, path: dll64 },
      dll32: { exists: exists32, path: dll32 },
      registered,
      status: !exists64 ? 'missing' : registered ? 'ready' : 'unregistered',
      message: !exists64 ? 'DLL not found' : registered ? '✅ Driver installed — Virtual camera ready' : '⚠️ DLL found but not registered — click Install'
    });
  });
});

// Get list of all DirectShow capture devices (cameras) on Windows via ffmpeg dshow listing
app.get('/api/webcam/system-drivers', (req, res) => {
  exec('ffmpeg -list_devices true -f dshow -i dummy', (err, stdout, stderr) => {
    const output = (stdout || '') + (stderr || '');
    const devices = [];
    const lines = output.split('\n');
    
    lines.forEach(line => {
      const match = line.match(/"([^"]+)"\s*\((video|none)\)/i);
      if (match) {
        const name = match[1];
        const type = match[2].toLowerCase() === 'video' ? 'Video Input (Camera)' : 'DirectShow Filter';
        if (!devices.some(d => d.name === name)) {
          devices.push({ name, type });
        }
      }
    });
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
  
  // Kill existing processes
  if (scrcpyProcess) {
    scrcpyProcess.kill();
    scrcpyProcess = null;
  }
  if (ffmpegWebcamProcess) {
    ffmpegWebcamProcess.kill();
    ffmpegWebcamProcess = null;
  }
  
  // Wait for processes to fully terminate
  await new Promise(resolve => setTimeout(resolve, 500));
  
  // Build scrcpy args with new settings
  const args = ['--video-source', 'camera'];
  
  // Camera ID
  if (settings.cameraId !== undefined) {
    args.push('--camera-id', settings.cameraId);
  }
  
  // Camera size and FPS (use stored or defaults)
  const camSize = (lastWebcamSettings && lastWebcamSettings.cameraSize) || '1280x720';
  const camFps = (lastWebcamSettings && lastWebcamSettings.cameraFps) || 30;
  args.push(`--camera-size=${camSize}`, `--camera-fps=${camFps}`);
  
  // Rotation (scrcpy orientation: 0=0°, 1=90°, 2=180°, 3=270°)
  if (settings.rotation !== undefined) {
    args.push('--orientation', ['0', '90', '180', '270'][settings.rotation]);
  }
  
  args.push('--no-audio', '--no-control');
  
  // Device serial
  if (lastWebcamSettings && lastWebcamSettings.deviceSerial) {
    args.push('--serial', lastWebcamSettings.deviceSerial);
  }
  
  args.push('--record=-', '--record-format=mkv');
  
  // Start scrcpy
  console.log(`[WEBCAM] Restarting scrcpy: ${args.join(' ')}`);
  scrcpyProcess = spawn(SCRCPY, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  scrcpyProcess.stderr.on('data', d => process.stdout.write(`[scrcpy-webcam]: ${d}`));
  
  // Build ffmpeg filter chain for flip and zoom
  let filterChain = [];
  
  // Flip filters
  if (settings.flipH) filterChain.push('hflip');
  if (settings.flipV) filterChain.push('vflip');
  
  // Zoom filter (scale + crop to simulate zoom)
  if (settings.zoom && settings.zoom > 1.0) {
    const zoomFactor = settings.zoom;
    filterChain.push(`scale=iw*${zoomFactor}:ih*${zoomFactor}`);
    filterChain.push(`crop=iw/${zoomFactor}:ih/${zoomFactor}`);
  }
  
  // Build ffmpeg args
  const ffmpegArgs = [
    '-loglevel', 'warning',
    '-f', 'matroska', '-i', 'pipe:0'
  ];
  
  if (filterChain.length > 0) {
    ffmpegArgs.push('-vf', filterChain.join(','));
  }
  
  ffmpegArgs.push('-f', 'mpjpeg', '-q:v', '5', '-r', '12', 'pipe:1');
  
  console.log(`[WEBCAM] Restarting ffmpeg with filters: ${filterChain.join(',') || 'none'}`);
  ffmpegWebcamProcess = spawn('ffmpeg', ffmpegArgs, { stdio: ['pipe', 'pipe', 'pipe'] });
  
  // Pipe scrcpy → ffmpeg
  scrcpyProcess.stdout.pipe(ffmpegWebcamProcess.stdin);
  
  // Pipe ffmpeg output to all connected webcam clients
  ffmpegWebcamProcess.stdout.on('data', chunk => {
    webcamClients.forEach(c => {
      try { c.write(chunk); } catch (e) {}
    });
  });
  
  ffmpegWebcamProcess.stderr.on('data', d => {
    const msg = d.toString();
    process.stdout.write(`[ffmpeg-webcam]: ${msg}`);
  });
  
  ffmpegWebcamProcess.on('error', err => console.error('[ffmpeg-webcam] ERROR:', err));
  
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

// ── WebSocket (Terminal + Logcat) ─────────────────────────────────────────────
wss.on('connection', ws => {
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

      if (data.type === 'shell_start') {
        if (shellProcess) shellProcess.kill();
        const serial = data.serial || ws.activeSerial || null;
        const spawnArgs = serial ? ['-s', serial, 'shell'] : ['shell'];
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
        const filter = data.filter || '*:V';
        const serial = data.serial || ws.activeSerial || null;
        const spawnArgs = serial ? ['-s', serial, 'shell', 'logcat', '-v', 'brief', filter] : ['shell', 'logcat', '-v', 'brief', filter];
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
setInterval(async () => {
  if (wss.clients.size === 0) return;
  try {
    const devicesRaw = await adb('devices');
    const connected = devicesRaw.split('\n').slice(1).some(l => l.includes('\tdevice'));
    if (connected !== lastDeviceState) { 
      lastDeviceState = connected; 
      broadcast({ type:'device_status', connected }); 
    }
    
    if (connected) {
      wss.clients.forEach(async (client) => {
        if (client.readyState !== WebSocket.OPEN) return;
        const serial = client.activeSerial;
        if (!serial) return;
        
        try {
          const bRaw = await adb('shell dumpsys battery | grep level', 5000, serial).catch(() => 'level:0');
          const level = parseInt((bRaw.match(/\d+/)||['0'])[0]);
          const cRaw = await adb('shell dumpsys battery | grep "USB powered"', 5000, serial).catch(() => '');
          const recording = recordProcess !== null;
          client.send(JSON.stringify({ type:'battery', level, charging: cRaw.includes('true'), recording }));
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

server.listen(PORT, '127.0.0.1', () => { // this PC only, not the whole network
  console.log(`\n⚡ ScrcpyHub v2.0 berjalan di http://localhost:${PORT}\n`);
});
