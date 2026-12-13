/**
 * Minimal static file server for local development.
 *
 *   node serve.js [port]
 *
 * Finora needs to be served over HTTP rather than opened as a file:// page,
 * because ES modules are blocked by the browser's origin rules on file://.
 * Any static server will do — this one exists only so that running the project
 * needs nothing beyond Node, which is already required for the test suite.
 *
 * It is a development convenience, not part of the application, and it is not
 * hardened for exposure beyond localhost.
 */

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const PORT = Number(process.argv[2]) || 8123;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.md': 'text/markdown; charset=utf-8'
};

/** Resolves a request path inside ROOT, refusing anything that escapes it. */
function resolvePath(urlPath) {
  const decoded = decodeURIComponent(urlPath.split('?')[0]);
  const relative = normalize(decoded).replace(/^([/\\])+/, '');
  const target = join(ROOT, relative);
  if (target !== ROOT.replace(/[/\\]$/, '') && !target.startsWith(ROOT)) return null;
  return target;
}

const server = createServer(async (request, response) => {
  try {
    let target = resolvePath(request.url === '/' ? '/index.html' : request.url);
    if (!target) {
      response.writeHead(403).end('Forbidden');
      return;
    }

    let info = await stat(target).catch(() => null);
    if (info && info.isDirectory()) {
      target = join(target, 'index.html');
      info = await stat(target).catch(() => null);
    }
    if (!info) {
      response.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
      return;
    }

    const body = await readFile(target);
    response.writeHead(200, {
      'content-type': TYPES[extname(target).toLowerCase()] || 'application/octet-stream',
      'cache-control': 'no-cache'
    }).end(body);
  } catch (error) {
    response.writeHead(500, { 'content-type': 'text/plain' }).end('Server error');
    console.error(error);
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Finora running at http://localhost:${PORT}`);
  console.log(`Tests at        http://localhost:${PORT}/tests/`);
});
