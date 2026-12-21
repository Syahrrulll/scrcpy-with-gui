// Load available cameras for selected device
async function loadCameras() {
  const statusEl = document.getElementById('wc-camera-loading-status');
  const select = document.getElementById('wc-camera-id');
  if (!select) return;
  
  try {
    const serial = selectedDeviceSerial || '';
    if (!serial) {
      if (statusEl) {
        statusEl.textContent = 'Pilih HP terlebih dahulu di Dashboard';
        statusEl.style.color = 'var(--red)';
      }
      // Use fallback list
      select.innerHTML = `
        <option value="0">Kamera Belakang Utama (ID 0)</option>
        <option value="1">Kamera Depan (ID 1)</option>
        <option value="2">Kamera Belakang 2 (ID 2)</option>
      `;
      return;
    }
    
    if (statusEl) {
      statusEl.textContent = `Mendeteksi kamera HP (${serial})...`;
      statusEl.style.color = 'var(--accent)';
    }
    
    const data = await api(`/api/device/cameras?serial=${serial}`);
    
    select.innerHTML = '';
    if (data.cameras && data.cameras.length > 0) {
      data.cameras.forEach(cam => {
        const opt = document.createElement('option');
        opt.value = cam.id;
        opt.textContent = `Camera ${cam.id} (${cam.description})`;
        select.appendChild(opt);
      });
      console.log(`[WEBCAM] Loaded ${data.cameras.length} cameras`);
      if (statusEl) {
        statusEl.textContent = `Terdeteksi ${data.cameras.length} kamera untuk HP ${serial}`;
        statusEl.style.color = 'var(--green)';
      }
    } else {
      // Fallback to default list
      select.innerHTML = `
        <option value="0">Kamera Belakang Utama (ID 0)</option>
        <option value="1">Kamera Depan (ID 1)</option>
        <option value="2">Kamera Belakang 2 (ID 2)</option>
      `;
      console.log('[WEBCAM] No cameras detected, using fallback list');
      if (statusEl) {
        statusEl.textContent = `⚠️ Ggal mendeteksi kamera HP ${serial}, menggunakan fallback list.`;
        statusEl.style.color = 'var(--red)';
      }
    }
  } catch (e) {
    console.error('Failed to load cameras:', e);
    if (statusEl) {
      statusEl.textContent = `❌ Gagal: ${e.message}`;
      statusEl.style.color = 'var(--red)';
    }
  }
}

// ── Virtual Camera Driver Management ──────────────────────────────────────────

async function checkDriverStatus() {
  const msgEl = document.getElementById('driver-status-msg');
  if (msgEl) msgEl.textContent = 'Mengecek status driver...';
  try {
    const data = await api('/api/webcam/driver-status');
    if (msgEl) {
      if (data.status === 'ready') {
        msgEl.style.color = 'var(--green)';
        msgEl.textContent = 'Driver terinstall — Virtual Camera siap digunakan';
      } else if (data.status === 'unregistered') {
        msgEl.style.color = '#f59e0b';
        msgEl.textContent = 'DLL tersedia tapi belum diregister. Klik Install Driver.';
      } else {
        msgEl.style.color = 'var(--red)';
        msgEl.textContent = data.message || 'DLL tidak ditemukan';
      }
    }
  } catch (e) {
    if (msgEl) { msgEl.style.color = 'var(--red)'; msgEl.textContent = 'Gagal cek driver: ' + e.message; }
  }
}

async function installDriver() {
  const btn = document.getElementById('btn-install-driver');
  if (btn) btn.textContent = '⏳ Installing...';
  try {
    const res = await api('/api/webcam/register', 'POST', { action: 'install' });
    toast(res.success ? '✅ Driver berhasil diinstall!' : '❌ ' + res.error, res.success ? 'success' : 'error', 4000);
    checkDriverStatus();
    loadSystemDrivers();
  } catch (e) {
    toast('❌ Gagal install driver: ' + e.message, 'error', 5000);
    if (btn) btn.innerHTML = '<i data-lucide="download"></i> Install Driver';
  } finally {
    if (btn) btn.innerHTML = '<i data-lucide="download"></i> Install Driver';
    if (typeof lucide !== 'undefined') lucide.createIcons();
  }
}

async function uninstallDriver() {
  try {
    const res = await api('/api/webcam/register', 'POST', { action: 'uninstall' });
    toast(res.success ? '✅ Driver diuninstall' : '❌ ' + res.error, res.success ? 'info' : 'error', 3000);
    checkDriverStatus();
    loadSystemDrivers();
  } catch (e) { toast('❌ Gagal: ' + e.message, 'error'); }
}

