import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import express from 'express';
import {
  BCRYPT_ROUNDS,
  createSessionToken,
  verifySessionToken,
  parseCookies,
  requireRoles,
} from '../src/auth.js';
import { pool } from '../src/db.js';
import { app } from '../src/server.js';
import crudRoutes, {
  parseId,
  parseOptionalId,
  parseNonNegativeNumber,
  handlePgError,
} from '../src/routes/crud.js';

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

test('auth: BCRYPT_ROUNDS is at least 10', () => {
  assert.ok(BCRYPT_ROUNDS >= 10);
});

test('auth: session tokens verify when valid and reject tampering', () => {
  const token = createSessionToken({
    user_id: 7,
    username: 'admin_sara',
    role_id: 1,
    role_name: 'admin',
    department_id: null,
  });
  const payload = verifySessionToken(token);
  assert.equal(payload.user_id, 7);
  assert.equal(payload.role_name, 'admin');

  const [body, sig] = token.split('.');
  const flipped = `${body}.${sig.slice(0, -1)}${sig.endsWith('a') ? 'b' : 'a'}`;
  assert.equal(verifySessionToken(flipped), null);
  assert.equal(verifySessionToken('not-a-token'), null);
});

test('auth: parseCookies survives malformed percent-encoding', () => {
  const cookies = parseCookies('broken=%E0%A4%A; scms_session=abc%20def; empty=');
  assert.equal(cookies.broken, '%E0%A4%A');
  assert.equal(cookies.scms_session, 'abc def');
  assert.equal(cookies.empty, '');
});

test('auth: requireRoles blocks unauthenticated and unauthorized roles', () => {
  const guard = requireRoles('admin', 'employee');

  const res401 = mockRes();
  let called = false;
  guard({ user: null }, res401, () => {
    called = true;
  });
  assert.equal(res401.statusCode, 401);
  assert.equal(called, false);

  const res403 = mockRes();
  guard({ user: { role_name: 'viewer' } }, res403, () => {
    called = true;
  });
  assert.equal(res403.statusCode, 403);
  assert.equal(called, false);

  const resOk = mockRes();
  guard({ user: { role_name: 'employee' } }, resOk, () => {
    called = true;
  });
  assert.equal(called, true);
});

test('auth: production refuses to boot without SESSION_SECRET', () => {
  const env = { ...process.env, NODE_ENV: 'production' };
  delete env.SESSION_SECRET;
  const res = spawnSync(process.execPath, ['-e', "import('./src/auth.js')"], {
    env,
    encoding: 'utf8',
  });
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /SESSION_SECRET/);
});

test('crud: parseId and parseOptionalId reject booleans, arrays, and int4 overflow', () => {
  assert.equal(parseId('42'), 42);
  assert.equal(parseId(2147483647), 2147483647);
  for (const bad of [0, -5, 1.5, true, [1], '', '   ', 2147483648, 'abc']) {
    assert.throws(() => parseId(bad), (err) => err.status === 400);
  }

  assert.equal(parseOptionalId(undefined), null);
  assert.equal(parseOptionalId(null), null);
  assert.equal(parseOptionalId(''), null);
  assert.equal(parseOptionalId('9'), 9);
  assert.throws(() => parseOptionalId(true), (err) => err.status === 400);
});

test('crud: parseNonNegativeNumber accepts 0+ and rejects negatives/NaN', () => {
  assert.equal(parseNonNegativeNumber(0, 'Cost'), 0);
  assert.equal(parseNonNegativeNumber('12.5', 'Cost'), 12.5);
  for (const bad of [-0.01, 'abc', Infinity]) {
    assert.throws(() => parseNonNegativeNumber(bad, 'Cost'), (err) => err.status === 400);
  }
});

test('crud: handlePgError distinguishes FK missing parent (400) from delete conflict (409)', () => {
  const resInsert = mockRes();
  handlePgError(
    { code: '23503', detail: 'Key (asset_id)=(999) is not present in table "assets".' },
    resInsert,
    () => assert.fail('should not call next')
  );
  assert.equal(resInsert.statusCode, 400);
  assert.match(resInsert.body.error, /does not exist/i);

  const resDelete = mockRes();
  handlePgError(
    { code: '23503', detail: 'Key (asset_id)=(1) is still referenced from table "maintenance_tasks".' },
    resDelete,
    () => assert.fail('should not call next')
  );
  assert.equal(resDelete.statusCode, 409);
  assert.match(resDelete.body.error, /referenced by other table rows/i);

  let forwarded = null;
  handlePgError(new Error('boom'), mockRes(), (err) => {
    forwarded = err;
  });
  assert.equal(forwarded?.message, 'boom');
});

test('crud: Express 5 forwards validation errors to router handlePgError and blocks custom roles on PUT /complaints/:id', async () => {
  const testApp = express();
  testApp.use(express.json());
  testApp.use((req, _res, next) => {
    req.user = { user_id: 99, role_name: req.headers['x-test-role'] || 'admin' };
    next();
  });
  testApp.use('/api', crudRoutes);

  const srv = testApp.listen(0);
  const { port } = srv.address();
  try {
    const customRoleRes = await fetch(`http://127.0.0.1:${port}/api/complaints/1`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'x-test-role': 'viewer' },
      body: JSON.stringify({ title: 'hacked' }),
    });
    assert.equal(customRoleRes.status, 403);

    const badAssetRes = await fetch(`http://127.0.0.1:${port}/api/assets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-role': 'admin' },
      body: JSON.stringify({ name: '', department_id: 1, location_id: 1, asset_type: 'street_light' }),
    });
    assert.equal(badAssetRes.status, 400);
    assert.match((await badAssetRes.json()).error, /Asset name is required/);
  } finally {
    srv.close();
  }
});

test('server & db: pool listens for errors, ping/static skip attachUser, and analytics requires auth', async () => {
  assert.ok(pool.listenerCount('error') >= 1);

  const token = createSessionToken({
    user_id: 1,
    username: 'admin_sara',
    role_id: 1,
    role_name: 'admin',
    department_id: null,
  });

  const srv = app.listen(0);
  const { port } = srv.address();
  try {
    const ping = await fetch(`http://127.0.0.1:${port}/api/ping`, {
      headers: { Cookie: `bad=%E0; scms_session=${token}` },
    });
    assert.equal(ping.status, 200);
    assert.deepEqual(await ping.json(), { status: 'ok' });

    const html = await fetch(`http://127.0.0.1:${port}/index.html`, {
      headers: { Cookie: `bad=%E0; scms_session=${token}` },
    });
    assert.equal(html.status, 200);

    const unauthAnalytics = await fetch(`http://127.0.0.1:${port}/api/analytics/queries`);
    assert.equal(unauthAnalytics.status, 401);
  } finally {
    srv.close();
  }
});

test.after(async () => {
  await pool.end();
});
