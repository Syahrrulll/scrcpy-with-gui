/* ── Navigation ─────────────────────────────────────────────────────────── */
function navigateToSection(target) {
  const navItem = document.querySelector(`.nav-item[data-section="${target}"]`);
  const sectionEl = document.getElementById('section-' + target);
  if (!navItem || !sectionEl) return;
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
  navItem.classList.add('active');
  sectionEl.classList.add('active');
  if (target === 'dashboard' && selectedDeviceSerial) loadDashboard();
  if (target === 'apps') loadApps('user');
  if (target === 'files') loadFiles('/sdcard');
  if (target === 'terminal') initTerminal();
  if (target === 'launcher') updateCmdPreview();
  if (target === 'settings') loadSettings();
  if (target === 'wireless') initConnectHub();
  if (target === 'ram') analyzeRam();
  if (target === 'pcstream') initPcStreamTab();
  if (target === 'webcam' && typeof initWebcamTab === 'function') initWebcamTab();
}

function refreshIcons() {
  if (typeof lucide !== 'undefined' && document.querySelector('i[data-lucide]')) {
    lucide.createIcons();
  }
}

document.querySelectorAll('.nav-item').forEach(item => {
  item.addEventListener('click', e => {
    e.preventDefault();
    navigateToSection(item.dataset.section);
  });
});

/* ── Toast (Crisp Lucide SVG) ───────────────────────────────────────────── */
// Text from the phone or server (file, app and device names, errors) goes into HTML only through esc()
function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function toast(msg, type = 'info', duration = 3000) {
  const icons = { success: 'check-circle-2', error: 'x-circle', info: 'info', warning: 'alert-triangle' };
  const cleanMsg = String(msg).replace(/^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F]+\s*/u, '');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `<i data-lucide="${icons[type] || 'info'}"></i><span>${esc(cleanMsg)}</span>`;
  document.getElementById('toast-container').appendChild(el);
  if (typeof lucide !== 'undefined') lucide.createIcons();
  setTimeout(() => { el.classList.add('removing'); setTimeout(() => el.remove(), 260); }, duration);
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
let lastAllDevices = [];

// the green dot means live: only while a phone is connected
function setLiveDots(connected) {
  document.querySelectorAll('#sidebar-dot, #hero-dot').forEach(d => d.classList.toggle('connected', connected));
}

function applyDeviceListToUI(devices = [], allDevices = []) {
  setLiveDots(devices.length > 0);
  lastAllDevices = allDevices.length ? allDevices : devices;
  const select = document.getElementById('global-device-selector');
  if (select) {
    select.innerHTML = '';
    if (devices.length > 0) {
      devices.forEach(d => {
        const opt = document.createElement('option');
        opt.value = d.serial;
        const tag = d.type === 'wifi' ? 'Wi-Fi' : 'USB';
        opt.textContent = `${d.model && d.model !== d.serial ? d.model : d.serial} (${tag})`;
        select.appendChild(opt);
      });
      if (!selectedDeviceSerial || !devices.some(d => d.serial === selectedDeviceSerial)) {
        selectedDeviceSerial = devices[0].serial;
      }
      select.value = selectedDeviceSerial;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'select_device', serial: selectedDeviceSerial }));
      }
    } else {
      selectedDeviceSerial = '';
      const unauthCount = lastAllDevices.filter(d => d.state === 'unauthorized').length;
      select.innerHTML = unauthCount > 0
        ? `<option value="">Menunggu izin USB Debugging (${unauthCount})</option>`
        : '<option value="">No devices connected</option>';
    }
  }
  renderDetectedDevices(lastAllDevices);
}

async function loadGlobalDevices() {
  try {
    const data = await api('/api/devices');
    applyDeviceListToUI(data.devices || [], data.allDevices || data.devices || []);
    if (selectedDeviceSerial) {
      await updateDeviceInfo();
    } else {
      const topModel = document.getElementById('topbar-model');
      if (topModel) topModel.textContent = 'Belum terhubung';
      const topMeta = document.getElementById('topbar-meta');
      if (topMeta) topMeta.textContent = 'Buka Connect Hub';
    }
  } catch (e) {
    console.error('Failed to load devices:', e);
  }
}

async function switchDevice() {
  const select = document.getElementById('global-device-selector');
  if (!select) return;
  
  // Always set selectedDeviceSerial – use empty string if none selected
  selectedDeviceSerial = select.value || '';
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


async function updateDeviceInfo() {
  if (!selectedDeviceSerial) return;
  try {
    const info = await api(`/api/device/info?serial=${encodeURIComponent(selectedDeviceSerial)}`);
    document.getElementById('dash-model').textContent = info.model || 'Unknown';
    document.getElementById('dash-battery').textContent = info.battery ? `${info.battery}%` : '—';
  } catch (e) {
    console.error('Failed to update device info:', e);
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
    if (data.type === 'devices_update') {
      const prevSerial = selectedDeviceSerial;
      applyDeviceListToUI(data.devices || [], data.allDevices || []);
      if (selectedDeviceSerial && selectedDeviceSerial !== prevSerial) {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'select_device', serial: selectedDeviceSerial }));
        }
        loadDashboard();
      }
    }
    if (data.type === 'battery') updateBatteryBadge(data.level, data.charging, data.recording);
    if (data.type === 'output' && termActive) appendTerm(data.data, 'output');
    if (data.type === 'error' && termActive) appendTerm(data.data, 'error');
    if (data.type === 'ready') { appendTerm('ADB Shell siap. Ketik perintah di bawah.\n', 'info'); termActive = true; document.getElementById('term-connect-btn').textContent = 'Disconnect'; }
    if (data.type === 'closed') { appendTerm('— Session ditutup\n', 'info'); termActive = false; termStarted = false; document.getElementById('term-connect-btn').textContent = 'Connect'; }
    if (data.type === 'logcat') appendLogcat(data.data);
    if (data.type === 'logcat_ready') { document.getElementById('logcat-status').textContent = '● Live'; document.getElementById('logcat-status').style.color = 'var(--green)'; }
    if (data.type === 'pcstream:error') { if (typeof pcsUpdateRunningUI === 'function') pcsUpdateRunningUI(false); toast(data.message, 'error', 9000); }
    if (data.type === 'pcstream:stats') { window.dispatchEvent(new CustomEvent('pcstream:stats', { detail: data })); }
    if (data.type === 'scrcpy:stopped') {
      document.getElementById('btn-stop')?.classList.remove('visible');
      document.getElementById('scrcpy-status-dot')?.classList.remove('connected');
      const stEl = document.getElementById('scrcpy-status-text');
      if (stEl) stEl.textContent = 'Tidak berjalan';
    }
    if (data.type === 'scrcpy:error') { toast('Scrcpy error: ' + data.message, 'error', 7000); }
  };
  ws.onclose = () => setTimeout(initWS, 3000);
  ws.onerror = () => {};
}
initWS();

function updateDeviceStatus(connected) {
  const model = document.getElementById('sidebar-model');
  setLiveDots(connected);
  if (connected) {
    if (model.textContent === 'Tidak ada device') { model.textContent = 'Device terhubung'; loadDashboard(); }
  } else {
    model.textContent = 'Tidak ada device';
    document.getElementById('sidebar-battery').textContent = '—';
  }
}

function updateBatteryBadge(level, charging, recording) {
  const el = document.getElementById('sidebar-battery');
  if (el) el.textContent = `${level}%${charging ? ' · Charging' : ''}`;
  const topMeta = document.getElementById('topbar-meta');
  if (topMeta) topMeta.textContent = `ADB · ${level}%${charging ? ', mengisi' : ''}`;
  const rec = document.getElementById('rec-indicator');
  if (rec) rec.style.display = recording ? 'block' : 'none';
}

