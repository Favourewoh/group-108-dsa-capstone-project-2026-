import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DomainError } from '../domain/errors.js';
import { createApiRouter } from './routes.js';
import { applySecurityHeaders } from './securityHeaders.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_PUBLIC_DIR = path.resolve(__dirname, '../../public');

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
});

function sendJson(res, statusCode, payload) {
  applySecurityHeaders(res);
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function sendError(res, statusCode, code, message, details) {
  sendJson(res, statusCode, {
    error: {
      code,
      message,
      ...(details !== undefined ? { details } : {}),
    },
  });
}

async function readJsonBody(req, maxBytes = 1_048_576) {
  const chunks = [];
  let totalBytes = 0;

  for await (const chunk of req) {
    totalBytes += chunk.length;
    if (totalBytes > maxBytes) {
      throw new DomainError('PAYLOAD_TOO_LARGE', 'Request body exceeds maximum allowed size');
    }
    chunks.push(chunk);
  }

  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (raw.length === 0) {
    return {};
  }

  try {
    return JSON.parse(raw);
  } catch {
    throw new DomainError('INVALID_JSON', 'Request body is not valid JSON');
  }
}

function resolveSafeStaticPath(publicDir, urlPathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPathname);
  } catch {
    return null;
  }

  if (decoded.includes('\0')) {
    return null;
  }

  const relativePath = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  const rootResolved = path.resolve(publicDir);
  const candidate = path.resolve(rootResolved, relativePath);
  const rootWithSep = rootResolved.endsWith(path.sep) ? rootResolved : `${rootResolved}${path.sep}`;

  if (candidate !== rootResolved && !candidate.startsWith(rootWithSep)) {
    return null;
  }

  return candidate;
}

async function tryServeStatic(req, res, pathname, publicDir) {
  const method = (req.method ?? 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    return false;
  }

  const filePath = resolveSafeStaticPath(publicDir, pathname);
  if (!filePath) {
    sendError(res, 403, 'FORBIDDEN', 'Access to path is denied');
    return true;
  }

  try {
    const stat = await fs.stat(filePath);
    if (!stat.isFile()) {
      return false;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
    applySecurityHeaders(res);
    const headers = {
      'Content-Type': contentType,
      'Content-Length': stat.size,
    };

    if (method === 'HEAD') {
      res.writeHead(200, headers);
      res.end();
      return true;
    }

    const content = await fs.readFile(filePath);
    res.writeHead(200, headers);
    res.end(content);
    return true;
  } catch (err) {
    if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) {
      return false;
    }
    throw err;
  }
}

function mapDomainErrorStatus(code) {
  switch (code) {
    case 'VALIDATION':
    case 'INVALID_JSON':
      return 400;
    case 'UNAUTHENTICATED':
    case 'INVALID_CREDENTIALS':
      return 401;
    case 'PAYMENT_DECLINED':
      return 402;
    case 'FORBIDDEN':
      return 403;
    case 'NOT_FOUND':
      return 404;
    case 'CONFLICT':
    case 'EMAIL_TAKEN':
    case 'ALREADY_CANCELLED':
    case 'SOLD_OUT':
    case 'INVALID_STATE':
    case 'INVALID_TRANSITION':
    case 'BOOKING_EXPIRED':
    case 'EVENT_STARTED':
    case 'NOT_SOLD_OUT':
    case 'ALREADY_ON_WAITLIST':
    case 'OFFER_EXPIRED':
      return 409;
    case 'PAYLOAD_TOO_LARGE':
      return 413;
    default:
      return 400;
  }
}

export function createApp({
  router = createApiRouter(),
  routers = [],
  publicDir = DEFAULT_PUBLIC_DIR,
} = {}) {
  const allRouters = [router, ...routers];

  router.get('/health', async () => ({
    status: 200,
    body: { status: 'ok' },
  }));

  function matchRoute(method, pathname) {
    for (const candidateRouter of allRouters) {
      const matched = candidateRouter.match(method, pathname);
      if (matched) {
        return matched;
      }
    }
    return null;
  }

  async function handleRequest(req, res) {
    const parsedUrl = new URL(req.url ?? '/', 'http://localhost');
    const pathname = parsedUrl.pathname;

    try {
      const matched = matchRoute(req.method, pathname);
      if (matched) {
        const body =
          req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH'
            ? await readJsonBody(req)
            : undefined;

        const result = await matched.handler({
          req,
          res,
          params: matched.params,
          query: parsedUrl.searchParams,
          body,
        });

        if (!res.writableEnded) {
          const status = result?.status ?? 200;
          const payload = result && 'body' in result ? result.body : result;
          sendJson(res, status, payload);
        }
        return;
      }

      if (pathname === '/api' || pathname.startsWith('/api/')) {
        sendError(res, 404, 'NOT_FOUND', `Route not found: ${pathname}`);
        return;
      }

      const servedStatic = await tryServeStatic(req, res, pathname, publicDir);
      if (servedStatic) {
        return;
      }

      sendError(res, 404, 'NOT_FOUND', `Not found: ${pathname}`);
    } catch (err) {
      if (res.writableEnded) {
        return;
      }
      if (err instanceof DomainError) {
        sendError(res, mapDomainErrorStatus(err.code), err.code, err.message, err.details);
        return;
      }
      sendError(res, 500, 'INTERNAL_ERROR', 'Internal server error');
    }
  }

  const server = http.createServer((req, res) => {
    void handleRequest(req, res);
  });

  return server;
}