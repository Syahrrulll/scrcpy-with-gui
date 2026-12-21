const test = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const { shQuote, adbArgv, isAllowedHost, isAllowedOrigin, isNetworkSerial, SERIAL, PACKAGE } = require('../safety');

test('adbArgv keeps request values as single arguments', () => {
  assert.deepStrictEqual(adbArgv(['pull', '/sdcard/a b&c.png', 'C:\\x y.png'], 'R58M'), ['-s', 'R58M', 'pull', '/sdcard/a b&c.png', 'C:\\x y.png']);
  assert.deepStrictEqual(adbArgv('shell dumpsys battery | grep "USB powered"'), ['shell', 'dumpsys battery | grep "USB powered"']);
  assert.deepStrictEqual(adbArgv('tcpip 5555', '192.168.1.5:5555'), ['-s', '192.168.1.5:5555', 'tcpip', '5555']);
});

test('adbArgv refuses a serial that could carry a command', () => {
  for (const bad of ['x&calc', 'x" & calc', 'a b', 'x|y', '-s']) {
    assert.throws(() => adbArgv('devices', bad), /Invalid device serial/, bad);
  }
  assert.ok(SERIAL.test('emulator-5554') && SERIAL.test('R58M12ABC'));
});

test('only Wi-Fi devices count as disconnectable', () => {
  assert.ok(isNetworkSerial('192.168.1.5:42279'));
  assert.ok(isNetworkSerial('adb-R58M12ABC-xYz._adb-tls-connect._tcp'));
  for (const usb of ['R58M12ABC', 'emulator-5554', '', undefined, 'x&calc:5555']) assert.ok(!isNetworkSerial(usb), String(usb));
});

test('package names allow real packages only', () => {
  assert.ok(PACKAGE.test('com.whatsapp') && PACKAGE.test('id.dana_2'));
  for (const bad of ['x&calc', 'com.a;reboot', '../x', '.x', '']) assert.ok(!PACKAGE.test(bad), bad);
});

test('shQuote gives the phone shell back the exact text', { skip: require('node:child_process').spawnSync('sh', ['-c', 'true']).status !== 0 && 'needs a POSIX sh' }, () => {
  for (const v of ["Mom's photos", '$(reboot)', '"; rm -rf /sdcard; "', 'a`id`b', 'plain']) {
    assert.strictEqual(execFileSync('sh', ['-c', `printf %s ${shQuote(v)}`]).toString(), v);
  }
});

test('shQuote output has no unquoted shell syntax', () => {
  assert.strictEqual(shQuote("it's"), `'it'\\''s'`);
  assert.strictEqual(shQuote('$(reboot)'), `'$(reboot)'`);
});

test('only this PC and the hub page may call the API', () => {
  assert.ok(isAllowedHost('localhost:3006', 3006));
  assert.ok(isAllowedHost('127.0.0.1:3006', 3006));
  assert.ok(!isAllowedHost('evil.example:3006', 3006));   // DNS rebinding
  assert.ok(!isAllowedHost('192.168.1.20:3006', 3006));
  assert.ok(!isAllowedHost(undefined, 3006));
  assert.ok(isAllowedOrigin(undefined, 3006));            // address bar, OBS, curl
  assert.ok(isAllowedOrigin('http://localhost:3006', 3006));
  assert.ok(!isAllowedOrigin('https://evil.example', 3006));
  assert.ok(!isAllowedOrigin('null', 3006));              // sandboxed iframe, file://
  assert.ok(!isAllowedOrigin('http://localhost:4000', 3006));
});

test('LAN mode adds only this PC\'s own addresses', () => {
  const lan = ['192.168.1.20'];
  assert.ok(isAllowedHost('192.168.1.20:3007', 3007, lan));
  assert.ok(isAllowedOrigin('http://192.168.1.20:3007', 3007, lan)); // client.html opened from the phone
  assert.ok(!isAllowedHost('192.168.1.99:3007', 3007, lan));
  assert.ok(!isAllowedHost('evil.example:3007', 3007, lan));
  assert.ok(!isAllowedOrigin('https://evil.example', 3007, lan));
  assert.ok(!isAllowedHost('192.168.1.20:3007', 3007));               // off unless asked for
});
