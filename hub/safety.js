// Guards for anything that reaches a command line or comes from the browser.
// adb and scrcpy are started with execFile (no cmd.exe), so Windows never parses
// request values; values that end up in the phone's shell go through shQuote.

const SERIAL = /^\w[\w.:-]*$/;       // usb serials, emulator-5554, 192.168.1.5:5555; no leading '-' (adb option)
const PACKAGE = /^[A-Za-z][\w.]*$/;   // com.example.app
const KEYCODE = /^(KEYCODE_[A-Z0-9_]+|\d+)$/;
const HOST = /^[\w.-]+$/;             // ip or hostname, no port

// Wi-Fi devices (192.168.1.5:5555, or adb-XXXX._adb-tls-connect._tcp from pairing) can be
// disconnected with `adb disconnect`; a USB device only by unplugging it.
const isNetworkSerial = (serial) => SERIAL.test(String(serial)) && /:\d+$|\._adb/.test(serial);

// Quote one value for the phone's POSIX shell: 'it'\''s' -> it's
function shQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

// Build adb's argument list. A string is only for fixed commands written in this
// repo: 'shell <cmd>' passes <cmd> whole to the phone's shell, anything else
// splits on spaces. Request values must arrive as array items or be shQuote'd.
function adbArgv(args, serial) {
  const argv = Array.isArray(args) ? args.map(String)
    : args.startsWith('shell ') ? ['shell', args.slice(6)]
    : args.trim().split(/\s+/);
  if (serial) {
    if (!SERIAL.test(serial)) throw new Error('Invalid device serial');
    argv.unshift('-s', serial);
  }
  return argv;
}

// Only this PC may talk to the hub: Host stops DNS rebinding, Origin stops other
// websites. Requests without Origin (address bar, <img>, OBS, curl, the phone app) are
// allowed; every cross-site POST and WebSocket from a browser carries one.
// extraHosts: this PC's own network addresses, only when the hub is opened to the LAN.
const hostsFor = (port, extraHosts = []) =>
  ['localhost', '127.0.0.1', '[::1]', ...extraHosts].map(h => `${h}:${port}`);
function isAllowedHost(host, port, extraHosts) {
  return hostsFor(port, extraHosts).includes(String(host || '').toLowerCase());
}
function isAllowedOrigin(origin, port, extraHosts) {
  return origin === undefined || hostsFor(port, extraHosts).map(h => `http://${h}`).includes(origin);
}

module.exports = { SERIAL, PACKAGE, KEYCODE, HOST, isNetworkSerial, shQuote, adbArgv, isAllowedHost, isAllowedOrigin };
