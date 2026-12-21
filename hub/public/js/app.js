/* ── Navigation ─────────────────────────────────────────────────────────── */
document.querySelectorAll('.nav-item').forEach(item => {
  item.addEventListener('click', e => {
    e.preventDefault();
    const target = item.dataset.section;
    document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
    document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
    item.classList.add('active');
    document.getElementById('section-' + target).classList.add('active');
    if (target === 'dashboard') loadDashboard();
    if (target === 'apps') loadApps('user');
    if (target === 'files') loadFiles('/sdcard');
    if (target === 'terminal') initTerminal();
    if (target === 'launcher') updateCmdPreview();
    if (target === 'settings') loadSettings();
    if (target === 'webcam') initWebcamTab();
  });
});

/* ── Toast ──────────────────────────────────────────────────────────────── */
function toast(msg, type = 'info', duration = 3000) {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  const span = document.createElement('span');
  span.textContent = msg; // messages can carry device or server text, never HTML
  el.appendChild(span);
  document.getElementById('toast-container').appendChild(el);
  setTimeout(() => { el.classList.add('removing'); setTimeout(() => el.remove(), 300); }, duration);
}

/* ── API Helper ─────────────────────────────────────────────────────────── */
async function api(path, method = 'GET', body = null) {
  const opts = { method, headers: { 'Content-Type': 'application/json' } };
  if (body) opts.body = JSON.stringify(body);
  const res = await fetch(path, opts);
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || res.statusText);
  }
  return res.json();
}

/* ── Global Device Management ───────────────────────────────────────────── */
let selectedDeviceSerial = null;

async function loadGlobalDevices() {
  try {
    const data = await api('/api/devices');
    const select = document.getElementById('global-device-selector');
    if (!select) return;
    
    select.innerHTML = '';
    if (data.devices && data.devices.length > 0) {
      data.devices.forEach(d => {
        const opt = document.createElement('option');
        opt.value = d.serial;
        opt.textContent = `${d.serial}`;
        select.appendChild(opt);
      });
      
      if (!selectedDeviceSerial || !data.devices.some(d => d.serial === selectedDeviceSerial)) {
        selectedDeviceSerial = data.devices[0].serial;
      }
      select.value = selectedDeviceSerial;
    } else {
      selectedDeviceSerial = '';
      select.innerHTML = '<option value="">Tidak ada device terhubung</option>';
    }
    syncDisconnectButton();
    
    await updateDeviceInfo();
  } catch (e) {
    console.error('Failed to load devices:', e);
  }
}

async function switchDevice() {
  const select = document.getElementById('global-device-selector');
  if (!select) return;
  
  // Always set selectedDeviceSerial – use empty string if none selected
  selectedDeviceSerial = select.value || '';
  syncDisconnectButton();
  console.log('[DEVICE] Switched to:', selectedDeviceSerial || '(none)');
  
  // Notify websocket about target device switch
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'select_device', serial: selectedDeviceSerial }));
  }
  
  await updateDeviceInfo();
  
  // Refresh current section with new device
  const activeSection = document.querySelector('.nav-item.active')?.dataset.section;
  if (activeSection === 'dashboard') loadDashboard();
  if (activeSection === 'apps') loadApps('user');
  if (activeSection === 'files') loadFiles('/sdcard');
  if (activeSection === 'webcam' && typeof loadCameras === 'function') loadCameras();
}

// Wi-Fi devices can be disconnected from here; a USB device only by unplugging it (same rule as safety.js)
const isNetworkSerial = (serial) => /:\d+$|\._adb/.test(serial || '');

function syncDisconnectButton() {
  const btn = document.getElementById('device-disconnect-btn');
  if (!btn) return;
  const net = isNetworkSerial(selectedDeviceSerial);
  btn.disabled = !net;
  btn.title = net || !selectedDeviceSerial ? 'Putuskan device' : 'Device USB: cabut kabel untuk memutus';
}

async function disconnectDevice() {
  const serial = selectedDeviceSerial;
  if (!isNetworkSerial(serial) || !confirm(`Putuskan ${serial}?`)) return;
  try {
    const res = await api('/api/devices/disconnect', 'POST', { serial });
    if (res.success) toast(`${serial} diputus`, 'info');
    else toast(`Gagal memutus: ${res.result || serial}`, 'error');
  } catch (e) { toast('Gagal memutus: ' + e.message, 'error'); }
  await loadGlobalDevices();
}

async function updateDeviceInfo() {
  // Always call API – server will return error if no device
  try {
    const serial = selectedDeviceSerial || '';
    const info = await api(`/api/device/info?serial=${serial}`);
    document.getElementById('dash-model').textContent = info.model || 'Unknown';
    document.getElementById('dash-battery').textContent = info.battery ? `${info.battery}%` : '—';
  } catch (e) {
    console.error('Failed to update device info:', e);
    // Show error toast if device not selected
    if (e.message && e.message.includes('No device')) {
      toast('Pilih device dulu di dropdown', 'error');
    }
  }
}

/* ── WebSocket ───────────────────────────────────────────────────────────── */
let ws;
function initWS() {
  ws = new WebSocket(`ws://${location.host}`);
  ws.onopen = () => {
    if (selectedDeviceSerial && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'select_device', serial: selectedDeviceSerial }));
    }
  };
  ws.onmessage = e => {
    const data = JSON.parse(e.data);
    if (data.type === 'device_status') updateDeviceStatus(data.connected);
    if (data.type === 'battery') updateBatteryBadge(data.level, data.charging, data.recording);
    if (data.type === 'output' && termActive) appendTerm(data.data, 'output');
    if (data.type === 'error' && termActive) appendTerm(data.data, 'error');
    if (data.type === 'ready') { appendTerm('ADB Shell siap. Ketik perintah di bawah.\n', 'info'); termActive = true; document.getElementById('term-connect-btn').textContent = 'Disconnect'; }
    if (data.type === 'closed') { appendTerm('— Session ditutup\n', 'info'); termActive = false; termStarted = false; document.getElementById('term-connect-btn').textContent = 'Connect'; }
    if (data.type === 'logcat') appendLogcat(data.data);
    if (data.type === 'logcat_ready') { document.getElementById('logcat-status').textContent = '● Live'; document.getElementById('logcat-status').style.color = 'var(--green)'; }
  };
  ws.onclose = () => setTimeout(initWS, 3000);
  ws.onerror = () => {};
}
initWS();

