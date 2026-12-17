'use strict';
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

async function serve(t, handler) {
  const seen = [];
  const server = http.createServer((req, res) => {
    let text = '';
    req.on('data', d => { text += d; }).on('end', () => {
      const body = text ? JSON.parse(text) : null;
      seen.push({ url: req.url, headers: req.headers, body });
      const { status = 200, json, text: plain, headers = {} } = handler(body, seen.length, req);
      res.writeHead(status, { 'content-type': json ? 'application/json' : 'text/plain', ...headers });
      res.end(json ? JSON.stringify(json) : plain || '');
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return { url: `http://127.0.0.1:${server.address().port}`, seen };
}
function folder(t, files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lease-ai-agent-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, value] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), typeof value === 'string' ? value : JSON.stringify(value));
  return dir;
}
function cli(dir, args, env = {}) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, [path.join(__dirname, '..', 'bin', 'lease-ai-agent.js'), ...args], { cwd: dir, env: { PATH: process.env.PATH, HOME: dir, ...env } });
    let out = '', err = '';
    child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { err += d; });
    child.on('close', code => resolve({ code, out, err }));
  });
}
const read = (dir, file) => fs.readFileSync(path.join(dir, file), 'utf8');
const learned = (dir, agent) => JSON.parse(read(dir, `learned/${agent}.json`));
module.exports = { serve, folder, cli, read, learned };
