import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const distDir = path.resolve(import.meta.dirname, 'dist');
const rawPort = process.env.PORT ?? '3000';
const port = Number(rawPort);
const host = process.env.HOST || '127.0.0.1';

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error(`Puerto inválido: "${rawPort}". Usa un puerto fijo válido (por defecto 3000).`);
  process.exit(1);
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.data': 'application/octet-stream',
  '.onnx': 'application/octet-stream',
  '.bin': 'application/octet-stream',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

if (!fs.existsSync(distDir)) {
  console.error('No se encontró la carpeta dist/. Ejecuta primero "npm run build".');
  process.exit(1);
}

const ISOLATION_HEADERS = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'credentialless',
  'X-Content-Type-Options': 'nosniff',
};

function sendPlainError(res, statusCode, message) {
  res.writeHead(statusCode, {
    ...ISOLATION_HEADERS,
    'Content-Type': 'text/plain; charset=utf-8',
  });
  res.end(message);
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, {
      ...ISOLATION_HEADERS,
      Allow: 'GET, HEAD',
      'Content-Type': 'text/plain; charset=utf-8',
    });
    res.end('Método no permitido');
    return;
  }

  let pathname;
  try {
    const reqUrl = new URL(req.url || '/', `http://${host}:${port}`);
    pathname = decodeURIComponent(reqUrl.pathname);
  } catch {
    sendPlainError(res, 400, 'URL malformada');
    return;
  }

  const normalizedRel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const resolvedPath = path.resolve(distDir, normalizedRel);

  if (resolvedPath !== distDir && !resolvedPath.startsWith(distDir + path.sep)) {
    sendPlainError(res, 403, 'Acceso denegado');
    return;
  }

  let filePath = resolvedPath;
  let existsAsFile = false;

  try {
    const stat = fs.statSync(filePath);
    if (stat.isFile()) {
      existsAsFile = true;
    }
  } catch {
    existsAsFile = false;
  }

  if (!existsAsFile) {
    const requestedExt = path.extname(resolvedPath).toLowerCase();
    const looksLikeAsset =
      (requestedExt !== '' && requestedExt !== '.html') ||
      normalizedRel.startsWith('assets/');

    if (looksLikeAsset) {
      sendPlainError(res, 404, 'Recurso no encontrado');
      return;
    }

    filePath = path.join(distDir, 'index.html');
    if (!fs.existsSync(filePath)) {
      sendPlainError(res, 404, 'No se encontró index.html en dist/');
      return;
    }
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const noCache =
    ext === '.html' || ext === '.webmanifest' || filePath.endsWith('sw.js');

  res.writeHead(200, {
    ...ISOLATION_HEADERS,
    'Content-Type': contentType,
    'Cache-Control': noCache
      ? 'no-cache'
      : 'public, max-age=31536000',
  });

  if (req.method === 'HEAD') {
    res.end();
    return;
  }

  const stream = fs.createReadStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) {
      sendPlainError(res, 500, 'Error al leer el recurso estático');
    } else {
      res.destroy();
    }
  });
  stream.pipe(res);
});

server.on('error', (err) => {
  if (err && typeof err === 'object' && 'code' in err && err.code === 'EADDRINUSE') {
    console.error(
      `El puerto fijo ${port} en ${host} ya está ocupado. Cierra el otro proceso antes de iniciar Escriba Local (no se cambia de puerto automáticamente para conservar IndexedDB y las cachés del origen).`
    );
    process.exit(1);
  }
  console.error('No se pudo iniciar el servidor local:', err);
  process.exit(1);
});

server.listen(port, host, () => {
  console.log(`Escriba Local disponible sin privilegios en http://${host}:${port}`);
});