function updateDeviceStatus(connected) {
  const dot = document.getElementById('sidebar-dot');
  const model = document.getElementById('sidebar-model');
  if (connected) {
    dot.classList.add('connected');
    if (model.textContent === 'Tidak ada device') { model.textContent = 'Device terhubung'; loadDashboard(); }
  } else {
    dot.classList.remove('connected');
    document.getElementById('device-card')?.classList.add('offline');
    model.textContent = 'Tidak ada device';
    document.getElementById('sidebar-battery').textContent = '—';
  }
}

function updateBatteryBadge(level, charging, recording) {
  const el = document.getElementById('sidebar-battery');
  el.textContent = `${level}%${charging ? ', mengisi' : ''}`;
  document.getElementById('rec-indicator').style.display = recording ? 'block' : 'none';
}

/* ── Dashboard ──────────────────────────────────────────────────────────── */
let dashInterval;
async function loadDashboard() {
  try {
    const data = await api('/api/device/info?serial=' + (selectedDeviceSerial || ''));

    document.getElementById('dash-model').textContent = `${data.brand} ${data.model}`;
    document.getElementById('dash-sub').textContent = `Android ${data.android} (SDK ${data.sdk})${data.ip ? ', IP ' + data.ip : ''}`;
    document.getElementById('dash-uptime').textContent = data.uptime ? `Uptime: ${data.uptime}` : '';
    document.getElementById('sidebar-model').textContent = data.model;

    const batt = data.battery;
    const battEl = document.getElementById('dash-battery');
    const battLabel = document.getElementById('dash-battery-label');
    battEl.textContent = `${batt}%`;
    const card = document.getElementById('device-card');
    card.classList.remove('offline');
    card.style.setProperty('--batt', Math.max(0, Math.min(100, Number(batt) || 0)) / 100); // scaleY of the screen fill
    battLabel.textContent = data.isCharging ? 'Baterai, mengisi' : 'Baterai';
    battEl.className = 'stat-value battery-value' + (batt < 20 ? ' low' : batt < 50 ? ' mid' : '');

    document.getElementById('dash-ram').textContent = `${data.ram.pct}%`;
    document.getElementById('ram-used-label').textContent = `${data.ram.used} MB used`;
    document.getElementById('ram-total-label').textContent = `${data.ram.total} MB total`;
    const ramBar = document.getElementById('ram-bar');
    ramBar.style.transform = `scaleX(${(Number(data.ram.pct) || 0) / 100})`;
    ramBar.classList.toggle('danger', data.ram.pct > 80);

    document.getElementById('dash-storage').textContent = data.storage.pct + '%';
    document.getElementById('storage-used-label').textContent = data.storage.used + ' used';
    document.getElementById('storage-total-label').textContent = data.storage.total + ' total';
    const storBar = document.getElementById('storage-bar');
    storBar.style.transform = `scaleX(${(Number(data.storage.pct) || 0) / 100})`;
    storBar.classList.toggle('danger', data.storage.pct > 80);

    // Update state toggles in Fix Center automatically
    if (data.states) updateFixCenterStates(data.states);

    // Enhanced dashboard info
    if (data.cpu) {
      document.getElementById('dash-cpu-temp').textContent = data.cpu.temp || 'N/A';
    }
    
    if (data.system) {
      document.getElementById('dash-kernel').textContent = data.system.kernel || 'N/A';
    }
    
    if (data.network) {
      document.getElementById('dash-wifi-ssid').textContent = data.network.wifi?.ssid || 'N/A';
      document.getElementById('dash-wifi-signal').textContent = data.network.wifi?.signal || 'N/A';
      document.getElementById('dash-wifi-speed').textContent = data.network.wifi?.linkSpeed || 'N/A';
    }
    
    if (data.display) {
      document.getElementById('dash-display-res').textContent = data.display.resolution || 'N/A';
      document.getElementById('dash-brightness').textContent = data.display.brightness || 'N/A';
      document.getElementById('dash-orientation').textContent = data.display.orientation || 'N/A';
    }
    
    if (data.audio) {
      document.getElementById('dash-vol-music').textContent = data.audio.volumeMusic + '/15' || '—';
      document.getElementById('dash-vol-ring').textContent = data.audio.volumeRing + '/15' || '—';
      document.getElementById('dash-vol-alarm').textContent = data.audio.volumeAlarm + '/15' || '—';
    }

    lucide.createIcons();
  } catch (e) {
    document.getElementById('dash-model').textContent = 'Tidak ada device';
    document.getElementById('dash-sub').textContent = 'Hubungkan perangkat via USB';
  }
}