/* ── Dashboard ──────────────────────────────────────────────────────────── */
let dashInterval;
async function loadDashboard() {
  try {
    const data = await api('/api/device/info?serial=' + (selectedDeviceSerial || ''));

    document.getElementById('dash-model').textContent = `${data.brand} ${data.model}`;
    document.getElementById('dash-sub').textContent = `Android ${data.android} (SDK ${data.sdk})${data.ip ? ' · IP: ' + data.ip : ''}`;
    document.getElementById('dash-uptime').textContent = data.uptime ? `Uptime ${data.uptime}` : 'Uptime —';
    document.getElementById('sidebar-model').textContent = data.model;
    const topModel = document.getElementById('topbar-model');
    if (topModel) topModel.textContent = data.model;
    const phoneSub = document.getElementById('phone-live-sub');
    if (phoneSub) phoneSub.textContent = `Android ${data.android} · ScrcpyHub`;

    const batt = data.battery;
    const battEl = document.getElementById('dash-battery');
    const battLabel = document.getElementById('dash-battery-label');
    battEl.textContent = `${batt}%`;
    battLabel.textContent = data.isCharging ? 'Baterai (Charging)' : 'Baterai & Thermal';
    battEl.className = 'mini-tag battery-value' + (batt < 20 ? ' low' : batt < 50 ? ' mid' : '');
    const sideBatt = document.getElementById('sidebar-battery');
    if (sideBatt) sideBatt.textContent = `${batt}%${data.isCharging ? ' · Charging' : ''}`;
    const topMeta = document.getElementById('topbar-meta');
    if (topMeta) topMeta.textContent = `ADB · ${batt}%${data.isCharging ? ' Charging' : ''}`;
    const hudBatt = document.getElementById('phone-hud-batt');
    if (hudBatt) hudBatt.textContent = `Battery ${batt}%${data.isCharging ? ' · Charging' : ''}`;

    document.getElementById('dash-ram').textContent = `${data.ram.pct}%`;
    const hudRam = document.getElementById('phone-hud-ram');
    if (hudRam) hudRam.textContent = `RAM ${data.ram.pct}% · Disk ${data.storage.pct}%`;
    document.getElementById('ram-used-label').textContent = `${data.ram.used} MB used`;
    document.getElementById('ram-total-label').textContent = `${data.ram.total} MB total`;
    const ramBar = document.getElementById('ram-bar');
    ramBar.style.width = data.ram.pct + '%';
    ramBar.classList.toggle('danger', data.ram.pct > 80);

    document.getElementById('dash-storage').textContent = data.storage.pct + '%';
    document.getElementById('storage-used-label').textContent = data.storage.used + ' used';
    document.getElementById('storage-total-label').textContent = data.storage.total + ' total';
    const storBar = document.getElementById('storage-bar');
    storBar.style.width = data.storage.pct + '%';
    storBar.classList.toggle('danger', data.storage.pct > 80);

    // Update state toggles in Fix Center automatically
    if (data.states) updateFixCenterStates(data.states);

    // Enhanced dashboard info
    if (data.cpu) {
      document.getElementById('dash-cpu-temp').textContent = data.cpu.temp || 'N/A';
      const heroTemp = document.getElementById('hero-temp-chip');
      if (heroTemp) heroTemp.textContent = `CPU ${data.cpu.temp || '—'}`;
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
      const heroRes = document.getElementById('hero-res-chip');
      if (heroRes && data.display.resolution) heroRes.textContent = data.display.resolution;
    }
    
    if (data.audio) {
      document.getElementById('dash-vol-music').textContent = data.audio.volumeMusic + '/15' || '—';
      document.getElementById('dash-vol-ring').textContent = data.audio.volumeRing + '/15' || '—';
      document.getElementById('dash-vol-alarm').textContent = data.audio.volumeAlarm + '/15' || '—';
    }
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
    else if (action === 'copy-notification' && res.success) {
      if (res.notification && navigator.clipboard) {
        navigator.clipboard.writeText(res.notification).catch(() => {});
      }
      toast(res.message || 'Notifikasi disalin ke clipboard', 'success', 3000);
    }
    else if (res.success) toast(res.message || 'Berhasil', 'success', 2500);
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
      btn.style.color = 'var(--red)';
      btn.style.borderColor = 'rgba(var(--red-rgb), 0.4)';
      document.getElementById('rec-indicator').style.display = 'block';
      toast('Recording dimulai', 'info');
      lucide.createIcons();
    } catch (e) { toast('Gagal mulai recording: ' + e.message, 'error'); }
  } else {
    try {
      toast('Menghentikan recording…', 'info');
      const res = await api('/api/action/record/stop', 'POST', { serial: selectedDeviceSerial });
      isRecording = false;
      btn.innerHTML = '<i data-lucide="video"></i> Record';
      btn.style.color = '';
      btn.style.borderColor = '';
      document.getElementById('rec-indicator').style.display = 'none';
      if (res.success) { showFileToast(`Video: ${res.path.split('\\').pop()}`, res.path, null); loadSavedFiles(); }
      lucide.createIcons();
    } catch (e) { toast('Gagal stop recording: ' + e.message, 'error'); }
  }
}

/* ── Open Folder ─────────────────────────────────────────────────────────── */
function showFileToast(msg, filePath, folderPath) {
  const el = document.createElement('div');
  el.className = 'toast success';
  el.style.cssText = 'flex-direction:column;align-items:flex-start;gap:8px;min-width:280px';
  el.innerHTML = `
    <div style="display:flex;gap:8px;align-items:center"><i data-lucide="check-circle-2"></i><span>${esc(msg)}</span></div>
    <div style="display:flex;gap:8px">
      <button onclick="openFolder('${(folderPath||filePath).replace(/\\/g,'\\\\')}')"
        style="background:rgba(255,255,255,0.15);border:none;color:#fff;padding:4px 12px;border-radius:6px;cursor:pointer;font-size:11px">
        <i data-lucide="folder-open"></i> Buka folder
      </button>
      <button onclick="openFolder('${filePath.replace(/\\/g,'\\\\')}')"
        style="background:rgba(255,255,255,0.1);border:none;color:#fff;padding:4px 12px;border-radius:6px;cursor:pointer;font-size:11px">
        <i data-lucide="image"></i> Buka file
      </button>
    </div>`;
  document.getElementById('toast-container').appendChild(el);
  if (typeof lucide !== 'undefined') lucide.createIcons();
  setTimeout(() => { el.classList.add('removing'); setTimeout(() => el.remove(), 300); }, 8000);
}

async function openFolder(filePath) {
  try { await api('/api/open-folder', 'POST', { filePath }); }
  catch (e) { toast('Gagal buka folder: ' + e.message, 'error'); }
}