async function loadSystemDrivers() {
  const listEl = document.getElementById('system-drivers-list');
  if (!listEl) return;
  listEl.innerHTML = '<div style="font-size:11px;color:var(--text-muted)">Mengecek kamera di Windows...</div>';
  
  try {
    const data = await api('/api/webcam/system-drivers');
    listEl.innerHTML = '';
    
    if (data.devices && data.devices.length > 0) {
      data.devices.forEach(dev => {
        const item = document.createElement('div');
        item.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:6px 8px;background:rgba(255,255,255,0.05);border-radius:4px;font-size:11px;';
        
        const isCustom = dev.name.toLowerCase().includes('scrcpyhub') || dev.name.toLowerCase().includes('obs virtual');
        const nameColor = isCustom ? 'var(--accent)' : 'var(--text)';
        const fontWeight = isCustom ? 'bold' : 'normal';
        
        item.innerHTML = `
          <span style="color:${nameColor};font-weight:${fontWeight};display:inline-flex;align-items:center;gap:6px"><i data-lucide="camera" style="width:13px;height:13px"></i> ${dev.name}</span>
          <span style="font-size:9px;color:var(--text-muted);background:rgba(255,255,255,0.08);padding:2px 6px;border-radius:999px">${dev.type}</span>
        `;
        listEl.appendChild(item);
      });
      if (typeof lucide !== 'undefined') lucide.createIcons();
    } else {
      listEl.innerHTML = '<div style="font-size:11px;color:var(--red)">Tidak ada kamera terdeteksi di Windows</div>';
    }
  } catch (e) {
    listEl.innerHTML = `<div style="font-size:11px;color:var(--red)">Gagal memuat: ${e.message}</div>`;
  }
}

// Initialize webcam tab
async function initWebcamTab() {
  await loadCameras();
  updateWebcamPreview();
  checkDriverStatus(); // Auto-check driver status on tab open
  loadSystemDrivers(); // Auto-load available DirectShow cameras on tab open

  try {
    const res = await api('/api/check/ffmpeg');
    const dot = document.getElementById('ffmpeg-status-dot');
    const txt = document.getElementById('ffmpeg-status-text');
    if (dot && txt) {
      if (res.available) {
        dot.classList.add('connected');
        txt.textContent = `ffmpeg ${res.version} tersedia`;
        txt.style.color = 'var(--green)';
      } else {
        dot.classList.remove('connected');
        txt.innerHTML = `<strong>ffmpeg tidak ditemukan!</strong> Install ffmpeg dan tambahkan ke PATH Windows.`;
        txt.style.color = 'var(--red)';
      }
    }
  } catch(e) {
    const txt = document.getElementById('ffmpeg-status-text');
    if (txt) txt.textContent = 'Gagal cek ffmpeg: ' + e.message;
  }
  
  // Check OBS status
  checkOBSStatus();
}

async function launchWebcam() {
  if (!selectedDeviceSerial) {
    toast('Hubungkan HP terlebih dahulu di Connect Hub.', 'warning');
    return;
  }
  const ffmpegCheck = await api('/api/check/ffmpeg').catch(() => ({ available: false }));
  if (!ffmpegCheck.available) {
    toast('ffmpeg tidak tersedia! Install ffmpeg dan tambahkan ke PATH Windows dulu.', 'error', 6000);
    return;
  }
  const cameraId = document.getElementById('wc-camera-id')?.value || '0';
  const resolution = document.getElementById('wc-resolution')?.value || '1280x720';
  const fps = document.getElementById('wc-fps')?.value || '15';
  const rotation = document.getElementById('wc-rotation')?.value || '0';
  const flipH = document.getElementById('wc-flip-horizontal')?.checked || false;
  const flipV = document.getElementById('wc-flip-vertical')?.checked || false;
  const zoom = document.getElementById('wc-zoom')?.value || '10';
  const showWindow = document.getElementById('wc-show-window')?.checked || false;
  const method = document.getElementById('vcam-method')?.value || 'obs-driver';
  
  try {
    await api('/api/scrcpy/start', 'POST', {
      videoSource: 'camera',
      method,
      cameraId: parseInt(cameraId),
      cameraSize: resolution,
      cameraFps: parseInt(fps),
      rotation: parseInt(rotation),
      flipHorizontal: flipH,
      flipVertical: flipV,
      zoom: parseFloat(zoom) / 10,
      deviceSerial: selectedDeviceSerial,
      enableOBS: method === 'obs-automation',
      showWindow: showWindow
    });
    
    document.getElementById('webcam-status-text').textContent = 'Aktif';
    document.getElementById('webcam-status-dot').classList.add('connected');
    document.getElementById('btn-webcam-start').style.display = 'none';
    document.getElementById('btn-webcam-stop').classList.add('visible');
    document.getElementById('wc-preview-container').style.display = 'block';
    document.getElementById('wc-preview-img').src = '/api/webcam/preview.mjpg?' + Date.now();
    
    toast('Webcam berhasil dijalankan!', 'success');
  } catch (e) {
    toast('Gagal start webcam: ' + e.message, 'error');
  }
}

async function stopWebcam() {
  try {
    await api('/api/scrcpy/stop', 'POST');
    document.getElementById('webcam-status-text').textContent = 'Tidak aktif';
    document.getElementById('webcam-status-dot').classList.remove('connected');
    document.getElementById('btn-webcam-start').style.display = 'inline-flex';
    document.getElementById('btn-webcam-stop').classList.remove('visible');
    const pContainer = document.getElementById('wc-preview-container');
    const pImg = document.getElementById('wc-preview-img');
    if (pContainer) pContainer.style.display = 'none';
    if (pImg) pImg.src = '';
    toast('Webcam dihentikan', 'info');
  } catch (e) {
    toast('Gagal stop webcam: ' + e.message, 'error');
  }
}