/* ── Quick Actions ──────────────────────────────────────────────────────── */
async function quickAction(action) {
  const map = {
    // Existing actions
    screenshot: () => api('/api/action/screenshot', 'POST', { serial: selectedDeviceSerial }),
    wakeup: () => api('/api/action/keyevent', 'POST', { key: 'KEYCODE_WAKEUP', serial: selectedDeviceSerial }),
    lock: () => api('/api/action/keyevent', 'POST', { key: 'KEYCODE_POWER', serial: selectedDeviceSerial }),
    home: () => api('/api/action/keyevent', 'POST', { key: 'KEYCODE_HOME', serial: selectedDeviceSerial }),
    back: () => api('/api/action/keyevent', 'POST', { key: 'KEYCODE_BACK', serial: selectedDeviceSerial }),
    recent: () => api('/api/action/keyevent', 'POST', { key: 'KEYCODE_APP_SWITCH', serial: selectedDeviceSerial }),
    
    // Phase 1.3: New Quick Actions
    mute: () => api('/api/action/mute', 'POST', { serial: selectedDeviceSerial }),
    airplane: () => api('/api/action/airplane', 'POST', { serial: selectedDeviceSerial }),
    flashlight: () => api('/api/action/flashlight', 'POST', { serial: selectedDeviceSerial }),
    music: () => api('/api/action/open-app', 'POST', { serial: selectedDeviceSerial, app: 'music' }),
    'camera-app': () => api('/api/action/open-app', 'POST', { serial: selectedDeviceSerial, app: 'camera' }),
    browser: () => api('/api/action/open-app', 'POST', { serial: selectedDeviceSerial, app: 'browser' }),
    'settings-app': () => api('/api/action/open-app', 'POST', { serial: selectedDeviceSerial, app: 'settings' }),
    'clear-cache': () => api('/api/action/clear-cache', 'POST', { serial: selectedDeviceSerial }),
    'copy-notification': () => api('/api/action/copy-notification', 'POST', { serial: selectedDeviceSerial }),
    // Phase 2.4: Additional actions
    mirror: () => api('/api/scrcpy/start', 'POST', { maxSize: 720, bitrate: 8, maxFps: 60, rotation: 0, videoSource: 'display', deviceSerial: selectedDeviceSerial, stayAwake: true, noAudio: false, fullscreen: false, alwaysOnTop: false, borderless: false, noControl: false, record: false }),
    'min-brightness': () => api('/api/action/min-brightness', 'POST', { serial: selectedDeviceSerial }),
    'max-brightness': () => api('/api/action/max-brightness', 'POST', { serial: selectedDeviceSerial }),
    'clean-ram': () => api('/api/action/clean-ram', 'POST', { serial: selectedDeviceSerial }),
    'restart-ui': () => api('/api/action/restart-ui', 'POST', { serial: selectedDeviceSerial }),
    'dev-options': () => api('/api/action/dev-options', 'POST', { serial: selectedDeviceSerial }),
    hotspot: () => api('/api/action/hotspot', 'POST', { serial: selectedDeviceSerial }),
    rotate: () => api('/api/action/force-rotate', 'POST', { serial: selectedDeviceSerial })
  };
  try {
    const res = await map[action]();
    if (action === 'screenshot' && res.success) {
      // Toast interaktif dengan tombol buka folder
      showFileToast(`Screenshot: ${res.filename}`, res.path, res.folder);
      loadSavedFiles(); // refresh panel saved files
    }
    else if (res.success) toast(res.message || 'Berhasil', 'success', 2000);
  } catch (e) { toast('Device tidak terhubung: ' + e.message, 'error'); }
}

async function sendText() {
  const text = document.getElementById('quick-text-input').value;
  if (!text) return;
  try { await api('/api/action/text', 'POST', { text, serial: selectedDeviceSerial }); toast('Teks terkirim ke HP', 'success'); document.getElementById('quick-text-input').value = ''; }
  catch (e) { toast('Gagal kirim teks: ' + e.message, 'error'); }
}

async function sendKey(keycode) {
  try { await api('/api/action/keyevent', 'POST', { key: keycode, serial: selectedDeviceSerial }); toast(`▶ ${keycode}`, 'info', 1000); }
  catch (e) { toast('Device tidak terhubung', 'error'); }
}

async function rebootDevice(mode) {
  if (!confirm(`Reboot ke mode "${mode}"?`)) return;
  try { await api('/api/action/reboot', 'POST', { mode, serial: selectedDeviceSerial }); toast(`Rebooting ke ${mode}...`, 'info'); }
  catch (e) { toast('Gagal reboot: ' + e.message, 'error'); }
}

async function setBrightness(val) {
  try { await api('/api/action/brightness', 'POST', { value: parseInt(val), serial: selectedDeviceSerial }); toast(`Brightness: ${val}`, 'success', 1000); }
  catch { toast('Gagal set brightness', 'error'); }
}

async function setVolume(stream, val) {
  try { await api('/api/action/volume', 'POST', { stream, value: parseInt(val), serial: selectedDeviceSerial }); toast(`Volume: ${val}`, 'info', 1000); }
  catch { toast('Gagal set volume', 'error'); }
}

async function toggleFlashlight() {
  try { 
    await api('/api/action/flashlight', 'POST', { serial: selectedDeviceSerial }); 
    toast('Flashlight toggled', 'success', 1000); 
  } catch (e) { toast('Gagal toggle flashlight: ' + e.message, 'error'); }
}

async function toggleHotspot() {
  try { 
    const res = await api('/api/action/hotspot', 'POST', { serial: selectedDeviceSerial }); 
    toast(`Hotspot ${res.state === 'on' ? 'aktif' : 'nonaktif'}`, 'success', 2000); 
  } catch (e) { toast('Gagal toggle hotspot: ' + e.message, 'error'); }
}

async function forceRotate() {
  try { 
    const res = await api('/api/action/force-rotate', 'POST', { serial: selectedDeviceSerial }); 
    toast(`${res.message || 'Screen rotated'}`, 'success', 1000); 
  } catch (e) { toast('Gagal rotate: ' + e.message, 'error'); }
}

/* ── Screen Record ───────────────────────────────────────────────────────── */
let isRecording = false;
async function toggleRecord() {
  const btn = document.getElementById('qa-record');
  if (!isRecording) {
    try {
      await api('/api/action/record/start', 'POST', { serial: selectedDeviceSerial });
      isRecording = true;
      btn.innerHTML = '<i data-lucide="square"></i> Stop Rec';
      btn.classList.add('recording');
      document.getElementById('rec-indicator').style.display = 'block';
      toast('Recording dimulai', 'info');
      lucide.createIcons();
    } catch (e) { toast('Gagal mulai recording: ' + e.message, 'error'); }
  } else {
    try {
      toast('Menghentikan recording...', 'info');
      const res = await api('/api/action/record/stop', 'POST', { serial: selectedDeviceSerial });
      isRecording = false;
      btn.innerHTML = '<i data-lucide="video"></i> Record';
      btn.classList.remove('recording');
      document.getElementById('rec-indicator').style.display = 'none';
      if (res.success) { showFileToast(`Video: ${res.path.split('\\').pop()}`, res.path, null); loadSavedFiles(); }
      lucide.createIcons();
    } catch (e) { toast('Gagal stop recording: ' + e.message, 'error'); }
  }
}

/* ── Open Folder ─────────────────────────────────────────────────────────── */
function showFileToast(msg, filePath, folderPath) {
  const el = document.createElement('div');
  el.className = 'toast file';
  const span = document.createElement('span');
  span.textContent = msg;
  const actions = document.createElement('div');
  actions.className = 'toast-actions';
  actions.append(actionButton('Buka folder', () => openFolder(folderPath || filePath)),
                 actionButton('Buka file', () => openFolder(filePath)));
  el.append(span, actions);
  document.getElementById('toast-container').appendChild(el);
  setTimeout(() => { el.classList.add('removing'); setTimeout(() => el.remove(), 300); }, 8000);
}