async function openDesktopFolder() {
  const desktopPath = (await api('/api/settings')).desktopPath || 'C:\\Users';
  try { await api('/api/open-folder', 'POST', { filePath: desktopPath }); }
  catch { // fallback
    toast('Membuka Desktop…', 'info');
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
    const icons = { png:'image', jpg:'image', mp4:'film', mp3:'music', apk:'package' };
    list.innerHTML = res.files.map(f => {
      const ext = f.name.split('.').pop().toLowerCase();
      return `<div class="saved-file-item">
        <span class="saved-file-icon"><i data-lucide="${icons[ext] || 'file'}"></i></span>
        <span class="saved-file-name">${esc(f.name)}</span>
        <span class="saved-file-size">${formatBytes(f.size)}</span>
        <button class="app-action-btn" onclick="openFolder('${f.path.replace(/\\/g,'\\\\')}')"><i data-lucide="folder-open"></i></button>
      </div>`;
    }).join('');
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
  list.innerHTML = '<div style="text-align:center;padding:40px;color:var(--text-muted)"><div class="loading" style="margin:0 auto 12px"></div><p>Memuat daftar aplikasi…</p></div>';
  document.getElementById('app-count').textContent = '';
  try {
    const res = await api(`/api/apps?type=${type}&serial=${selectedDeviceSerial || ''}`);
    allApps = res.apps;
    renderApps(allApps);
  } catch (e) {
    list.innerHTML = '<div style="text-align:center;padding:40px;color:var(--red)">Gagal memuat apps. Pastikan device terhubung.</div>';
  }
}

function renderApps(apps) {
  const list = document.getElementById('app-list');
  document.getElementById('app-count').textContent = `${apps.length} aplikasi`;
  if (!apps.length) { list.innerHTML = '<div style="text-align:center;padding:40px;color:var(--text-muted)">Tidak ada aplikasi ditemukan</div>'; return; }
  list.innerHTML = apps.map(app => {
    const name = app.package.split('.').slice(-2).join('.');
    const initials = app.package.split('.').pop().substring(0,2).toUpperCase();
    const color = `hsl(${app.package.split('').reduce((a,c)=>a+c.charCodeAt(0),0)%360},70%,60%)`;
    return `<div class="app-item">
      <div class="app-avatar" style="background:${color}20;color:${color}">${initials}</div>
      <div class="app-name"><strong title="${app.package}">${name}</strong><span style="font-size:10px">${app.package}</span></div>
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
  try { await api(`/api/apps/${encodeURIComponent(pkg)}/force-stop`, 'POST', { serial: selectedDeviceSerial }); toast(`Force stopped: ${pkg}`, 'success', 2000); }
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
  if (!file?.name.toLowerCase().endsWith('.apk')) { toast('Pilih file .apk yang valid', 'error'); return; }
  if (!selectedDeviceSerial) { toast('Hubungkan perangkat Android dulu di Connect Hub', 'warning'); return; }
  toast(`Mengunggah & menginstall ${file.name}...`, 'info', 8000);
  try {
    const res = await fetch('/api/apps/install-upload', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-Filename': encodeURIComponent(file.name),
        'X-Serial': selectedDeviceSerial || ''
      },
      body: file
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || res.statusText);
    toast(`${file.name} berhasil diinstall`, 'success', 5000);
  } catch (e) { toast(`Gagal install APK: ${e.message}`, 'error', 6000); }
}

/* ── File Manager ────────────────────────────────────────────────────────── */
let currentPath = '/sdcard';
let pathHistory = [];

function joinRemotePath(base, name) {
  const cleanBase = base.endsWith('/') ? base.slice(0, -1) : base;
  return `${cleanBase}/${name}`;
}

let currentFileEntries = [];
let fileViewMode = localStorage.getItem('fm-view-mode') || 'list';
let previewIndex = -1;

function getPreviewKind(name) {
  const ext = (name.split('.').pop() || '').toLowerCase();
  if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'svg'].includes(ext)) return 'image';
  if (['mp4', 'webm', 'mov', 'mkv', '3gp'].includes(ext)) return 'video';
  if (['mp3', 'wav', 'ogg', 'm4a', 'flac'].includes(ext)) return 'audio';
  if (ext === 'pdf') return 'pdf';
  if (['txt', 'log', 'md', 'json', 'xml', 'prop', 'sh', 'js', 'css', 'html'].includes(ext)) return 'text';
  return null;
}

function buildFileApiUrl(endpoint, fullPath, size) {
  return `${endpoint}?path=${encodeURIComponent(fullPath)}&serial=${encodeURIComponent(selectedDeviceSerial || '')}&size=${encodeURIComponent(size || '')}`;
}

function setFileViewMode(mode) {
  fileViewMode = mode === 'grid' ? 'grid' : 'list';
  localStorage.setItem('fm-view-mode', fileViewMode);
  document.getElementById('btn-fm-list')?.classList.toggle('active', fileViewMode === 'list');
  document.getElementById('btn-fm-grid')?.classList.toggle('active', fileViewMode === 'grid');
  renderFileEntries();
}

async function loadFiles(path) {
  currentPath = path;
  document.getElementById('fm-breadcrumb').textContent = path;
  document.getElementById('btn-fm-list')?.classList.toggle('active', fileViewMode === 'list');
  document.getElementById('btn-fm-grid')?.classList.toggle('active', fileViewMode === 'grid');
  const list = document.getElementById('file-list');
  list.className = fileViewMode === 'grid' ? 'file-grid' : 'app-list';
  list.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:32px;color:var(--text-muted)"><div class="loading" style="margin:0 auto 12px"></div><p>Memuat…</p></div>';
  try {
    const res = await api(`/api/files?path=${encodeURIComponent(path)}&serial=${encodeURIComponent(selectedDeviceSerial || '')}`);
    currentFileEntries = (res.entries || []).map(entry => ({
      ...entry,
      fullPath: joinRemotePath(path, entry.name),
      previewKind: entry.isDir ? null : getPreviewKind(entry.name)
    }));
    renderFileEntries();
  } catch (e) {
    list.innerHTML = `<div style="grid-column:1/-1;text-align:center;padding:32px;color:var(--red)">Gagal memuat file: ${esc(e.message)}</div>`;
  }
}

function renderFileEntries() {
  const list = document.getElementById('file-list');
  if (!list) return;
  list.className = fileViewMode === 'grid' ? 'file-grid' : 'app-list';
  if (!currentFileEntries.length) {
    list.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:32px;color:var(--text-muted)">Folder kosong</div>';
    return;
  }
  list.innerHTML = '';

  currentFileEntries.forEach((entry, idx) => {
    const hasThumb = !entry.isDir && (entry.previewKind === 'image' || entry.previewKind === 'video');
    const thumbUrl = hasThumb ? buildFileApiUrl('/api/files/thumb', entry.fullPath, entry.size) : null;
    const sizeStr = entry.isDir ? 'Folder' : formatBytes(entry.size);

    if (fileViewMode === 'grid') {
      const card = document.createElement('div');
      card.className = 'file-grid-card';
      card.onclick = () => {
        if (entry.isDir) navigateTo(entry.fullPath);
        else if (entry.previewKind) openFilePreview(idx);
        else pullFile(entry.fullPath);
      };

      const mediaHtml = hasThumb
        ? `<img class="file-grid-img" src="${thumbUrl}" loading="lazy" alt="" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'"><div class="file-grid-fallback" style="display:none">${getFileIcon(entry.name)}</div>${entry.previewKind === 'video' ? '<span class="file-vid-badge"><i data-lucide="play"></i></span>' : ''}`
        : `<div class="file-grid-fallback">${entry.isDir ? '<i data-lucide="folder"></i>' : getFileIcon(entry.name)}</div>`;

      card.innerHTML = `
        <div class="file-grid-media">${mediaHtml}</div>
        <div class="file-grid-foot">
          <div class="file-grid-name" title=""></div>
          <div class="file-grid-meta">${sizeStr}</div>
        </div>
      `;
      const nameEl = card.querySelector('.file-grid-name');
      nameEl.textContent = entry.name;
      nameEl.title = entry.name;
      list.appendChild(card);
      return;
    }

    // List View (Clean left-aligned thumbnail + filename, right-aligned size & actions)
    const row = document.createElement('div');
    row.className = 'file-item';
    if (entry.isDir) {
      row.style.cursor = 'pointer';
      row.onclick = () => navigateTo(entry.fullPath);
    } else if (entry.previewKind) {
      row.style.cursor = 'pointer';
      row.onclick = () => openFilePreview(idx);
    }

    const thumbHtml = hasThumb
      ? `<div class="file-thumb-wrap"><img class="file-thumb" src="${thumbUrl}" loading="lazy" alt="" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'"><span class="file-thumb-fallback" style="display:none">${getFileIcon(entry.name)}</span>${entry.previewKind === 'video' ? '<span class="file-thumb-play">▶</span>' : ''}</div>`
      : `<div class="file-icon ${entry.isDir ? 'dir' : 'file'}">${entry.isDir ? '<i data-lucide="folder"></i>' : getFileIcon(entry.name)}</div>`;

    row.innerHTML = `
      <div class="file-left">
        ${thumbHtml}
        <div class="file-name"></div>
      </div>
      <div class="file-right">
        <div class="file-meta">${entry.isDir ? '' : sizeStr}</div>
        <div class="file-actions"></div>
      </div>
    `;
    row.querySelector('.file-name').textContent = entry.name;
    const acts = row.querySelector('.file-actions');

    if (!entry.isDir && entry.previewKind) {
      const pv = document.createElement('button');
      pv.className = 'app-action-btn';
      pv.textContent = 'Preview';
      pv.onclick = (ev) => { ev.stopPropagation(); openFilePreview(idx); };
      acts.appendChild(pv);
    }
    if (!entry.isDir) {
      const dl = document.createElement('button');
      dl.className = 'app-action-btn';
      dl.textContent = 'Download';
      dl.onclick = (ev) => { ev.stopPropagation(); pullFile(entry.fullPath); };
      acts.appendChild(dl);
    }
    const del = document.createElement('button');
    del.className = 'app-action-btn danger';
    del.textContent = 'Delete';
    del.onclick = (ev) => { ev.stopPropagation(); deleteFile(entry.fullPath, entry.name); };
    acts.appendChild(del);
    list.appendChild(row);
  });
  lucide.createIcons();
}

function getPreviewableIndices() {
  return currentFileEntries.map((e, i) => (e.previewKind ? i : -1)).filter(i => i >= 0);
}

