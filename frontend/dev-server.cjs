const http = require('http');
const fs = require('fs');
const path = require('path');
const { transform } = require('sucrase');

const PORT = 5173;
const API_HOST = 'localhost';
const API_PORT = 4000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.jsx': 'application/javascript; charset=utf-8',
  '.json': 'application/json',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
};

const server = http.createServer((req, res) => {
  const urlPath = req.url.split('?')[0];

  // Proxy /api requests to backend
  if (urlPath.startsWith('/api')) {
    const proxyReq = http.request(
      {
        hostname: API_HOST,
        port: API_PORT,
        path: req.url,
        method: req.method,
        headers: req.headers,
      },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode, proxyRes.headers);
        proxyRes.pipe(res, { end: true });
      }
    );
    proxyReq.on('error', (err) => {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Backend unreachable: ' + err.message }));
    });
    req.pipe(proxyReq, { end: true });
    return;
  }

  let filePath = path.join(__dirname, urlPath === '/' ? 'index.html' : urlPath);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    const publicPath = path.join(__dirname, 'public', urlPath);
    if (fs.existsSync(publicPath) && !fs.statSync(publicPath).isDirectory()) {
      filePath = publicPath;
    } else if (fs.existsSync(filePath + '.jsx')) {
      filePath = filePath + '.jsx';
    } else if (fs.existsSync(filePath + '.js')) {
      filePath = filePath + '.js';
    } else {
      filePath = path.join(__dirname, 'index.html');
    }
  }

  const ext = path.extname(filePath);
  if (ext === '.jpg' || ext === '.jpeg' || ext === '.png') {
    const buf = fs.readFileSync(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] });
    res.end(buf);
    return;
  }
  let content = fs.readFileSync(filePath, 'utf8');

  if (ext === '.jsx' || (ext === '.js' && filePath.includes(`${path.sep}src${path.sep}`))) {
    content = content.replace(/import\s+['"]\.\/index\.css['"];?\s*/g, '');
    content = transform(content, {
      transforms: ['jsx'],
      jsxRuntime: 'classic',
    }).code;
    if (!/import\s+React\b/.test(content)) {
      content = `import React from 'react';\n` + content;
    }
  }

  res.writeHead(200, { 'Content-Type': MIME[ext] || 'text/plain' });
  res.end(content);
});

server.listen(PORT, () => {
  console.log(`Transformation Ashanti Welfare Frontend running on http://localhost:${PORT}`);
});