// A button whose click calls a function: names and paths never pass through HTML or JS strings
function actionButton(label, onClick, extraClass = '') {
  const b = document.createElement('button');
  b.className = `app-action-btn ${extraClass}`.trim();
  b.textContent = label;
  b.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
  return b;
}

async function openFolder(filePath) {
  try { await api('/api/open-folder', 'POST', { filePath }); }
  catch (e) { toast('Gagal buka folder: ' + e.message, 'error'); }
}

async function openDesktopFolder() {
  const desktopPath = (await api('/api/settings')).desktopPath || 'C:\\Users';
  try { await api('/api/open-folder', 'POST', { filePath: desktopPath }); }
  catch { // fallback
    toast('Membuka Desktop...', 'info');
    api('/api/open-folder', 'POST', { filePath: '%USERPROFILE%\\Desktop' }).catch(()=>{});
  }
}

async function loadSavedFiles() {
  const container = document.getElementById('saved-files-card');
  const list = document.getElementById('saved-files-list');
  if (!container || !list) return;
  try {
    const res = await api('/api/saved-files');
    if (!res.files || !res.files.length) { container.style.display = 'none'; return; }
    container.style.display = 'block';
    list.replaceChildren(...res.files.map(f => {
      const row = document.createElement('div');
      row.className = 'saved-file-item';
      row.innerHTML = `<span class="saved-file-icon">${getFileIcon(f.name)}</span><span class="saved-file-name"></span><span class="saved-file-size"></span>`;
      row.querySelector('.saved-file-name').textContent = f.name;
      row.querySelector('.saved-file-size').textContent = formatBytes(f.size);
      const open = actionButton('', () => openFolder(f.path));
      open.title = 'Buka di Explorer';
      open.innerHTML = '<i data-lucide="folder-open"></i>';
      row.appendChild(open);
      return row;
    }));
    lucide.createIcons();
  } catch { container.style.display = 'none'; }
}

/* ── Fix Center ─────────────────────────────────────────────────────────── */
async function applyFix(name, label) {
  toast(`Menerapkan: ${label}...`, 'info', 2000);
  try {
    await api(`/api/fix/${name}`, 'POST', { serial: selectedDeviceSerial });
    toast(`${label} berhasil`, 'success', 4000);
    // Reload dashboard to update setting states
    loadDashboard();
  } catch (e) { toast(`Gagal: ${e.message}`, 'error'); }
}

async function toggleFix(feature) {
  const card = document.getElementById(`fix-${feature}`);
  if (!card) return;
  const isActive = card.classList.contains('active');
  
  // Map feature key to ON/OFF fix action endpoints
  const map = {
    'auto-rotate': isActive ? 'auto-rotate-off' : 'auto-rotate-on',
    'dark-mode': isActive ? 'dark-mode-off' : 'dark-mode-on',
    'auto-brightness': isActive ? 'auto-brightness-off' : 'auto-brightness-on',
    'immersive': isActive ? 'immersive-off' : 'immersive-on',
    'show-touches': isActive ? 'show-touches-off' : 'show-touches-on',
    'haptic': isActive ? 'haptic-off' : 'haptic-on',
    'location': isActive ? 'gps-off' : 'gps-on',
    'pointer-location': isActive ? 'pointer-location-off' : 'pointer-location-on',
    'battery-saver': isActive ? 'battery-saver-off' : 'battery-saver-on',
    'wifi': isActive ? 'disable-wifi' : 'enable-wifi',
    'bluetooth': isActive ? 'disable-bluetooth' : 'enable-bluetooth',
    'mobile-data': isActive ? 'disable-data' : 'enable-data',
    'nfc': isActive ? 'disable-nfc' : 'enable-nfc',
    'hotspot': isActive ? 'hotspot-off' : 'hotspot-on',
    'airplane': isActive ? 'airplane-off' : 'airplane-on'
  };
  
  const action = map[feature];
  toast(`Mengubah status ${card.querySelector('.fix-title').textContent}...`, 'info', 1500);
  
  try {
    await api(`/api/fix/${action}`, 'POST', { serial: selectedDeviceSerial });
    card.classList.toggle('active', !isActive);
    toast('Berhasil diubah', 'success', 2000);
  } catch (e) {
    toast('Gagal: ' + e.message, 'error');
  }
}

function updateFixCenterStates(states) {
  if (!states) return;
  
  const mapping = {
    'auto-rotate': states.rotate,
    'dark-mode': states.darkMode,
    'auto-brightness': states.autoBrightness,
    'immersive': false, // system policy control state is write-only/complex to read
    'show-touches': states.showTouches,
    'haptic': states.haptic,
    'location': states.location,
    'pointer-location': false,
    'battery-saver': states.batterySaver,
    'wifi': states.wifi,
    'bluetooth': states.bluetooth,
    'mobile-data': states.mobileData,
    'nfc': false,
    'hotspot': states.hotspot,
    'airplane': states.airplane
  };
  
  Object.keys(mapping).forEach(feature => {
    const el = document.getElementById(`fix-${feature}`);
    if (el && mapping[feature] !== undefined && mapping[feature] !== false) {
      el.classList.toggle('active', !!mapping[feature]);
    }
  });
}

/* ── App Manager ─────────────────────────────────────────────────────────── */
let allApps = [], currentAppType = 'user';