async function openFilePreview(entryIndex) {
  const entry = currentFileEntries[entryIndex];
  if (!entry || !entry.previewKind) return;
  previewIndex = entryIndex;

  const modal = document.getElementById('file-preview-modal');
  const body = document.getElementById('preview-body');
  const fnEl = document.getElementById('preview-filename');
  const szEl = document.getElementById('preview-size');
  const cntEl = document.getElementById('preview-counter');

  const indices = getPreviewableIndices();
  const pos = indices.indexOf(entryIndex) + 1;
  if (fnEl) fnEl.textContent = entry.name;
  if (szEl) szEl.textContent = formatBytes(entry.size);
  if (cntEl) cntEl.textContent = `${pos} / ${indices.length}`;

  document.getElementById('preview-prev').style.visibility = indices.length > 1 ? 'visible' : 'hidden';
  document.getElementById('preview-next').style.visibility = indices.length > 1 ? 'visible' : 'hidden';

  modal.classList.add('open');
  body.innerHTML = '<div style="text-align:center;color:var(--text-dim)"><div class="loading" style="margin:0 auto 12px"></div><p style="font-size:12px">Mengambil preview dari HP…</p></div>';

  const url = buildFileApiUrl('/api/files/preview', entry.fullPath, entry.size);

  if (entry.previewKind === 'image') {
    const img = new Image();
    img.className = 'preview-img';
    img.alt = entry.name;
    img.onload = () => { if (previewIndex === entryIndex) { body.innerHTML = ''; body.appendChild(img); } };
    img.onerror = () => { if (previewIndex === entryIndex) body.innerHTML = '<div style="color:var(--red)">Gagal memuat gambar dari perangkat.</div>'; };
    img.src = url;
  } else if (entry.previewKind === 'video') {
    body.innerHTML = `<video class="preview-video" src="${url}" controls autoplay playsinline></video>`;
  } else if (entry.previewKind === 'audio') {
    body.innerHTML = `<div style="text-align:center;padding:32px"><p style="margin-bottom:16px;font-weight:600">${esc(entry.name)}</p><audio src="${url}" controls autoplay style="width:min(420px,80vw)"></audio></div>`;
  } else if (entry.previewKind === 'pdf') {
    body.innerHTML = `<iframe src="${url}" style="width:100%;height:72vh;border:none;border-radius:12px;background:#fff"></iframe>`;
  } else if (entry.previewKind === 'text') {
    try {
      const r = await fetch(url);
      const txt = await r.text();
      if (previewIndex === entryIndex) {
        const pre = document.createElement('pre');
        pre.className = 'preview-text';
        pre.textContent = txt.slice(0, 120000);
        body.innerHTML = '';
        body.appendChild(pre);
      }
    } catch {
      body.innerHTML = '<div style="color:var(--red)">Gagal membaca file teks.</div>';
    }
  }
}

function stepFilePreview(dir) {
  const indices = getPreviewableIndices();
  if (indices.length < 2) return;
  const cur = indices.indexOf(previewIndex);
  const next = indices[(cur + dir + indices.length) % indices.length];
  openFilePreview(next);
}

function closeFilePreview() {
  const modal = document.getElementById('file-preview-modal');
  const body = document.getElementById('preview-body');
  if (modal) modal.classList.remove('open');
  if (body) body.innerHTML = ''; // stops video/audio playback immediately
  previewIndex = -1;
}

function previewDownloadCurrent() {
  const entry = currentFileEntries[previewIndex];
  if (entry) pullFile(entry.fullPath);
}

async function previewDeleteCurrent() {
  const entry = currentFileEntries[previewIndex];
  if (!entry) return;
  closeFilePreview();
  await deleteFile(entry.fullPath, entry.name);
}

document.addEventListener('keydown', (e) => {
  const modal = document.getElementById('file-preview-modal');
  if (!modal || !modal.classList.contains('open')) return;
  if (e.key === 'Escape') closeFilePreview();
  if (e.key === 'ArrowLeft') stepFilePreview(-1);
  if (e.key === 'ArrowRight') stepFilePreview(1);
});

function getFileIcon(name) {
  const ext = name.split('.').pop().toLowerCase();
  const icons = { mp4:'film', avi:'film', mkv:'film', mp3:'music', wav:'music', jpg:'image', jpeg:'image', png:'image', gif:'image', pdf:'file-text', apk:'package', zip:'archive', txt:'file-text', json:'file-code', xml:'file-code' };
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
  toast('Mendownload file…', 'info');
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
      btn.style.borderColor = 'rgba(var(--red-rgb), 0.3)'; btn.style.color = 'var(--red)';
      lucide.createIcons();
    }
  } else {
    if (ws) ws.send(JSON.stringify({ type: 'logcat_stop' }));
    logcatActive = false;
    btn.innerHTML = '<i data-lucide="play"></i> Start';
    btn.style.borderColor = ''; btn.style.color = '';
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

/* ── Smart Connect Hub (USB -> Wi-Fi 1-Click, Android 11+ Pairing, mDNS, Saved) ── */
function initConnectHub() {
  loadGlobalDevices();
  loadSavedWifiDevices();
  discoverMdnsDevices(true);
}

function switchConnectMode(mode, btn) {
  document.querySelectorAll('.connect-mode-tab').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('.connect-mode-panel').forEach(p => p.classList.remove('active'));
  if (btn) btn.classList.add('active');
  const panel = document.getElementById(`cmode-${mode}`);
  if (panel) panel.classList.add('active');
  if (mode === 'pair') discoverMdnsDevices(true);
  if (mode === 'manual') loadSavedWifiDevices();
  if (typeof lucide !== 'undefined') lucide.createIcons();
}

function selectConnectedDevice(serial) {
  selectedDeviceSerial = serial;
  const select = document.getElementById('global-device-selector');
  if (select) select.value = serial;
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'select_device', serial }));
  }
  renderDetectedDevices(lastAllDevices);
  loadDashboard();
  toast(`Perangkat aktif: ${serial}`, 'success', 2000);
}

function renderDetectedDevices(allDevices = []) {
  const container = document.getElementById('connect-detected-list');
  const summary = document.getElementById('connect-device-summary');
  const usbStatus = document.getElementById('usb-switch-status');
  const swStep1 = document.getElementById('sw-step-1');

  const ready = allDevices.filter(d => d.state === 'device');
  const readyUsb = ready.filter(d => d.type === 'usb');
  const unauth = allDevices.filter(d => d.state === 'unauthorized');

  if (summary) {
    summary.textContent = ready.length
      ? `${ready.length} siap · ${readyUsb.length} USB · ${ready.length - readyUsb.length} Wi-Fi`
      : (unauth.length ? `${unauth.length} menunggu izin di HP` : '0 perangkat terhubung');
  }

  if (usbStatus) {
    if (readyUsb.length > 0) {
      const d = readyUsb[0];
      usbStatus.innerHTML = `<div style="display:flex;align-items:center;gap:8px;font-size:12px;color:var(--green)"><i data-lucide="check-circle-2" style="width:15px;height:15px"></i><span>USB Siap: <strong>${esc(d.model)}</strong> (${esc(d.serial)}) — tinggal klik tombol di bawah!</span></div>`;
      if (swStep1) swStep1.className = 'step-row done';
    } else if (unauth.length > 0) {
      usbStatus.innerHTML = `<div style="display:flex;align-items:center;gap:8px;font-size:12px;color:var(--orange)"><i data-lucide="alert-triangle" style="width:15px;height:15px"></i><span>HP terdeteksi tapi belum diizinkan — buka layar HP dan ketuk <strong>Allow USB Debugging</strong>.</span></div>`;
      if (swStep1) swStep1.className = 'step-row active';
    } else {
      usbStatus.innerHTML = `<div style="font-size:12px;color:var(--text-muted)">Belum ada kabel USB terdeteksi. Colokkan HP via USB, atau pakai Tab <strong>2. Tanpa Kabel (Android 11+)</strong>.</div>`;
      if (swStep1) swStep1.className = 'step-row';
    }
  }

  if (!container) return;
  if (!allDevices.length) {
    container.innerHTML = `
      <div style="grid-column:1/-1;display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;padding:12px 8px">
        <div style="font-size:12.5px;color:var(--text-muted)">
          Belum ada perangkat Android yang terdeteksi. Colokkan kabel USB atau pilih mode koneksi Wi-Fi di bawah.
        </div>
        <div style="display:flex;gap:8px">
          <button class="app-action-btn" onclick="switchConnectMode('pair', document.querySelector('[data-cmode=pair]'))"><i data-lucide="wifi"></i> Pairing Tanpa Kabel</button>
          <button class="app-action-btn" onclick="switchConnectMode('manual', document.querySelector('[data-cmode=manual]'))"><i data-lucide="bookmark"></i> Perangkat Tersimpan</button>
        </div>
      </div>`;
    if (typeof lucide !== 'undefined') lucide.createIcons();
    return;
  }

  container.innerHTML = allDevices.map(d => {
    const isSelected = d.serial === selectedDeviceSerial && d.state === 'device';
    const isWifi = d.type === 'wifi';
    const cardCls = d.state === 'unauthorized' ? 'is-warn' : d.state === 'offline' ? 'is-offline' : (isSelected ? 'is-selected' : '');
    const stateBadge = d.state === 'device'
      ? `<span class="mini-tag" style="background:rgba(var(--green-rgb), 0.18);color:var(--green)">${isWifi ? 'Wi-Fi Ready' : 'USB Ready'}</span>`
      : d.state === 'unauthorized'
        ? `<span class="mini-tag" style="background:rgba(var(--orange-rgb), 0.2);color:var(--orange)">Perlu Izin di HP</span>`
        : `<span class="mini-tag" style="background:rgba(var(--red-rgb), 0.2);color:var(--red)">${d.state}</span>`;

    let actionsHtml = '';
    if (d.state === 'device') {
      actionsHtml = `
        <button class="app-action-btn" onclick="selectConnectedDevice('${d.serial}')" style="${isSelected ? 'background:var(--accent);border-color:var(--accent-hi);color:#fff' : ''}">
          <i data-lucide="${isSelected ? 'check' : 'smartphone'}"></i> ${isSelected ? 'Aktif' : 'Pilih'}
        </button>
        ${!isWifi
          ? `<button class="app-action-btn" onclick="autoSwitchUsbToWifi('${d.serial}')" style="background:rgba(var(--accent-rgb),0.2);border-color:var(--accent-hi);color:#fff"><i data-lucide="wifi"></i> Pindah ke Wi-Fi</button>`
          : `<button class="app-action-btn danger" onclick="disconnectSpecific('${d.serial}')"><i data-lucide="unplug"></i> Putuskan</button>`}
      `;
    } else if (d.state === 'unauthorized') {
      actionsHtml = `<span style="font-size:11px;color:var(--orange)">Buka layar HP lalu ketuk <strong>Allow USB Debugging</strong></span>`;
    } else {
      actionsHtml = `<button class="app-action-btn" onclick="restartAdbServer()"><i data-lucide="refresh-cw"></i> Restart ADB</button>`;
    }

    return `
      <div class="connect-device-card ${cardCls}">
        <div style="display:flex;align-items:center;gap:12px">
          <div class="telemetry-icon ${isWifi ? 'cyan' : 'rose'}" style="width:40px;height:40px">
            <i data-lucide="${isWifi ? 'wifi' : 'usb'}"></i>
          </div>
          <div style="min-width:0;flex:1">
            <strong style="display:block;font-size:13.5px;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(d.model || d.serial)}</strong>
            <span style="font-size:11px;color:var(--text-muted);font-family:var(--font-mono)">${esc(d.serial)}</span>
          </div>
          ${stateBadge}
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">${actionsHtml}</div>
      </div>`;
  }).join('');

  if (typeof lucide !== 'undefined') lucide.createIcons();
}

