/* A tiny web server for trying Retake on your own computer: npm start, then open the address it prints. */
'use strict';
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

function serve(port = 5180) {
  const server = http.createServer((request, response) => {
    const wanted = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const file = path.join(ROOT, wanted.endsWith('/') ? wanted + 'index.html' : wanted);
    if (!file.startsWith(ROOT + path.sep)) { response.writeHead(403).end(); return; }
    fs.readFile(file, (error, data) => {
      if (error) { response.writeHead(404).end('Not found'); return; }
      response.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(data);
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve({ server, address: `http://localhost:${server.address().port}/` }));
  });
}

if (require.main === module) {
  serve(Number(process.env.PORT) || undefined).then(
    ({ address }) => console.log(`Retake is running at ${address}  (Ctrl+C stops it)`),
    error => { console.error(error.code === 'EADDRINUSE' ? 'That port is in use. Try: PORT=5181 npm start' : error.message); process.exitCode = 1; });
}
module.exports = { serve };