async function loadApps(type = 'user', btn = null) {
  currentAppType = type;
  if (btn) { document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active')); btn.classList.add('active'); }
  const list = document.getElementById('app-list');
  list.innerHTML = '<div class="empty-state"><div class="loading"></div><p>Memuat daftar aplikasi...</p></div>';
  document.getElementById('app-count').textContent = '';
  try {
    const res = await api(`/api/apps?type=${type}&serial=${selectedDeviceSerial || ''}`);
    allApps = res.apps;
    renderApps(allApps);
  } catch (e) {
    list.innerHTML = '<div class="empty-state error">Gagal memuat apps. Pastikan device terhubung.</div>';
  }
}

function renderApps(apps) {
  const list = document.getElementById('app-list');
  document.getElementById('app-count').textContent = `${apps.length} aplikasi`;
  if (!apps.length) { list.innerHTML = '<div class="empty-state">Tidak ada aplikasi ditemukan</div>'; return; }
  list.innerHTML = apps.map(app => {
    const name = app.package.split('.').slice(-2).join('.');
    const initials = app.package.split('.').pop().substring(0,2).toUpperCase();
    return `<div class="app-item">
      <div class="app-avatar">${initials}</div>
      <div class="app-name"><strong title="${app.package}">${name}</strong><span>${app.package}</span></div>
      <div class="app-actions">
        <button class="app-action-btn" onclick="forceStop('${app.package}')">Force Stop</button>
        <button class="app-action-btn" onclick="clearData('${app.package}')">Clear</button>
        <button class="app-action-btn danger" onclick="uninstallApp('${app.package}')">Uninstall</button>
      </div>
    </div>`;
  }).join('');
}

function filterApps(q) { renderApps(allApps.filter(a => a.package.toLowerCase().includes(q.toLowerCase()))); }
function refreshApps() { loadApps(currentAppType); }

async function uninstallApp(pkg) {
  if (!confirm(`Uninstall ${pkg}?`)) return;
  toast(`Uninstalling ${pkg}...`, 'info');
  try { await api(`/api/apps/${encodeURIComponent(pkg)}/uninstall`, 'POST', { serial: selectedDeviceSerial }); toast(`${pkg} diuninstall`, 'success'); refreshApps(); }
  catch (e) { toast(`Gagal: ${e.message}`, 'error'); }
}
async function forceStop(pkg) {
  try { await api(`/api/apps/${encodeURIComponent(pkg)}/force-stop`, 'POST', { serial: selectedDeviceSerial }); toast(`⏹ Force stopped: ${pkg}`, 'success', 2000); }
  catch (e) { toast('Gagal: ' + e.message, 'error'); }
}
async function clearData(pkg) {
  if (!confirm(`Clear data ${pkg}?`)) return;
  try { await api(`/api/apps/${encodeURIComponent(pkg)}/clear`, 'POST', { serial: selectedDeviceSerial }); toast(`Data cleared: ${pkg}`, 'success'); }
  catch (e) { toast('Gagal: ' + e.message, 'error'); }
}

// APK Drag & Drop
const dropZone = document.getElementById('apk-drop-zone');
if (dropZone) {
  dropZone.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('dragover'); });
  dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
  dropZone.addEventListener('drop', e => { e.preventDefault(); dropZone.classList.remove('dragover'); const f = e.dataTransfer.files[0]; if (f) installApk(f); });
}

async function installApk(file) {
  if (!file?.name.endsWith('.apk')) { toast('Pilih file .apk yang valid', 'error'); return; }
  toast(`Installing ${file.name}...`, 'info', 8000);
  try { await api('/api/apps/install', 'POST', { apkPath: file.path }); toast(`${file.name} berhasil diinstall`, 'success'); }
  catch (e) { toast(`Gagal: ${e.message}`, 'error'); }
}

/* ── File Manager ────────────────────────────────────────────────────────── */
let currentPath = '/sdcard';
let pathHistory = [];

async function loadFiles(path) {
  currentPath = path;
  document.getElementById('fm-breadcrumb').textContent = path;
  const list = document.getElementById('file-list');
  list.innerHTML = '<div class="empty-state"><div class="loading"></div><p>Memuat...</p></div>';
  try {
    const res = await api(`/api/files?path=${encodeURIComponent(path)}&serial=${selectedDeviceSerial || ''}`);
    if (!res.entries.length) { list.innerHTML = '<div class="empty-state">Folder kosong</div>'; return; }
    list.replaceChildren(...res.entries.map(entry => {
      const full = `${path.replace(/\/+$/, '')}/${entry.name}`;
      const row = document.createElement('div');
      row.className = 'file-item';
      row.innerHTML = `<div class="file-icon ${entry.isDir ? 'dir' : 'file'}">${entry.isDir ? '<i data-lucide="folder"></i>' : getFileIcon(entry.name)}</div>
        <div class="file-name"></div><div class="file-meta"></div><div class="file-actions"></div>`;
      row.querySelector('.file-name').textContent = entry.name;
      row.querySelector('.file-meta').textContent = entry.isDir ? '' : formatBytes(entry.size);
      if (entry.isDir) row.addEventListener('click', () => navigateTo(full));
      const actions = row.querySelector('.file-actions');
      if (!entry.isDir) actions.appendChild(actionButton('Download', () => pullFile(full)));
      actions.appendChild(actionButton('Delete', () => deleteFile(full, entry.name), 'danger'));
      return row;
    }));
    lucide.createIcons();
  } catch (e) { list.innerHTML = `<div class="empty-state error">Gagal: ${e.message}</div>`; }
}

function getFileIcon(name) {
  const ext = name.split('.').pop().toLowerCase();
  const icons = { mp4:'film', avi:'film', mkv:'film', mp3:'music', wav:'music', jpg:'image', jpeg:'image', png:'image', gif:'image', pdf:'file-text', apk:'package', zip:'file-archive', txt:'file-text', json:'file-code', xml:'file-code' };
  return `<i data-lucide="${icons[ext] || 'file'}"></i>`;
}

function formatBytes(b) {
  if (!b) return '';
  if (b < 1024) return b + ' B';
  if (b < 1048576) return (b/1024).toFixed(1) + ' KB';
  if (b < 1073741824) return (b/1048576).toFixed(1) + ' MB';
  return (b/1073741824).toFixed(1) + ' GB';
}

function navigateTo(path) { pathHistory.push(currentPath); loadFiles(path); }
function navigateBack() {
  if (pathHistory.length) { loadFiles(pathHistory.pop()); }
  else {
    const parts = currentPath.split('/').filter(Boolean);
    if (parts.length > 1) { parts.pop(); loadFiles('/' + parts.join('/')); }
  }
}
function refreshFiles() { loadFiles(currentPath); }

async function pullFile(remotePath) {
  toast('⬇️ Mendownload file...', 'info');
  try { const r = await api('/api/files/pull', 'POST', { remotePath, serial: selectedDeviceSerial }); toast(`Disimpan ke Desktop: ${r.path.split('\\').pop()}`, 'success', 5000); }
  catch (e) { toast('Gagal download: ' + e.message, 'error'); }
}

async function deleteFile(remotePath, name) {
  if (!confirm(`Hapus "${name}"?`)) return;
  try { await api('/api/files/delete', 'DELETE', { remotePath, serial: selectedDeviceSerial }); toast(`"${name}" dihapus`, 'success'); refreshFiles(); }
  catch (e) { toast('Gagal hapus: ' + e.message, 'error'); }
}