async function autoSwitchUsbToWifi(serial = null) {
  const btn = document.getElementById('btn-auto-switch-wifi');
  const s1 = document.getElementById('sw-step-1');
  const s2 = document.getElementById('sw-step-2');
  const s3 = document.getElementById('sw-step-3');
  if (s1) s1.className = 'step-row done';
  if (s2) s2.className = 'step-row active';
  if (s3) s3.className = 'step-row';
  if (btn) { btn.disabled = true; btn.innerHTML = '<span class="loading" style="width:15px;height:15px"></span> Menghubungkan Wi-Fi…'; }

  try {
    const res = await api('/api/wireless/auto-switch', 'POST', { serial });
    if (res.success) {
      if (s2) s2.className = 'step-row done';
      if (s3) s3.className = 'step-row done';
      const ipBox = document.getElementById('wireless-ip-result');
      const ipTxt = document.getElementById('wireless-ip-text');
      if (ipBox) ipBox.style.display = 'block';
      if (ipTxt) ipTxt.textContent = `${res.ip}:${res.port}`;
      selectedDeviceSerial = res.serial;
      toast(`Terhubung via Wi-Fi (${res.serial}). Sekarang aman cabut kabel USB.`, 'success', 6000);
      await loadGlobalDevices();
      loadSavedWifiDevices();
    } else {
      if (s3) s3.className = 'step-row error';
      toast(`Gagal auto-connect: ${res.result || 'Cek jaringan Wi-Fi HP & PC'}`, 'error', 5000);
    }
  } catch (e) {
    if (s2) s2.className = 'step-row error';
    toast(e.message, 'error', 5000);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i data-lucide="zap"></i> Switch USB → Wi-Fi Otomatis (1-Klik)';
      if (typeof lucide !== 'undefined') lucide.createIcons();
    }
  }
}

async function discoverMdnsDevices(silent = false) {
  const box = document.getElementById('mdns-discovered-list');
  if (box && !silent) box.innerHTML = '<span style="font-size:11.5px;color:var(--cyan)">Memindai jaringan Wi-Fi (mDNS)…</span>';
  try {
    const res = await api('/api/wireless/discover');
    const pairing = res.pairing || [];
    const connect = res.connect || [];
    if (!box) return;

    if (!pairing.length && !connect.length) {
      box.innerHTML = '<span style="font-size:11.5px;color:var(--text-muted)">Belum ada HP yang memancarkan Wireless Debugging di Wi-Fi ini. Aktifkan Wireless Debugging di HP lalu klik Scan.</span>';
      if (!silent) toast('Belum ada perangkat Wireless Debugging terdeteksi via mDNS', 'info', 3000);
      return;
    }

    const chips = [];
    pairing.forEach(p => {
      chips.push(`<button class="mdns-chip" onclick="fillPairingTarget('${p.address}')"><i data-lucide="key-round"></i> Pair: ${p.address}</button>`);
    });
    connect.forEach(c => {
      chips.push(`<button class="mdns-chip" style="border-color:rgba(var(--green-rgb), 0.45);background:rgba(var(--green-rgb), 0.14)" onclick="connectWireless('${c.address}')"><i data-lucide="wifi"></i> Connect: ${c.address}</button>`);
    });
    box.innerHTML = chips.join('');
    if (typeof lucide !== 'undefined') lucide.createIcons();
    if (!silent) toast(`Ditemukan ${pairing.length} pairing & ${connect.length} connect endpoint`, 'success', 3000);
  } catch (e) {
    if (box) box.innerHTML = `<span style="font-size:11.5px;color:var(--red)">Gagal scan mDNS: ${esc(e.message)}</span>`;
  }
}

function fillPairingTarget(address) {
  const addrInput = document.getElementById('pair-address');
  const codeInput = document.getElementById('pair-code');
  if (addrInput) addrInput.value = address;
  if (codeInput) codeInput.focus();
  toast(`Target pairing diisi: ${address}. Masukkan kode 6 digit dari layar HP.`, 'info', 3000);
}

async function pairWirelessDevice() {
  const address = (document.getElementById('pair-address')?.value || '').trim();
  const code = (document.getElementById('pair-code')?.value || '').trim();
  const btn = document.getElementById('btn-pair-connect');
  if (!address || !code) {
    toast('Isi IP:Port Pairing dan Kode 6 digit dari HP dulu.', 'warning');
    return;
  }
  if (btn) { btn.disabled = true; btn.innerHTML = '<span class="loading" style="width:15px;height:15px"></span> Pairing…'; }
  try {
    const res = await api('/api/wireless/pair', 'POST', { address, code });
    if (res.autoConnected && res.connectAddress) {
      selectedDeviceSerial = res.connectAddress;
      toast(`Pairing & Connect berhasil otomatis (${res.connectAddress})`, 'success', 5000);
      document.getElementById('pair-code').value = '';
      await loadGlobalDevices();
      loadSavedWifiDevices();
    } else if (res.paired) {
      toast('Pairing berhasil. Sekarang klik Connect pada endpoint Wi-Fi atau masukkan IP:Port connect di Tab 3.', 'success', 6000);
      discoverMdnsDevices(true);
    }
  } catch (e) {
    toast('Pairing gagal: ' + e.message, 'error', 6000);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i data-lucide="link"></i> Pair &amp; Hubungkan Otomatis';
      if (typeof lucide !== 'undefined') lucide.createIcons();
    }
  }
}

async function enableWireless() {
  return autoSwitchUsbToWifi();
}

async function connectWireless(addressOverride = null) {
  const rawInput = (addressOverride || document.getElementById('connect-ip')?.value || '').trim();
  const fallbackPort = document.getElementById('connect-port')?.value.trim() || '5555';
  if (!rawInput) { toast('Masukkan IP address atau IP:Port perangkat.', 'warning'); return; }
  toast(`Menghubungkan ke ${rawInput}...`, 'info', 2500);
  try {
    const payload = rawInput.includes(':') ? { address: rawInput } : { ip: rawInput, port: parseInt(fallbackPort) };
    const res = await api('/api/wireless/connect', 'POST', payload);
    if (res.success) {
      selectedDeviceSerial = res.serial || rawInput;
      toast(`Terhubung ke ${res.serial || rawInput}!`, 'success', 4000);
      await loadGlobalDevices();
      loadSavedWifiDevices();
    } else {
      toast(`Gagal connect: ${res.result || 'Pastikan HP & PC di Wi-Fi yang sama'}`, 'error', 5000);
    }
  } catch (e) { toast('Gagal connect: ' + e.message, 'error', 5000); }
}

async function disconnectSpecific(serial) {
  try {
    await api('/api/wireless/disconnect', 'POST', { serial });
    toast(`Terputus dari ${serial}`, 'info');
    await loadGlobalDevices();
  } catch (e) { toast('Gagal putuskan: ' + e.message, 'error'); }
}