// Load devices when webcam tab is opened
document.querySelectorAll('.nav-item').forEach(item => {
  item.addEventListener('click', e => {
    const target = item.dataset.section;
    if (target === 'webcam') {
      loadGlobalDevices();
    }
  });
});

// ── Real-Time Webcam Controls ────────────────────────────────────────────────

let webcamUpdateTimeout = null;

// Debounce helper
function debounce(func, delay) {
  return function(...args) {
    clearTimeout(webcamUpdateTimeout);
    webcamUpdateTimeout = setTimeout(() => func.apply(this, args), delay);
  };
}

// Send webcam settings update via WebSocket
function sendWebcamUpdate() {
  // Check if webcam is running
  const isRunning = document.getElementById('btn-webcam-stop')?.classList.contains('visible');
  if (!isRunning) {
    console.log('[WEBCAM] Webcam not running, skipping update');
    return;
  }
  
  // Check if WebSocket is connected
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    console.warn('[WEBCAM] WebSocket not connected');
    toast('WebSocket tidak terhubung', 'error');
    return;
  }
  
  // Gather current settings
  const settings = {
    zoom: parseFloat(document.getElementById('wc-zoom')?.value || 10) / 10,
    flipH: document.getElementById('wc-flip-horizontal')?.checked || false,
    flipV: document.getElementById('wc-flip-vertical')?.checked || false,
    rotation: parseInt(document.getElementById('wc-rotation')?.value || 0),
    cameraId: document.getElementById('wc-camera-id')?.value || '0'
  };
  
  console.log('[WEBCAM] Sending settings update:', settings);
  
  // Show updating indicator
  showWebcamUpdating();
  
  // Send via WebSocket
  ws.send(JSON.stringify({
    type: 'webcam:update-settings',
    settings
  }));
}

// Show updating indicator
function showWebcamUpdating() {
  const statusText = document.getElementById('webcam-status-text');
  if (statusText) {
    statusText.textContent = '🔄 Updating...';
  }
  toast('🔄 Updating webcam settings...', 'info');
}

// Hide updating indicator
function hideWebcamUpdating() {
  const statusText = document.getElementById('webcam-status-text');
  if (statusText) {
    statusText.textContent = 'Aktif';
  }
}

// Attach event listeners when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
  // Zoom slider - debounced (500ms)
  const zoomSlider = document.getElementById('wc-zoom');
  if (zoomSlider) {
    zoomSlider.addEventListener('input', debounce(() => {
      sendWebcamUpdate();
    }, 500));
  }
  
  // Flip toggles - immediate
  const flipH = document.getElementById('wc-flip-horizontal');
  if (flipH) {
    flipH.addEventListener('change', () => {
      sendWebcamUpdate();
    });
  }
  
  const flipV = document.getElementById('wc-flip-vertical');
  if (flipV) {
    flipV.addEventListener('change', () => {
      sendWebcamUpdate();
    });
  }
  
  // Rotation dropdown - immediate
  const rotation = document.getElementById('wc-rotation');
  if (rotation) {
    rotation.addEventListener('change', () => {
      sendWebcamUpdate();
    });
  }
  
  // Camera ID dropdown - immediate
  const cameraId = document.getElementById('wc-camera-id');
  if (cameraId) {
    cameraId.addEventListener('change', () => {
      sendWebcamUpdate();
    });
  }
});

// Listen for WebSocket messages related to webcam
if (typeof ws !== 'undefined') {
  const originalOnMessage = ws.onmessage;
  ws.addEventListener('message', (e) => {
    try {
      const data = JSON.parse(e.data);
      
      if (data.type === 'webcam:updating') {
        showWebcamUpdating();
      }
      
      if (data.type === 'webcam:updated') {
        hideWebcamUpdating();
        toast('✅ Webcam updated successfully', 'success');
        
        // Refresh preview to show new settings
        const previewImg = document.getElementById('wc-preview-img');
        if (previewImg && previewImg.src) {
          previewImg.src = '/api/webcam/preview.mjpg?' + Date.now();
        }
      }
      
      if (data.type === 'webcam:error') {
        hideWebcamUpdating();
        toast('❌ ' + data.message, 'error');
      }
      
      if (data.type === 'webcam:warning') {
        toast(data.message, 'warning', 12000);
      }

      if (data.type === 'webcam:vcam_status') {
        if (data.ok) {
          toast(`Kamera Desktop aktif: ${data.device} (${data.detail}) — pilih di Zoom / Discord / Meet!`, 'success', 7000);
        } else {
          toast(data.message || 'Driver Virtual Camera belum terdaftar. Klik Install Driver.', 'warning', 10000);
        }
      }
    } catch (err) {
      // Ignore parse errors
    }
  });
}