/* ── Logcat ──────────────────────────────────────────────────────────────── */
let logcatActive = false;
let logBuffer = [];
const MAX_LOG_LINES = 500;

function toggleLogcat() {
  const btn = document.getElementById('btn-logcat-toggle');
  if (!logcatActive) {
    const level = document.getElementById('logcat-level').value;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'logcat_start', filter: level }));
      logcatActive = true;
      btn.innerHTML = '<i data-lucide="square"></i> Stop';
      btn.classList.add('btn-danger');
      lucide.createIcons();
    }
  } else {
    if (ws) ws.send(JSON.stringify({ type: 'logcat_stop' }));
    logcatActive = false;
    btn.innerHTML = '<i data-lucide="play"></i> Start';
    btn.classList.remove('btn-danger');
    document.getElementById('logcat-status').textContent = '● Stopped';
    document.getElementById('logcat-status').style.color = 'var(--text-muted)';
    lucide.createIcons();
  }
}

function appendLogcat(text) {
  const out = document.getElementById('logcat-output');
  const filterTag = document.getElementById('logcat-filter-tag').value.toLowerCase();
  const lines = text.split('\n').filter(l => l.trim());
  lines.forEach(line => {
    if (filterTag && !line.toLowerCase().includes(filterTag)) return;
    const div = document.createElement('div');
    div.className = 'term-line ' + getLogLevel(line);
    div.textContent = line;
    out.appendChild(div);
    logBuffer.push(line);
  });
  if (logBuffer.length > MAX_LOG_LINES) {
    logBuffer = logBuffer.slice(-MAX_LOG_LINES);
    const children = out.children;
    while (children.length > MAX_LOG_LINES) out.removeChild(children[0]);
  }
  out.scrollTop = out.scrollHeight;
}

function getLogLevel(line) {
  const m = line.match(/^[A-Z]\/|^\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d+ +\d+ +\d+ ([A-Z]) /);
  if (!m) return 'log-V';
  const lvl = m[1] || m[0].trim().replace('/','');
  const map = { V:'log-V', D:'log-D', I:'log-I', W:'log-W', E:'log-E', F:'log-F' };
  return map[lvl] || 'log-V';
}

function clearLogcat() { document.getElementById('logcat-output').innerHTML = '<div class="term-line info">Cleared</div>'; logBuffer = []; }
function downloadLog() {
  const blob = new Blob([logBuffer.join('\n')], { type: 'text/plain' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = `logcat_${Date.now()}.txt`; a.click();
}

/* ── Wireless ADB ─────────────────────────────────────────────────────────── */
async function enableWireless() {
  toast('Mengaktifkan wireless ADB...', 'info');
  try {
    const res = await api('/api/wireless/enable', 'POST', { serial: selectedDeviceSerial });
    if (res.ip) {
      document.getElementById('wireless-ip-result').style.display = 'block';
      document.getElementById('wireless-ip-text').textContent = res.ip;
      document.getElementById('connect-ip').value = res.ip;
      toast(`Wireless aktif. IP: ${res.ip}:5555`, 'success', 6000);
    } else toast('Gagal dapat IP. Pastikan HP terhubung ke WiFi.', 'error');
  } catch (e) { toast('Gagal: ' + e.message, 'error'); }
}

async function connectWireless() {
  const ip = document.getElementById('connect-ip').value.trim();
  const port = document.getElementById('connect-port').value.trim() || '5555';
  if (!ip) { toast('Masukkan IP address', 'error'); return; }
  toast(`Connecting ke ${ip}:${port}...`, 'info');
  try {
    const res = await api('/api/wireless/connect', 'POST', { ip, port: parseInt(port) });
    if (res.success) toast(`Terhubung ke ${ip}:${port}`, 'success', 5000);
    else toast(`Gagal: ${res.result}`, 'error');
  } catch (e) { toast('Gagal: ' + e.message, 'error'); }
}

async function disconnectWireless() {
  const ip = document.getElementById('connect-ip').value.trim() || ''; 
  const port = document.getElementById('connect-port').value.trim() || '5555';
  try { await api('/api/wireless/disconnect', 'POST', { ip, port }); toast('Disconnected', 'info'); }
  catch (e) { toast('Gagal: ' + e.message, 'error'); }
}

/* ── Scrcpy Launcher ─────────────────────────────────────────────────────── */
let rotation = 0;
const options = { stayAwake: true, noAudio: false, fullscreen: false, alwaysOnTop: false, borderless: false, noControl: false, record: false };

document.getElementById('rotation-group')?.querySelectorAll('.toggle-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.getElementById('rotation-group').querySelectorAll('.toggle-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active'); rotation = parseInt(btn.dataset.val); updateCmdPreview();
  });
});

document.getElementById('options-group')?.querySelectorAll('.toggle-btn').forEach(btn => {
  btn.addEventListener('click', () => { btn.classList.toggle('active'); options[btn.dataset.opt] = btn.classList.contains('active'); updateCmdPreview(); });
});

function updateCmdPreview() {
  const res = document.getElementById('slider-res')?.value || 720;
  const br = document.getElementById('slider-br')?.value || 8;
  const fps = document.getElementById('slider-fps')?.value || 60;
  const rots = ['0','90','180','270'];
  let cmd = `scrcpy --max-size ${res} --video-bit-rate ${br}M --max-fps ${fps} --orientation ${rots[rotation]}`;
  if (options.stayAwake) cmd += ' -w';
  if (options.noAudio) cmd += ' --no-audio';
  if (options.fullscreen) cmd += ' -f';
  if (options.alwaysOnTop) cmd += ' --always-on-top';
  if (options.borderless) cmd += ' --window-borderless';
  if (options.noControl) cmd += ' --no-control';
  if (options.record) cmd += ' --record record.mp4';
  if (selectedDeviceSerial) cmd += ` --serial ${selectedDeviceSerial}`;
  const el = document.getElementById('scrcpy-cmd-preview');
  if (el) el.textContent = cmd;
  const prev = document.getElementById('mirror-preview');
  if (prev) {
    prev.dataset.rot = String(rotation);
    document.getElementById('mirror-spec-res').textContent = `${res}p`;
    document.getElementById('mirror-spec-fps').textContent = `${fps} fps`;
  }
}

