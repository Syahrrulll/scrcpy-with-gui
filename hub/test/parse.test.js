const test = require('node:test');
const assert = require('node:assert');
const { parseBattery, parseMemory, parseStorage, parseFileList, webcamFilter } = require('../parse');

test('battery: level, charging source and temperature', () => {
  const raw = 'Current Battery Service state:\n  AC powered: false\n  USB powered: true\n  Wireless powered: false\n  status: 2\n  level: 68\n  temperature: 315\n';
  assert.deepStrictEqual(parseBattery(raw), { level: 68, charging: true, tempC: 31.5 });
  assert.strictEqual(parseBattery(raw.replace('USB powered: true', 'USB powered: false')).charging, false);
  assert.strictEqual(parseBattery('AC powered: true\nlevel: 5').charging, true);
  assert.deepStrictEqual(parseBattery(''), { level: 0, charging: false, tempC: null });
});

test('memory and storage', () => {
  assert.deepStrictEqual(parseMemory('MemTotal:  5767168 kB\nMemFree: 1 kB\nMemAvailable:  2097152 kB\n'), { totalKB: 5767168, usedKB: 3670016 });
  const df = 'Filesystem     1K-blocks     Used Available Use% Mounted on\n/dev/block/dm-8 115343360 62914560 52428800  55% /data\n';
  assert.deepStrictEqual(parseStorage(df), { pct: 55, used: '60.0 GB', total: '110.0 GB' });
  assert.deepStrictEqual(parseStorage('error: no devices'), { pct: 0, used: '?', total: '?' });
});

test('file list keeps exact names and puts folders first', () => {
  const raw = [
    'total 48',
    'drwxrwx--x  4 root  sdcard_rw  3488 2024-01-01 12:00 .',
    'drwxrwx--x  4 root  sdcard_rw  3488 2024-01-01 12:00 ..',
    "-rw-rw----  1 u0_a1 media_rw  12345 2024-05-06 07:08 Mom's  photo.jpg",
    'drwxrwx--x  2 root  sdcard_rw  3488 2024-03-02 09:10 DCIM',
    'lrwxrwxrwx  1 root  root         21 2009-01-01 08:00 sdcard -> /storage/self/primary',
    '-rw-r--r-- root root 1234 2015-01-01 10:00 old format.txt\r',
  ].join('\n');
  const list = parseFileList(raw);
  assert.deepStrictEqual(list.map(e => e.name), ['DCIM', "Mom's  photo.jpg", 'old format.txt', 'sdcard']);
  assert.deepStrictEqual(list[1], { name: "Mom's  photo.jpg", isDir: false, isLink: false, size: 12345, perms: '-rw-rw----', date: '2024-05-06 07:08' });
  assert.strictEqual(list[3].isLink, true);
  assert.deepStrictEqual(parseFileList(''), []);
});

test('webcam filter', () => {
  assert.strictEqual(webcamFilter({}), '');
  assert.strictEqual(webcamFilter({ flipH: true, zoom: 2 }), 'hflip,scale=iw*2:ih*2,crop=iw/2:ih/2');
  assert.strictEqual(webcamFilter({ flipV: true, zoom: 99 }), 'vflip,scale=iw*4:ih*4,crop=iw/4:ih/4');
  assert.strictEqual(webcamFilter({ zoom: 'x;rm' }), '');
});
