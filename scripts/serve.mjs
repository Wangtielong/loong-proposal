#!/usr/bin/env node
// Zero-dependency static preview server for Loong Proposal
// Usage: node scripts/serve.mjs [projectDir] [port]
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const projectDir = path.resolve(process.argv[2] || '.');
const port = +(process.argv[3] || process.env.PORT || 8788);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.otf': 'font/otf',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
};

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  const defFile = fs.existsSync(path.join(projectDir, 'proposal.html')) ? 'proposal.html' : 'index.html';
  const rel = urlPath === '/' ? defFile : urlPath.replace(/^\/+/, '');
  const full = path.resolve(projectDir, rel);
  if (!full.startsWith(projectDir) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    res.writeHead(404); res.end('Not Found'); return;
  }
  const ext = path.extname(full).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(full).pipe(res);
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Loong Proposal 本地预览已启动: http://127.0.0.1:${server.address().port}/proposal.html`);
});