async function launchScrcpy() {
  const body = {
    maxSize: parseInt(document.getElementById('slider-res').value),
    bitrate: parseInt(document.getElementById('slider-br').value),
    maxFps: parseInt(document.getElementById('slider-fps').value),
    rotation,
    videoSource: 'display',
    deviceSerial: selectedDeviceSerial,
    ...options
  };
  try {
    const res = await api('/api/scrcpy/start', 'POST', body);
    document.getElementById('btn-stop').classList.add('visible');
    document.getElementById('scrcpy-status-dot').classList.add('connected');
    document.getElementById('scrcpy-status-text').textContent = `Berjalan (PID: ${res.pid})`;
    toast('Scrcpy berhasil dijalankan', 'success');
  } catch (e) { toast('Gagal launch scrcpy: ' + e.message, 'error'); }
}

async function registerWebcamDriver(action) {
  toast(`${action === 'install' ? 'Menginstal' : 'Menghapus'} Driver Webcam...`, 'info', 2000);
  try {
    const res = await api('/api/webcam/register', 'POST', { action });
    if (res.success) toast(`Driver Webcam berhasil ${action === 'install' ? 'diinstal' : 'dihapus'}`, 'success', 5000);
    else toast('Gagal: ' + res.error, 'error');
  } catch (e) { toast('Gagal: ' + e.message, 'error'); }
}

async function stopScrcpy() {
  try {
    await api('/api/scrcpy/stop', 'POST');
    document.getElementById('btn-stop').classList.remove('visible');
    document.getElementById('scrcpy-status-dot').classList.remove('connected');
    document.getElementById('scrcpy-status-text').textContent = 'Tidak berjalan';
    toast('Scrcpy dihentikan', 'info');
  } catch (e) { toast('Gagal: ' + e.message, 'error'); }
}

/* ── Webcam Tab ─────────────────────────────────────────────── */
let webcamRunning = false;

// initWebcamTab is defined in webcam.js to avoid duplicate conflict


async function testOBSConnection() {
  try {
    const res = await api('/api/obs/connect', 'POST');
    if (res.success) {
      toast('OBS terhubung', 'success');
      checkOBSStatus();
    }
  } catch (e) {
    toast('Gagal terhubung ke OBS: ' + e.message, 'error', 6000);
    const txt = document.getElementById('obs-status-text');
    if (txt) txt.innerHTML = `<strong>Tidak terhubung</strong><br><span style="font-size:10px">Pastikan OBS Studio berjalan & WebSocket aktif</span>`;
  }
}

async function checkOBSStatus() {
  try {
    const res = await api('/api/obs/status');
    const dot = document.getElementById('obs-status-dot');
    const txt = document.getElementById('obs-status-text');
    if (dot && txt) {
      if (res.connected) {
        dot.classList.add('connected');
        txt.textContent = res.virtualCamActive ? 'Terhubung (Virtual Cam aktif)' : 'Terhubung';
        txt.style.color = 'var(--green)';
      } else {
        dot.classList.remove('connected');
        txt.textContent = 'Tidak terhubung';
        txt.style.color = 'var(--text-muted)';
      }
    }
  } catch (e) {
    console.error('Failed to check OBS status:', e);
  }
}

function updateWebcamPreview() {
  const camId = document.getElementById('wc-camera-id')?.value || '0';
  const res = document.getElementById('wc-resolution')?.value || '1920x1080';
  const fps = document.getElementById('wc-fps')?.value || '30';
  const cmd = `scrcpy --video-source=camera --camera-id=${camId} --camera-size=${res} --camera-fps=${fps} --no-audio --no-window --record=- --record-format=mkv | ffmpeg -f matroska -i - -f mpjpeg -q:v 5 -r 12 -`;
  const el = document.getElementById('wc-cmd-preview');
  if (el) el.textContent = cmd;
}

async function launchWebcam() {
  const ffmpegCheck = await api('/api/check/ffmpeg').catch(() => ({ available: false }));
  if (!ffmpegCheck.available) {
    toast('ffmpeg tidak tersedia. Install ffmpeg dan tambahkan ke PATH dulu.', 'error', 6000);
    return;
  }
  const body = {
    maxSize: 1080, bitrate: 8,
    maxFps: parseInt(document.getElementById('wc-fps').value),
    rotation: 0,
    videoSource: 'camera',
    cameraId: parseInt(document.getElementById('wc-camera-id').value),
    cameraSize: document.getElementById('wc-resolution').value,
    cameraFps: parseInt(document.getElementById('wc-fps').value)
  };
  try {
    const res = await api('/api/scrcpy/start', 'POST', body);
    webcamRunning = true;
    document.getElementById('btn-webcam-stop').classList.add('visible');
    document.getElementById('webcam-status-dot').classList.add('connected');
    document.getElementById('webcam-status-text').textContent = `Webcam aktif (PID: ${res.pid})`;
    
    // Show preview image inside the browser
    const pContainer = document.getElementById('wc-preview-container');
    const pImg = document.getElementById('wc-preview-img');
    if (pContainer && pImg) {
      pContainer.style.display = 'block';
      pImg.src = `/api/webcam/preview.mjpg?t=${Date.now()}`;
    }
    
    // Display OBS automation result
    if (res.obs) {
      if (res.obs.virtualCamStarted) {
        toast('Webcam aktif. OBS Virtual Camera siap digunakan di Zoom/Discord.', 'success', 5000);
      } else if (res.obs.connected) {
        toast('Webcam aktif. OBS terhubung tapi Virtual Camera gagal start. Cek OBS Studio.', 'warning', 5000);
      } else {
        toast('Webcam aktif. Preview tersedia, tapi OBS tidak terhubung.', 'info', 5000);
      }
      checkOBSStatus();
    } else {
      toast('Webcam aktif. Preview tersedia di browser.', 'success', 5000);
    }
  } catch (e) { toast('Gagal start webcam: ' + e.message, 'error'); }
}

async function stopWebcam() {
  try {
    await api('/api/scrcpy/stop', 'POST');
    webcamRunning = false;
    document.getElementById('btn-webcam-stop').classList.remove('visible');
    document.getElementById('webcam-status-dot').classList.remove('connected');
    document.getElementById('webcam-status-text').textContent = 'Tidak aktif';
    
    // Hide preview image inside the browser
    const pContainer = document.getElementById('wc-preview-container');
    const pImg = document.getElementById('wc-preview-img');
    if (pContainer && pImg) {
      pContainer.style.display = 'none';
      pImg.src = '';
    }
    
    toast('Webcam dihentikan', 'info');
  } catch (e) { toast('Gagal stop webcam: ' + e.message, 'error'); }
}