async function disconnectWireless() {
  try {
    await api('/api/wireless/disconnect', 'POST', {});
    toast('Semua koneksi Wi-Fi ADB diputuskan', 'info');
    await loadGlobalDevices();
  } catch (e) { toast('Gagal: ' + e.message, 'error'); }
}

async function loadSavedWifiDevices() {
  const list = document.getElementById('saved-wifi-list');
  if (!list) return;
  try {
    const res = await api('/api/wireless/saved');
    const devices = res.devices || [];
    if (!devices.length) {
      list.innerHTML = '<div style="font-size:12px;color:var(--text-muted)">Belum ada perangkat Wi-Fi tersimpan. Perangkat yang berhasil terhubung otomatis muncul di sini untuk 1-klik reconnect.</div>';
      return;
    }
    list.innerHTML = devices.map(d => `
      <div class="saved-file-item">
        <span class="saved-file-icon"><i data-lucide="wifi"></i></span>
        <div style="flex:1;min-width:0">
          <div style="font-weight:600;color:#fff;font-size:12.5px">${esc(d.model || 'Android Device')}</div>
          <div style="font-size:11px;color:var(--text-muted);font-family:var(--font-mono)">${esc(d.address)}</div>
        </div>
        <button class="app-action-btn" style="background:rgba(var(--green-rgb), 0.16);border-color:rgba(var(--green-rgb), 0.45);color:var(--green)" onclick="connectWireless('${d.address}')"><i data-lucide="plug"></i> Connect</button>
        <button class="app-action-btn danger" onclick="deleteSavedWifiDevice('${encodeURIComponent(d.address)}')" title="Hapus"><i data-lucide="trash-2"></i></button>
      </div>
    `).join('');
    if (typeof lucide !== 'undefined') lucide.createIcons();
  } catch {}
}

async function deleteSavedWifiDevice(encodedAddr) {
  try {
    await api(`/api/wireless/saved/${encodedAddr}`, 'DELETE');
    loadSavedWifiDevices();
    toast('Perangkat dihapus dari daftar tersimpan', 'info', 2000);
  } catch (e) { toast('Gagal hapus: ' + e.message, 'error'); }
}

