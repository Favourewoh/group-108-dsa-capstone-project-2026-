import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import {
  BOOKING_STATES,
  assertTransition,
  canTransition,
} from '../src/domain/bookingStateMachine.js';
import { DomainError } from '../src/domain/errors.js';
import { createApp } from '../src/http/app.js';
import { createRouter } from '../src/http/router.js';

describe('bookingStateMachine', () => {
  const allStates = Object.values(BOOKING_STATES);
  const allowedPairs = new Set([
    `${BOOKING_STATES.PENDING}->${BOOKING_STATES.PAID}`,
    `${BOOKING_STATES.PENDING}->${BOOKING_STATES.CANCELLED}`,
    `${BOOKING_STATES.PAID}->${BOOKING_STATES.CHECKED_IN}`,
    `${BOOKING_STATES.PAID}->${BOOKING_STATES.REFUNDED}`,
    `${BOOKING_STATES.PAID}->${BOOKING_STATES.CANCELLED}`,
  ]);

  for (const from of allStates) {
    for (const to of allStates) {
      const key = `${from}->${to}`;
      const shouldAllow = allowedPairs.has(key);

      it(`${shouldAllow ? 'allows' : 'rejects'} transition ${key}`, () => {
        assert.equal(canTransition(from, to), shouldAllow);
        if (shouldAllow) {
          assert.equal(assertTransition(from, to), to);
        } else {
          assert.throws(
            () => assertTransition(from, to),
            (err) => err instanceof DomainError && err.code === 'INVALID_TRANSITION'
          );
        }
      });
    }
  }
});

describe('router', () => {
  it('matches method, static paths, and :params', () => {
    const router = createRouter();
    router.get('/api/events/:eventId/tiers/:tierId', () => 'ok');

    const match = router.match('get', '/api/events/evt-42/tiers/vip-1');
    assert.ok(match);
    assert.equal(match.params.eventId, 'evt-42');
    assert.equal(match.params.tierId, 'vip-1');

    assert.equal(router.match('POST', '/api/events/evt-42/tiers/vip-1'), null);
    assert.equal(router.match('GET', '/api/events/evt-42/other'), null);
  });
});

describe('HTTP server', () => {
  let server;
  let baseUrl;
  let tempPublicDir;

  before(async () => {
    tempPublicDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ticketing-public-'));
    await fs.writeFile(path.join(tempPublicDir, 'index.html'), '<h1>Ticketing</h1>', 'utf8');

    const router = createRouter();
    router.post('/api/echo', async ({ body }) => ({
      status: 200,
      body: { received: body },
    }));

    server = createApp({ router, publicDir: tempPublicDir });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(tempPublicDir, { recursive: true, force: true });
  });

  it('responds 200 {"status":"ok"} on GET /health', async () => {
    const res = await fetch(`${baseUrl}/health`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { status: 'ok' });
  });

  it('returns consistent JSON 404 for unknown /api routes', async () => {
    const res = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(res.status, 404);
    const data = await res.json();
    assert.equal(typeof data.error?.code, 'string');
    assert.equal(typeof data.error?.message, 'string');
  });

  it('returns consistent JSON 400 for malformed JSON body', async () => {
    const res = await fetch(`${baseUrl}/api/echo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{bad json',
    });
    assert.equal(res.status, 400);
    const data = await res.json();
    assert.equal(data.error.code, 'INVALID_JSON');
    assert.equal(typeof data.error.message, 'string');
  });

  it('serves static files from public and blocks path traversal', async () => {
    const okRes = await fetch(`${baseUrl}/index.html`);
    assert.equal(okRes.status, 200);
    assert.match(await okRes.text(), /Ticketing/);

    const traversalRes = await fetch(`${baseUrl}/%2e%2e/package.json`);
    assert.ok([403, 404].includes(traversalRes.status));
  });
});