/**
 * ScrcpyHub Unified PC -> HP Stream Studio UI Controller
 * 100% Integrated (GPU H.264 AMF/NVENC/QSV + DXGI ddagrab + WebCodecs 60 FPS + Steam App Library)
 */
function pcsEscape(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const pcsState = {
  info: null,
  apps: [],
  running: false,
  previewPlayer: null
};

async function initPcStreamTab() {
  try {
    const info = await api('/api/pcstream/info');
    pcsState.info = info;
    pcsState.running = Boolean(info.running);

    const caps = info.capabilities || {};
    const gpuEl = document.getElementById('pcs-gpu-name');
    const encStatEl = document.getElementById('pcs-stat-encoder');
    const capStatEl = document.getElementById('pcs-stat-capture');
    if (gpuEl) gpuEl.textContent = caps.gpuName || 'Windows GPU';
    if (encStatEl) encStatEl.textContent = (info.config?.encoder || caps.bestEncoder || 'h264').toUpperCase();
    if (capStatEl) capStatEl.textContent = (info.config?.captureMode || caps.bestCapture || 'ddagrab') === 'ddagrab' ? 'DXGI GPU (ddagrab)' : 'GDI Desktop';

    const monSel = document.getElementById('pcs-monitor');
    if (monSel && Array.isArray(info.monitors)) {
      monSel.innerHTML = info.monitors.map((m) =>
        `<option value="${m.index}">${m.primary ? 'Primary: ' : ''}${pcsEscape(m.name)} (${m.width}×${m.height})</option>`
      ).join('');
    }

    const encSel = document.getElementById('pcs-encoder');
    if (encSel && Array.isArray(caps.availableEncoders)) {
      const labels = {
        h264_amf: 'AMD AMF H.264 (GPU Hardware)',
        h264_nvenc: 'NVIDIA NVENC H.264 (GPU Hardware)',
        h264_qsv: 'Intel QuickSync H.264 (GPU Hardware)',
        h264_mf: 'Windows MediaFoundation H.264 (GPU)',
        libx264: 'x264 Zero-Latency (CPU)'
      };
      encSel.innerHTML = `<option value="auto">Auto Terbaik (${labels[caps.bestEncoder] || caps.bestEncoder})</option>` +
        caps.availableEncoders.map((e) => `<option value="${e}">${labels[e] || e}</option>`).join('');
    }

    const capSel = document.getElementById('pcs-capture');
    if (capSel) {
      capSel.innerHTML = caps.hasDdagrab
        ? `<option value="ddagrab" selected>DXGI Desktop Duplication (GPU · 60 FPS Smooth)</option><option value="gdigrab">GDI Grab (Kompatibilitas)</option>`
        : `<option value="gdigrab" selected>GDI Grab</option>`;
    }

    const lanEl = document.getElementById('pcs-lan-url');
    const localEl = document.getElementById('pcs-local-url');
    if (lanEl) lanEl.textContent = info.lanUrl || 'http://localhost:3007/client.html';
    if (localEl) localEl.textContent = info.localUrl || 'http://localhost:3007/client.html';

    pcsUpdateRunningUI(pcsState.running, info.stats);
    await pcsLoadApps();
  } catch (e) {
    toast('Gagal memuat info PC Stream: ' + e.message, 'error');
  }
}

function pcsUpdateRunningUI(running, stats = null) {
  pcsState.running = running;
  const dot = document.getElementById('pcs-status-dot');
  const txt = document.getElementById('pcs-status-text');
  const pill = document.getElementById('pcs-engine-pill');
  const btnStart = document.getElementById('btn-pcs-start');
  const btnStop = document.getElementById('btn-pcs-stop');

  if (dot) dot.classList.toggle('connected', running);
  if (txt) txt.textContent = running ? 'Live Streaming (GPU H.264)' : 'Standby';
  if (pill) {
    pill.innerHTML = running
      ? `<span class="device-dot connected" style="width:7px;height:7px"></span> Streaming · ${(pcsState.info?.config?.encoder || pcsState.info?.capabilities?.bestEncoder || 'H.264').toUpperCase()}`
      : `<span class="device-dot" style="width:7px;height:7px;background:#38bdf8"></span> Ready · ${(pcsState.info?.capabilities?.bestEncoder || 'GPU H.264').toUpperCase()}`;
  }
  if (btnStart) btnStart.style.display = running ? 'none' : 'inline-flex';
  if (btnStop) btnStop.classList.toggle('visible', running);

  if (stats) pcsRenderStats(stats);
  if (!running) pcsStopPreview();
}

function pcsRenderStats(st) {
  const fpsEl = document.getElementById('pcs-stat-fps');
  const brEl = document.getElementById('pcs-stat-bitrate');
  const encEl = document.getElementById('pcs-stat-encoder');
  const capEl = document.getElementById('pcs-stat-capture');
  if (fpsEl) fpsEl.textContent = st.fps ? `${st.fps} FPS` : (pcsState.running ? '0 FPS' : '—');
  if (brEl) brEl.textContent = st.bitrateMbps !== undefined && pcsState.running ? `${st.bitrateMbps} Mbps` : '—';
  if (encEl && st.encoder && st.encoder !== '—') encEl.textContent = st.encoder.toUpperCase();
  if (capEl && st.capture && st.capture !== '—') capEl.textContent = st.capture === 'ddagrab' ? 'DXGI GPU' : 'GDI';
}

async function startPcStream() {
  const body = {
    monitorIndex: parseInt(document.getElementById('pcs-monitor')?.value || '0', 10),
    resolution: document.getElementById('pcs-resolution')?.value || '1280x720',
    fps: parseInt(document.getElementById('pcs-fps')?.value || '60', 10),
    bitrateMbps: parseInt(document.getElementById('pcs-bitrate')?.value || '12', 10),
    encoder: document.getElementById('pcs-encoder')?.value || 'auto',
    capture: document.getElementById('pcs-capture')?.value || 'ddagrab',
    autoOpenOnPhone: Boolean(document.getElementById('pcs-auto-open')?.checked),
    serial: selectedDeviceSerial || null
  };

  try {
    toast('Menyalakan GPU H.264 Stream Engine...', 'info', 2500);
    const res = await api('/api/pcstream/start', 'POST', body);
    if (pcsState.info) pcsState.info.config = res.config;
    pcsUpdateRunningUI(true);
    if (res.openedOnPhone) {
      toast(
        res.reverseActive
          ? 'Stream GPU 60 FPS aktif & dibuka di HP (Mode WebCodecs Ultra-Low-Latency)!'
          : `Stream GPU 60 FPS aktif & dibuka di HP (${res.lanUrl})!`,
        'success',
        5000
      );
    } else {
      toast(`Stream GPU H.264 aktif! Buka ${res.lanUrl} di HP atau klik "Buka di HP (ADB)".`, 'success', 4500);
    }
  } catch (e) {
    toast('Gagal start stream: ' + e.message, 'error', 5000);
  }
}

async function stopPcStream() {
  try {
    await api('/api/pcstream/stop', 'POST');
    pcsUpdateRunningUI(false);
    toast('PC → HP Stream dihentikan', 'info');
  } catch (e) {
    toast('Gagal stop: ' + e.message, 'error');
  }
}

async function openPcStreamOnPhone() {
  if (!selectedDeviceSerial) {
    toast('Hubungkan HP Android dulu di Connect Hub (USB atau Wireless ADB).', 'warning');
    return;
  }
  try {
    const res = await api('/api/pcstream/open-on-phone', 'POST', { serial: selectedDeviceSerial });
    toast(
      res.reverseActive
        ? 'ADB Reverse aktif! Membuka WebCodecs 60 FPS Client di HP...'
        : `Membuka ${res.url} di HP!`,
      'success',
      4000
    );
  } catch (e) {
    toast('Gagal buka di HP: ' + e.message, 'error');
  }
}

function pcsTogglePreview() {
  const wrap = document.getElementById('pcs-preview-wrap');
  if (pcsState.previewPlayer) {
    pcsStopPreview();
    return;
  }
  if (!pcsState.running) {
    toast('Klik START GPU STREAM dulu sebelum membuka live preview.', 'warning');
    return;
  }
  if (wrap) wrap.style.display = 'block';
  const canvasEl = document.getElementById('pcs-preview-canvas');
  const videoEl = document.getElementById('pcs-preview-video');
  const hudEl = document.getElementById('pcs-preview-hud');
  const btn = document.getElementById('btn-pcs-preview');
  if (btn) btn.textContent = 'Tutup Preview PC';

  pcsState.previewPlayer = new UnifiedH264Player({
    canvasEl,
    videoEl,
    onState: (state, label) => {
      if (hudEl) hudEl.textContent = label;
    },
    onStats: (st) => {
      if (hudEl) hudEl.textContent = `${st.mode} · ${st.renderFps || st.serverFps} FPS · ${st.bitrateMbps} Mbps · ${st.encoder}`;
    }
  });
  pcsState.previewPlayer.connect();
}

function pcsStopPreview() {
  if (pcsState.previewPlayer) {
    pcsState.previewPlayer.disconnect();
    pcsState.previewPlayer = null;
  }
  const wrap = document.getElementById('pcs-preview-wrap');
  const btn = document.getElementById('btn-pcs-preview');
  if (wrap) wrap.style.display = 'none';
  if (btn) btn.textContent = 'Tampilkan Preview di PC';
}

function copyPcStreamUrl(id) {
  const txt = document.getElementById(id)?.textContent || '';
  if (txt && navigator.clipboard) {
    navigator.clipboard.writeText(txt).then(() => toast('URL disalin!', 'success', 2000));
  }
}

/* ── Built-in PC App & Steam Game Library ────────────────────────────────── */
async function pcsLoadApps() {
  const grid = document.getElementById('pcs-apps-grid');
  if (!grid) return;
  try {
    const res = await api('/api/pcstream/apps');
    const apps = res.apps || [];
    pcsState.apps = apps;
    grid.innerHTML = apps.map((a) => `
      <div class="card" style="padding:13px;display:flex;flex-direction:column;gap:8px">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">
          <div style="min-width:0">
            <div style="font-size:13.5px;font-weight:700;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${pcsEscape(a.name)}</div>
            <div style="font-size:11px;color:var(--text-muted);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${pcsEscape(a.desc || a.cmd || 'Desktop')}</div>
          </div>
          <span class="mini-tag">${pcsEscape(a.kind || 'app')}</span>
        </div>
        <div style="display:flex;gap:8px;margin-top:auto">
          <button class="btn-crimson" style="padding:7px 12px;font-size:11.5px;flex:1" onclick="launchPcApp('${pcsEscape(a.id)}')">Launch</button>
          ${a.kind !== 'system' ? `<button class="btn-glass" style="padding:7px 10px;font-size:11.5px" onclick="pcsDeleteApp('${pcsEscape(a.id)}')">Hapus</button>` : ''}
        </div>
      </div>
    `).join('');
  } catch (e) {
    grid.innerHTML = `<div style="color:#fca5a5">${pcsEscape(e.message)}</div>`;
  }
}

async function launchPcApp(appId) {
  try {
    await api('/api/pcstream/launch-app', 'POST', { appId });
    toast('Aplikasi dijalankan di PC!', 'success', 2000);
  } catch (e) {
    toast('Gagal launch app: ' + e.message, 'error');
  }
}

async function pcsAddApp(ev) {
  ev.preventDefault();
  const name = document.getElementById('pcs-new-app-name')?.value.trim();
  const cmd = document.getElementById('pcs-new-app-cmd')?.value.trim();
  if (!name) { toast('Nama aplikasi wajib diisi.', 'warning'); return; }
  try {
    await api('/api/pcstream/apps', 'POST', { name, cmd });
    document.getElementById('pcs-new-app-name').value = '';
    document.getElementById('pcs-new-app-cmd').value = '';
    toast(`"${name}" ditambahkan ke Library!`, 'success');
    await pcsLoadApps();
  } catch (e) {
    toast('Gagal tambah app: ' + e.message, 'error');
  }
}

async function pcsDeleteApp(id) {
  try {
    await api(`/api/pcstream/apps/${encodeURIComponent(id)}`, 'DELETE');
    toast('Aplikasi dihapus', 'info');
    await pcsLoadApps();
  } catch (e) {
    toast('Gagal hapus: ' + e.message, 'error');
  }
}

async function pcsScanSteamGames() {
  try {
    const res = await api('/api/pcstream/apps/scan-steam', 'POST');
    toast(`Steam scan selesai: ditemukan ${res.found} game (${res.added} baru ditambahkan)!`, 'success', 4000);
    await pcsLoadApps();
  } catch (e) {
    toast('Gagal scan Steam: ' + e.message, 'error');
  }
}

async function installMobileCompanionApk() {
  if (!selectedDeviceSerial) {
    toast('Hubungkan HP Android dulu di Connect Hub (atau klik tombol Unduh .APK).', 'warning', 4500);
    return;
  }
  toast('Menginstall ScrcpyHub Mobile APK ke HP via ADB...', 'info', 6000);
  try {
    const res = await api('/api/mobile/install-apk', 'POST', { serial: selectedDeviceSerial });
    toast(res.message || 'ScrcpyHub Mobile berhasil diinstall di HP!', 'success', 5000);
  } catch (e) {
    toast('Gagal install APK: ' + e.message, 'error', 6000);
  }
}

// Listen for real-time server stats via app.js WebSocket hook if available
window.addEventListener('pcstream:stats', (ev) => {
  if (ev.detail) pcsRenderStats(ev.detail);
});