async function restartAdbServer() {
  toast('Me-restart ADB server…', 'info', 2000);
  try {
    const res = await api('/api/adb/restart', 'POST');
    applyDeviceListToUI(res.devices || [], res.allDevices || []);
    toast(`ADB server siap (${(res.devices || []).length} perangkat aktif)`, 'success', 3000);
  } catch (e) { toast('Gagal restart ADB: ' + e.message, 'error'); }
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

let audioMode = 'pc'; // 'pc' | 'phone' | 'both'

function setAudioMode(mode, btn) {
  audioMode = mode;
  document.querySelectorAll('#audio-mode-group .toggle-btn').forEach(b => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
  updateCmdPreview();
}

function updateCmdPreview() {
  const res = document.getElementById('slider-res')?.value || 720;
  const br = document.getElementById('slider-br')?.value || 8;
  const fps = document.getElementById('slider-fps')?.value || 60;
  const rots = ['0','90','180','270'];
  let cmd = `scrcpy --max-size ${res} --video-bit-rate ${br}M --max-fps ${fps} --orientation ${rots[rotation]}`;
  if (options.stayAwake) cmd += ' -w';
  if (audioMode === 'phone') cmd += ' --no-audio';
  else if (audioMode === 'both') cmd += ' --audio-dup';
  if (options.fullscreen) cmd += ' -f';
  if (options.alwaysOnTop) cmd += ' --always-on-top';
  if (options.borderless) cmd += ' --window-borderless';
  if (options.noControl) cmd += ' --no-control';
  if (options.uhid) cmd += ' --mouse=uhid --keyboard=uhid';
  if (options.record) cmd += ' --record record.mp4';
  if (selectedDeviceSerial) cmd += ` --serial ${selectedDeviceSerial}`;
  const el = document.getElementById('scrcpy-cmd-preview');
  if (el) el.textContent = cmd;
}

async function togglePhoneCrosshair() {
  if (!selectedDeviceSerial) { toast('Pilih perangkat dulu di dropdown atas.', 'warning'); return; }
  try {
    const res = await api('/api/action/pointer-location', 'POST', { serial: selectedDeviceSerial });
    const btn = document.getElementById('btn-pointer-loc');
    if (btn) btn.style.borderColor = res.enabled ? 'var(--accent)' : '';
    toast(
      res.enabled
        ? 'Crosshair Layar HP AKTIF! Geser/tahan klik di jendela Mirror biasa untuk melihat posisi tepat di layar HP (cocok untuk BRImo lewat Wi-Fi).'
        : 'Crosshair Layar HP dimatikan.',
      'success',
      5000
    );
  } catch (e) { toast('Gagal toggle crosshair: ' + e.message, 'error'); }
}

async function launchControlOnly(mode = 'aoa') {
  if (mode === 'aoa' && selectedDeviceSerial && selectedDeviceSerial.includes(':')) {
    toast('Mode Mouse Fisik USB (AOA) butuh kabel USB! Colok kabel USB lalu pilih Z2465N (USB), atau klik "Crosshair HP" untuk Wi-Fi.', 'warning', 6500);
    return;
  }
  if (mode !== 'otg' && !selectedDeviceSerial) {
    toast('Pilih perangkat dulu di dropdown atas.', 'warning');
    return;
  }
  try {
    const res = await api('/api/scrcpy/start', 'POST', {
      controlOnly: mode,
      maxSize: parseInt(document.getElementById('slider-res')?.value || '720', 10),
      bitrate: parseInt(document.getElementById('slider-br')?.value || '8', 10),
      maxFps: parseInt(document.getElementById('slider-fps')?.value || '60', 10),
      rotation,
      deviceSerial: selectedDeviceSerial,
      audioMode,
      ...options
    });
    document.getElementById('btn-stop')?.classList.add('visible');
    document.getElementById('scrcpy-status-dot')?.classList.add('connected');
    document.getElementById('scrcpy-status-text').textContent = `${mode.toUpperCase()} Control (PID: ${res.pid})`;
    toast(
      mode === 'aoa'
        ? 'Mirror + Mouse Fisik USB (AOA) aktif. Klik kiri sekali di dalam jendela scrcpy untuk memunculkan panah mouse di layar HP (tekan Alt untuk lepas).'
        : 'Mode kontrol aktif. Klik kiri sekali di dalam jendela scrcpy (tekan Alt untuk lepas).',
      'success',
      7000
    );
  } catch (e) {
    toast('Gagal start mode kontrol: ' + e.message, 'error', 5000);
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
    audioMode,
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
  toast(`${action === 'install' ? 'Menginstal' : 'Menghapus'} Driver Webcam…`, 'info', 2000);
  try {
    const res = await api('/api/webcam/register', 'POST', { action });
    if (res.success) toast(`Driver Webcam berhasil ${action === 'install' ? 'diinstal' : 'dihapus'}!`, 'success', 5000);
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

// launchWebcam and stopWebcam live in webcam.js (single source of truth)

/* ── RAM Inspector & Deep Cleaner ────────────────────────────────────────── */
let ramAnalysisData = null;
let ramFilterMode = 'all';

function fmtMb(mb) {
  if (mb === null || mb === undefined || isNaN(mb)) return '—';
  if (mb >= 1024) return (mb / 1024).toFixed(2) + ' GB';
  return mb + ' MB';
}

function setRamFilter(mode, btn) {
  ramFilterMode = mode;
  document.querySelectorAll('[data-ram-filter]').forEach(b => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
  renderRamProcesses();
}

async function analyzeRam() {
  const list = document.getElementById('ram-proc-list');
  if (!selectedDeviceSerial) {
    if (list) list.innerHTML = '<div style="text-align:center;padding:36px;color:var(--text-muted)">Hubungkan perangkat Android terlebih dahulu di <strong>Connect Hub</strong> untuk menganalisis RAM.</div>';
    return;
  }
  if (list) list.innerHTML = '<div style="text-align:center;padding:36px;color:var(--text-muted)"><div class="loading" style="margin:0 auto 12px"></div><p>Memindai /proc/meminfo &amp; dumpsys meminfo…</p></div>';

  try {
    const data = await api(`/api/ram/analyze?serial=${encodeURIComponent(selectedDeviceSerial)}`);
    ramAnalysisData = data;
    const m = data.memory;

    document.getElementById('ram-an-total').textContent = fmtMb(m.totalMb);
    document.getElementById('ram-an-used-pct').textContent = `Terpakai ${m.usedPct}%`;
    document.getElementById('ram-an-used').textContent = fmtMb(m.usedMb);
    document.getElementById('ram-an-user-vs-sys').textContent = `App ${fmtMb(data.userRamMb)} · Sistem ${fmtMb(data.systemRamMb)}`;
    document.getElementById('ram-an-avail').textContent = fmtMb(m.availableMb);
    document.getElementById('ram-an-free').textContent = `Free murni ${fmtMb(m.freeMb)}`;
    document.getElementById('ram-an-cache').textContent = fmtMb(m.cachedMb);
    document.getElementById('ram-an-swap').textContent = m.swapTotalMb > 0 ? `Swap/ZRAM ${fmtMb(m.swapUsedMb)} / ${fmtMb(m.swapTotalMb)}` : 'Swap nonaktif';

    const fgEl = document.getElementById('ram-fg-badge');
    if (fgEl) fgEl.textContent = `Foreground: ${data.foregroundPkg || 'Launcher / Home'}`;

    // Update segmented breakdown bar
    const total = Math.max(1, m.totalMb);
    const userPct = Math.min(100, (data.userRamMb / total) * 100);
    const sysMb = Math.max(0, m.usedMb - data.userRamMb);
    const sysPct = Math.min(100 - userPct, (sysMb / total) * 100);
    const cachePct = Math.min(100 - userPct - sysPct, (m.cachedMb / total) * 100);
    const freePct = Math.max(0, 100 - userPct - sysPct - cachePct);

    document.getElementById('ram-seg-user').style.width = userPct.toFixed(1) + '%';
    document.getElementById('ram-seg-sys').style.width = sysPct.toFixed(1) + '%';
    document.getElementById('ram-seg-cache').style.width = cachePct.toFixed(1) + '%';
    document.getElementById('ram-seg-free').style.width = freePct.toFixed(1) + '%';

    document.getElementById('ram-leg-user').textContent = fmtMb(data.userRamMb);
    document.getElementById('ram-leg-sys').textContent = fmtMb(sysMb);
    document.getElementById('ram-leg-cache').textContent = fmtMb(m.cachedMb);
    document.getElementById('ram-leg-free').textContent = fmtMb(m.availableMb);

    // OOM summary chips
    const oomBox = document.getElementById('ram-oom-chips');
    if (oomBox) {
      oomBox.innerHTML = (data.oomSummary || []).map(o =>
        `<span class="mini-tag">${o.label}: <strong style="color:#fff">${fmtMb(o.mb)}</strong></span>`
      ).join('');
    }

    renderRamProcesses();
  } catch (e) {
    if (list) list.innerHTML = `<div style="text-align:center;padding:36px;color:var(--red)">Gagal analisis RAM: ${esc(e.message)}</div>`;
  }
}

function renderRamProcesses() {
  const list = document.getElementById('ram-proc-list');
  const countEl = document.getElementById('ram-proc-count');
  if (!list || !ramAnalysisData) return;

  const q = (document.getElementById('ram-proc-search')?.value || '').trim().toLowerCase();
  const procs = (ramAnalysisData.topProcesses || []).filter(p => {
    if (ramFilterMode === 'user' && !p.isUserApp) return false;
    if (ramFilterMode === 'system' && p.isUserApp) return false;
    if (q && !p.name.toLowerCase().includes(q) && !p.package.toLowerCase().includes(q)) return false;
    return true;
  });

  if (countEl) countEl.textContent = `${procs.length} proses ditampilkan`;
  if (!procs.length) {
    list.innerHTML = '<div style="text-align:center;padding:28px;color:var(--text-muted)">Tidak ada proses yang cocok dengan filter ini.</div>';
    return;
  }

  const maxMb = Math.max(1, procs[0].mb);
  list.innerHTML = '';
  procs.forEach(p => {
    const row = document.createElement('div');
    row.className = 'ram-proc-row';
    const pct = Math.max(4, Math.round((p.mb / maxMb) * 100));
    const barColor = p.isUserApp ? 'var(--accent-hi)' : 'var(--text-muted)';
    const tag = p.isForeground
      ? '<span class="mini-tag" style="background:rgba(var(--green-rgb), 0.18);color:var(--green)">Foreground</span>'
      : p.isUserApp
        ? '<span class="mini-tag" style="background:rgba(var(--accent-rgb),0.22);color:var(--red)">User App</span>'
        : '<span class="mini-tag">System</span>';

    row.innerHTML = `
      <div style="min-width:0">
        <div style="display:flex;align-items:center;gap:8px">
          <strong style="font-size:12.5px;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="${esc(p.name)}">${esc(p.name)}</strong>
          ${tag}
        </div>
        <div style="font-size:10.5px;color:var(--text-muted);margin-top:2px">PID ${p.pid || '—'}${p.detail ? ' · ' + p.detail : ''}</div>
      </div>
      <div class="ram-mini-bar"><div class="ram-mini-fill" style="width:${pct}%;background:${barColor}"></div></div>
      <div style="font-family:var(--font-mono);font-size:12.5px;font-weight:600;color:#fff;text-align:right">${fmtMb(p.mb)}</div>
      <div style="text-align:right"></div>
    `;
    const actCell = row.lastElementChild;
    if (p.canKill) {
      const btn = document.createElement('button');
      btn.className = 'app-action-btn danger';
      btn.innerHTML = '<i data-lucide="square"></i> Force Stop';
      btn.onclick = () => forceStopRamApp(p.package);
      actCell.appendChild(btn);
    } else {
      actCell.innerHTML = `<span style="font-size:10.5px;color:var(--text-muted)">${p.isForeground ? 'Aktif' : 'Dilindungi'}</span>`;
    }
    list.appendChild(row);
  });
  if (typeof lucide !== 'undefined') lucide.createIcons();
}

async function forceStopRamApp(pkg) {
  toast(`Menghentikan ${pkg}...`, 'info', 1800);
  try {
    await api('/api/ram/clean', 'POST', { serial: selectedDeviceSerial, mode: 'smart', packages: [pkg] });
    toast(`${pkg} dihentikan. Memperbarui data RAM…`, 'success', 2500);
    await analyzeRam();
    loadDashboard();
  } catch (e) { toast('Gagal menghentikan: ' + e.message, 'error'); }
}

async function runRamClean(mode = 'smart') {
  if (!selectedDeviceSerial) { toast('Hubungkan HP dulu di Connect Hub.', 'warning'); return; }
  const btn = document.getElementById(mode === 'deep' ? 'btn-ram-deep' : 'btn-ram-smart');
  const origHtml = btn ? btn.innerHTML : '';
  if (btn) { btn.disabled = true; btn.innerHTML = '<span class="loading" style="width:14px;height:14px"></span> Membersihkan RAM…'; }

  try {
    const res = await api('/api/ram/clean', 'POST', { serial: selectedDeviceSerial, mode });
    const banner = document.getElementById('ram-clean-result');
    const txt = document.getElementById('ram-clean-result-text');
    if (banner && txt) {
      txt.textContent = `${res.message} (Tersedia: ${fmtMb(res.before.availableMb)} → ${fmtMb(res.after.availableMb)})`;
      banner.classList.add('show');
    }
    toast(res.message, 'success', 4500);
    await analyzeRam();
    loadDashboard();
  } catch (e) {
    toast('Gagal bersihkan RAM: ' + e.message, 'error', 5000);
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = origHtml; if (typeof lucide !== 'undefined') lucide.createIcons(); }
  }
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
    applyTheme(s.theme, false, s.accentColor);
  } catch {}
}

const THEMES = ['dark', 'konter'];
const DEFAULT_ACCENT = '#f4f4f5';
const THEME_FONTS = 'https://fonts.googleapis.com/css2?family=Big+Shoulders+Display:wght@600;700;800&family=Barlow:wght@400;500;600&family=Barlow+Condensed:wght@500;600&family=Fira+Code:wght@400;500&display=swap';
// Accent swatches tint the Monochrome theme only; Konter HP keeps its own orange
function applyTheme(theme, save = true, accent = currentAccent) {
  const t = THEMES.includes(theme) ? theme : 'dark';
  document.documentElement.dataset.theme = t;
  localStorage.setItem('hubTheme', t);
  if (t === 'konter' && !document.getElementById('theme-fonts')) {
    document.head.insertAdjacentHTML('beforeend', `<link id="theme-fonts" rel="stylesheet" href="${THEME_FONTS}">`);
  }
  document.querySelector('link[rel=icon]').href = t === 'konter' ? '/favicon.ico' : '/favicon.svg';
  const select = document.getElementById('theme-select');
  if (select) select.value = t;
  ['--accent', '--accent-hi', '--accent-rgb', '--accent-ink'].forEach(p => document.documentElement.style.removeProperty(p));
  applyAccentColor(accent, false);
  if (save) api('/api/settings', 'POST', { theme: t }).catch(() => {});
}

let currentAccent = DEFAULT_ACCENT;
function applyAccentColor(color, save = true) {
  const safeColor = /^#[0-9a-f]{6}$/i.test(color) ? color : DEFAULT_ACCENT;
  currentAccent = safeColor;
  document.querySelectorAll('.color-swatch').forEach(sw => sw.classList.toggle('active', sw.dataset.color === safeColor));
  if (save) api('/api/settings', 'POST', { accentColor: safeColor }).catch(()=>{});
  if (document.documentElement.dataset.theme === 'konter') return; // saved for Monochrome, not shown in Konter HP
  const hex = safeColor.replace('#', '');
  const r = parseInt(hex.substring(0, 2), 16);
  const g = parseInt(hex.substring(2, 4), 16);
  const b = parseInt(hex.substring(4, 6), 16);
  const rr = Number.isNaN(r) ? 244 : r;
  const gg = Number.isNaN(g) ? 244 : g;
  const bb = Number.isNaN(b) ? 245 : b;
  const luma = (0.299 * rr + 0.587 * gg + 0.114 * bb);
  const ink = luma > 145 ? '#111113' : '#ffffff';
  document.documentElement.style.setProperty('--accent', safeColor);
  document.documentElement.style.setProperty('--accent-hi', safeColor);
  document.documentElement.style.setProperty('--accent-rgb', `${rr}, ${gg}, ${bb}`);
  document.documentElement.style.setProperty('--accent-ink', ink);
}

/* ── Liquid Studio Extras (Presets, Fix Tabs, Global Search, Live Clock) ── */
function applyMirrorPreset(res, br, fps, btn) {
  const rEl = document.getElementById('slider-res');
  const bEl = document.getElementById('slider-br');
  const fEl = document.getElementById('slider-fps');
  if (rEl) { rEl.value = res; document.getElementById('res-val').textContent = res; }
  if (bEl) { bEl.value = br; document.getElementById('br-val').textContent = br; }
  if (fEl) { fEl.value = fps; document.getElementById('fps-val').textContent = fps; }
  document.querySelectorAll('.preset-card').forEach(c => c.classList.remove('active'));
  if (btn) btn.classList.add('active');
  updateCmdPreview();
  toast(`Preset applied: ${res}p @ ${fps} FPS (${br} Mbps)`, 'info', 2000);
}

function filterFixCategory(cat, btn) {
  document.querySelectorAll('.fix-cat-tab').forEach(b => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
  document.querySelectorAll('.fix-group').forEach(grp => {
    const show = (cat === 'all' || grp.dataset.fixCat === cat);
    grp.classList.toggle('hidden', !show);
  });
}

async function scanAndRefreshDevices() {
  toast('Memindai perangkat ADB…', 'info', 1500);
  await loadGlobalDevices();
  await loadDashboard();
}

function updatePhoneClock() {
  const el = document.getElementById('phone-live-clock');
  if (!el) return;
  const now = new Date();
  el.textContent = now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false });
}

function initGlobalSearch() {
  const input = document.getElementById('global-search-input');
  const pop = document.getElementById('global-search-results');
  if (!input || !pop) return;

  const items = [
    { label: 'Dashboard', type: 'Tab', icon: 'layout-dashboard', run: () => navigateToSection('dashboard') },
    { label: 'Screen Mirror (scrcpy)', type: 'Tab', icon: 'monitor-smartphone', run: () => navigateToSection('launcher') },
    { label: 'PC → HP Stream (VibeStream)', type: 'Tab', icon: 'cast', run: () => navigateToSection('pcstream') },
    { label: 'HP Webcam Studio', type: 'Tab', icon: 'camera', run: () => navigateToSection('webcam') },
    { label: 'ADB Toolbox', type: 'Tab', icon: 'wrench', run: () => navigateToSection('toolbox') },
    { label: 'RAM Cleaner & Inspector', type: 'Tab', icon: 'cpu', run: () => navigateToSection('ram') },
    { label: 'Fix Center (40+ Fixes)', type: 'Tab', icon: 'shield-check', run: () => navigateToSection('fixcenter') },
    { label: 'App Manager', type: 'Tab', icon: 'package', run: () => navigateToSection('apps') },
    { label: 'File Manager', type: 'Tab', icon: 'folder-open', run: () => navigateToSection('files') },
    { label: 'Logcat Viewer', type: 'Tab', icon: 'scroll-text', run: () => navigateToSection('logcat') },
    { label: 'Wireless ADB', type: 'Tab', icon: 'wifi', run: () => navigateToSection('wireless') },
    { label: 'ADB Shell Terminal', type: 'Tab', icon: 'terminal', run: () => navigateToSection('terminal') },
    { label: 'Settings', type: 'Tab', icon: 'settings', run: () => navigateToSection('settings') },
    { label: 'Launch Mirror Sekarang', type: 'Action', icon: 'play', run: () => quickAction('mirror') },
    { label: 'Ambil Screenshot HP', type: 'Action', icon: 'camera', run: () => quickAction('screenshot') },
    { label: 'Clean RAM Perangkat', type: 'Action', icon: 'sparkles', run: () => quickAction('clean-ram') },
    { label: 'Toggle Flashlight', type: 'Action', icon: 'zap', run: () => quickAction('flashlight') },
  ];

  const render = (q) => {
    const query = q.trim().toLowerCase();
    if (!query) { pop.classList.remove('open'); return; }
    const hits = items.filter(i => i.label.toLowerCase().includes(query)).slice(0, 8);
    if (!hits.length) {
      pop.innerHTML = '<div style="padding:12px 12px;font-size:12px;color:var(--text-muted)">Tidak ada hasil cocok</div>';
    } else {
      pop.innerHTML = '';
      hits.forEach(hit => {
        const row = document.createElement('div');
        row.className = 'search-result-row';
        row.innerHTML = `<i data-lucide="${hit.icon}"></i><span>${hit.label}</span><small>${hit.type}</small>`;
        row.onclick = () => { hit.run(); input.value = ''; pop.classList.remove('open'); };
        pop.appendChild(row);
      });
    }
    pop.classList.add('open');
    if (typeof lucide !== 'undefined') lucide.createIcons();
  };

  input.addEventListener('input', e => render(e.target.value));
  document.addEventListener('click', e => { if (!e.target.closest('.global-search-wrap')) pop.classList.remove('open'); });
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      input.focus();
    }
    if (e.key === 'Escape') pop.classList.remove('open');
  });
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
  
  // Save to backend
  api('/api/vcam/method', 'POST', { method }).catch(e => console.error('[VCAM] Failed to set method:', e));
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
    if (selectedDeviceSerial && document.getElementById('section-dashboard').classList.contains('active')) {
      loadDashboard();
    }
  }, Math.max(5, intervalSec) * 1000);
}