/* ── Terminal ─────────────────────────────────────────────────────────────── */
let termActive = false, termStarted = false;
let cmdHistory = [], histIdx = -1;

function initTerminal() { /* ready on click */ }

function toggleTerminal() {
  if (!termStarted) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'shell_start' }));
      termStarted = true;
    } else toast('WebSocket tidak terhubung', 'error');
  } else {
    if (ws) ws.send(JSON.stringify({ type: 'shell_close' }));
    termActive = false; termStarted = false;
    document.getElementById('term-connect-btn').textContent = 'Connect';
    appendTerm('— Session ditutup\n', 'info');
  }
}

function appendTerm(text, type = 'output') {
  const out = document.getElementById('terminal-output');
  const div = document.createElement('div');
  div.className = 'term-line' + (type !== 'output' ? ' ' + type : '');
  div.textContent = text;
  out.appendChild(div);
  out.scrollTop = out.scrollHeight;
}

function handleTermInput(e) {
  if (e.key === 'Enter') {
    const inp = document.getElementById('terminal-input');
    const cmd = inp.value.trim();
    if (!cmd) return;
    if (!termActive) { toast('Klik "Connect" dulu', 'warning'); return; }
    cmdHistory.unshift(cmd); histIdx = -1;
    appendTerm(`$ ${cmd}`, 'prompt');
    ws.send(JSON.stringify({ type: 'shell_input', data: cmd }));
    inp.value = '';
  }
  if (e.key === 'ArrowUp') { histIdx = Math.min(histIdx+1, cmdHistory.length-1); document.getElementById('terminal-input').value = cmdHistory[histIdx]||''; }
  if (e.key === 'ArrowDown') { histIdx = Math.max(histIdx-1,-1); document.getElementById('terminal-input').value = histIdx>=0?cmdHistory[histIdx]:''; }
}

function termCmd(cmd) {
  if (!termActive) { toast('Klik "Connect" dulu', 'warning'); return; }
  document.getElementById('terminal-input').value = cmd;
  appendTerm(`$ ${cmd}`, 'prompt');
  ws.send(JSON.stringify({ type: 'shell_input', data: cmd }));
  document.getElementById('terminal-input').value = '';
  document.getElementById('terminal-input').focus();
}

function clearTerminal() { document.getElementById('terminal-output').innerHTML = '<div class="term-line info">Terminal cleared</div>'; }

/* ── Settings ─────────────────────────────────────────────────────────────── */
async function loadSettings() {
  try {
    const s = await api('/api/settings');
    document.getElementById('refresh-interval').value = s.refreshInterval || 10;
    document.getElementById('refresh-val').textContent = s.refreshInterval || 10;
    if (s.accentColor) applyAccentColor(s.accentColor, false);
  } catch {}
}

const LEGACY_ACCENTS = { '#00d4ff':'#4fc3dc', '#7c3aed':'#9b8afb', '#22c55e':'#4cc38a', '#f97316':'#f0904a', '#ec4899':'#e879a8', '#eab308':'#e2b84a' };
function applyAccentColor(color, save = true) {
  color = LEGACY_ACCENTS[String(color).toLowerCase()] || color;
  document.documentElement.style.setProperty('--accent', color);
  document.querySelectorAll('.color-swatch').forEach(sw => sw.classList.toggle('active', sw.dataset.color === color));
  if (save) api('/api/settings', 'POST', { accentColor: color }).catch(()=>{});
}

async function saveSettings() {
  const interval = parseInt(document.getElementById('refresh-interval').value);
  try {
    await api('/api/settings', 'POST', { refreshInterval: interval });
    toast('Settings disimpan', 'success');
    setupDashboardAutoRefresh(interval);
  } catch (e) { toast('Gagal simpan: ' + e.message, 'error'); }
}

document.getElementById('color-swatches')?.addEventListener('click', e => {
  const sw = e.target.closest('.color-swatch');
  if (sw) applyAccentColor(sw.dataset.color);
});

/* ── Virtual Camera Method Selector ──────────────────────────────────────── */
function updateVCamMethod() {
  const method = document.getElementById('vcam-method')?.value || 'obs-automation';
  localStorage.setItem('vcam-method', method);
  console.log('[VCAM] Method changed to:', method);
  
  // Update hint text
  const hints = {
    'obs-automation': 'Gunakan OBS Automation jika OBS sudah terinstall. Atau gunakan OBS Driver untuk solusi standalone.',
    'obs-driver': 'OBS Virtual Camera driver harus terinstall terlebih dahulu. Klik "Install Driver" jika belum.',
    'preview-only': 'Mode preview only. Video hanya muncul di browser, tidak ada virtual camera untuk Zoom/Discord.'
  };
  const hintEl = document.getElementById('vcam-method-hint');
  if (hintEl) hintEl.textContent = hints[method] || '';
  }

function loadVCamMethod() {
  const saved = localStorage.getItem('vcam-method') || 'obs-automation';
  const selectEl = document.getElementById('vcam-method');
  if (selectEl) {
    selectEl.value = saved;
    updateVCamMethod();
  }
}

/* ── Auto Refresh Dashboard ──────────────────────────────────────────────── */
let refreshTimer;
function setupDashboardAutoRefresh(intervalSec = 10) {
  clearInterval(refreshTimer);
  refreshTimer = setInterval(() => {
    if (document.getElementById('section-dashboard').classList.contains('active')) loadDashboard();
  }, intervalSec * 1000);
}

/* ── Init ─────────────────────────────────────────────────────────────────── */
window.addEventListener('load', async () => {
  lucide.createIcons();
  await loadGlobalDevices(); // Await device loading to ensure selectedDeviceSerial is resolved
  loadDashboard();
  updateCmdPreview();
  loadFiles('/sdcard'); // preload
  setupDashboardAutoRefresh(10);
  try {
    const s = await api('/api/settings');
    if (s.accentColor) applyAccentColor(s.accentColor, false);
    setupDashboardAutoRefresh(s.refreshInterval || 10);
  } catch {}
});
