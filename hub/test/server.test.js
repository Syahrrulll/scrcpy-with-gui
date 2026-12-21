// Starts the real server on a spare port and checks that the guards in safety.js
// actually run before the routes. Moving a route above them makes this fail.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const http = require('node:http');
const path = require('node:path');

const PORT = 3917;
let server;

function request(method, urlPath, headers = {}, body) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: PORT, method, path: urlPath, headers: { host: `localhost:${PORT}`, ...headers } }, res => {
      let data = '';
      res.on('data', d => { data += d; });
      res.on('end', () => resolve({ status: res.statusCode, body: data }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

before(async () => {
  server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, SCRCPYHUB_PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server did not start')), 15000);
    server.stdout.on('data', d => { if (String(d).includes(`:${PORT}`)) { clearTimeout(timer); resolve(); } });
    server.on('exit', code => reject(new Error(`server exited ${code}`)));
  });
});
after(() => server && server.kill());

test('the hub page loads from this PC', async () => {
  assert.strictEqual((await request('GET', '/')).status, 200);
});

test('another website cannot call the API', async () => {
  const r = await request('POST', '/api/action/keyevent', { origin: 'https://evil.example', 'content-type': 'application/json' }, '{"key":"KEYCODE_HOME"}');
  assert.strictEqual(r.status, 403);
});

test('a page reached through another host name (DNS rebinding) is refused', async () => {
  assert.strictEqual((await request('GET', '/api/devices', { host: `evil.example:${PORT}` })).status, 403);
});

test('a command hidden in the device serial never reaches adb', async () => {
  const r = await request('POST', '/api/action/screenshot', { 'content-type': 'application/json' }, '{"serial":"x & calc"}');
  assert.strictEqual(r.status, 400);
  assert.match(r.body, /Invalid device serial/);
});

test('launch-app ignores a command sent in the request', async () => {
  const r = await request('POST', '/api/pcstream/launch-app', { 'content-type': 'application/json' }, '{"appId":"nope","cmd":"calc.exe"}');
  assert.strictEqual(r.status, 400);
});
