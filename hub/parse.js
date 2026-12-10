// Turn raw phone output into data. Pure functions, covered by test/parse.test.js.

// dumpsys battery -> { level, charging, tempC }
function parseBattery(raw = '') {
  const text = raw.toLowerCase();
  const level = parseInt((raw.match(/level:\s*(\d+)/i) || [])[1], 10) || 0;
  const tenths = parseInt((raw.match(/temperature:\s*(\d+)/i) || [])[1], 10);
  const charging = /(usb|ac|wireless) powered: true/.test(text) ||
    (text.includes('charge counter') && /status: 2\b/.test(text)); // some Sony builds
  return { level, charging, tempC: Number.isNaN(tenths) ? null : tenths / 10 };
}

// /proc/meminfo -> { totalKB, usedKB }
function parseMemory(raw = '') {
  const totalKB = parseInt((raw.match(/MemTotal:\s*(\d+)/i) || [])[1], 10) || 0;
  const availKB = parseInt((raw.match(/MemAvailable:\s*(\d+)/i) || [])[1], 10) || 0;
  return { totalKB, usedKB: totalKB - availKB };
}

// df /data -> { pct, used, total } with GB strings, '?' when unreadable
function parseStorage(raw = '') {
  const line = raw.split('\n').filter(l => l.trim())[1];
  const cols = line ? line.trim().split(/\s+/) : [];
  const total = parseInt(cols[1], 10), used = parseInt(cols[2], 10);
  if (!(total > 0) || Number.isNaN(used)) return { pct: 0, used: '?', total: '?' };
  const gb = kb => (kb / 1024 / 1024).toFixed(1) + ' GB';
  return { pct: Math.round((used / total) * 100), used: gb(used), total: gb(total) };
}

// ls -la -> entries, folders first. Keeps names exactly, including runs of spaces.
// toybox: "drwxrwx--x 4 root sdcard_rw 3488 2024-01-01 12:00 Android"
// older:  "-rw-r--r-- root root 1234 2015-01-01 10:00 name" (no link count)
const LS_LINE = /^([-dlcbps][-rwxsStT]{9}\S*)\s+(?:\d+\s+)?\S+\s+\S+\s+(\d+)\s+(\d{4}-\d\d-\d\d)\s+(\d\d:\d\d)\s(.*)$/;
function parseFileList(raw = '') {
  return raw.split('\n').map(l => l.replace(/\r$/, '')).filter(l => l.trim() && !l.startsWith('total')).map(line => {
    const m = line.match(LS_LINE);
    let perms, size, date, name;
    if (m) { [, perms, size] = m; date = `${m[3]} ${m[4]}`; name = m[5]; }
    else { // unknown format: fall back to splitting on spaces
      const parts = line.trim().split(/\s+/);
      if (parts.length < 8) return null;
      [perms, , , , size] = parts; date = `${parts[5]} ${parts[6]}`; name = parts.slice(7).join(' ');
    }
    name = name.split(' -> ')[0];
    if (!name || name === '.' || name === '..') return null;
    return { name, isDir: perms[0] === 'd', isLink: perms[0] === 'l', size: parseInt(size, 10) || 0, perms, date };
  }).filter(Boolean).sort((a, b) => (b.isDir - a.isDir) || a.name.localeCompare(b.name));
}

// Webcam flip/zoom -> ffmpeg -vf value, or '' for none. Zoom is clamped to 1..4.
function webcamFilter({ flipH, flipV, zoom } = {}) {
  const z = Math.min(4, Math.max(1, Number(zoom) || 1));
  const f = [];
  if (flipH) f.push('hflip');
  if (flipV) f.push('vflip');
  if (z > 1) f.push(`scale=iw*${z}:ih*${z}`, `crop=iw/${z}:ih/${z}`);
  return f.join(',');
}

module.exports = { parseBattery, parseMemory, parseStorage, parseFileList, webcamFilter };