/* ── PC -> HP Stream Studio (Handled by js/vibepollo.js) ─────────────────── */
// initPcStreamTab() is defined in /js/vibepollo.js

/* ── Interactive Monochrome Liquid Glass Specular Glint (rAF-throttled) ── */
function initLiquidGlassGlint() {
  let rafPending = false;
  let lastEv = null;
  const selector = '.card, .bento-hero, .telemetry-panel, .bento-meter-tile, .bento-system-tile, .bento-deck-tile, .launch-panel';
  document.addEventListener('pointermove', (e) => {
    lastEv = e;
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => {
      rafPending = false;
      if (!lastEv) return;
      const tile = lastEv.target?.closest?.(selector);
      if (!tile) return;
      const rect = tile.getBoundingClientRect();
      tile.style.setProperty('--mx', `${Math.round(lastEv.clientX - rect.left)}px`);
      tile.style.setProperty('--my', `${Math.round(lastEv.clientY - rect.top)}px`);
    });
  }, { passive: true });
}

/* ── Init ─────────────────────────────────────────────────────────────────── */
window.addEventListener('load', async () => {
  document.querySelectorAll('.js-port').forEach(el => { el.textContent = el.textContent.replace('3000', location.port); }); // show the port the hub really runs on
  lucide.createIcons();
  initLiquidGlassGlint();
  updatePhoneClock();
  setInterval(updatePhoneClock, 15000);
  initGlobalSearch();
  await loadGlobalDevices(); // Await device loading to ensure selectedDeviceSerial is resolved
  loadDashboard();
  updateCmdPreview();
  loadFiles('/sdcard'); // preload
  setupDashboardAutoRefresh(10);
  try {
    const s = await api('/api/settings');
    applyTheme(s.theme, false, s.accentColor);
    setupDashboardAutoRefresh(s.refreshInterval || 10);
  } catch {}
});
