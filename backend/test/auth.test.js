const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { after, before, test } = require('node:test');
const argon2 = require('argon2');
const { createApp } = require('../src/app');
const { createDatabase } = require('../src/db');

const origin = 'http://localhost:5173';
const password = 'test fixture passphrase';
const database = createDatabase(process.env.TEST_MONGODB_URI ?? 'mongodb://127.0.0.1:27017', {
  dbName: `assigned_test_${randomUUID().replaceAll('-', '')}`,
});

async function serve(options, onCleanup) {
  const server = createApp(options).listen(0, '127.0.0.1');
  onCleanup(() => new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
  }));
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  return async (path, { method = 'GET', body, raw, cookie, csrfToken, from, forwarded } = {}) => {
    const headers = {};
    if (body !== undefined || raw !== undefined) headers['Content-Type'] = 'application/json';
    if (cookie) headers.Cookie = cookie;
    if (csrfToken) headers['X-CSRF-Token'] = csrfToken;
    if (from) headers.Origin = from;
    if (forwarded) headers['X-Forwarded-For'] = forwarded;
    return fetch(`${base}${path}`, { method, headers, body: raw ?? JSON.stringify(body) });
  };
}

function authClient(request) {
  return (route, options) => request(`/api/v1/auth/${route}`, options);
}

async function expectError(response, status, code) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const { error } = await response.json();
  assert.deepEqual(Object.keys(error).sort(), ['code', 'details', 'message']);
  assert.equal(error.code, code);
  assert.equal(typeof error.message, 'string');
  assert.ok(Array.isArray(error.details));
  return error;
}

async function expectSession(response, status, { secure = false } = {}) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const setCookie = response.headers.get('set-cookie');
  assert.ok(setCookie);
  const [cookie, ...attributes] = setCookie.split('; ');
  assert.ok(/^assigned_session=[A-Za-z0-9_-]{43}$/.test(cookie));
  for (const attribute of ['HttpOnly', 'Path=/', 'SameSite=Lax', 'Max-Age=604800']) {
    assert.ok(attributes.includes(attribute), `Expected cookie attribute ${attribute}`);
  }
  assert.equal(attributes.includes('Secure'), secure);
  const body = await response.json();
  assert.deepEqual(Object.keys(body).sort(), ['csrfToken', 'user']);
  assert.deepEqual(Object.keys(body.user).sort(), ['displayName', 'email', 'id']);
  assert.equal(typeof body.user.id, 'string');
  assert.ok(/^[A-Za-z0-9_-]{43}$/.test(body.csrfToken));
  return { cookie, ...body };
}

function tokenHash(cookie) {
  return createHash('sha256').update(cookie.split('=')[1]).digest('hex');
}

before(async () => {
  assert.ok(await database.ready(), 'The isolated test database must be reachable');
});

after(async () => {
  try {
    if (database.connection.readyState === 1) await database.connection.dropDatabase();
  } finally {
    await database.connection.close();
  }
});

test('registers a normalized email, stores only hashes, and validates input', async t => {
  const auth = authClient(await serve({ database, appOrigin: origin, production: false }, t.after.bind(t)));
  const invalid = await expectError(await auth('register', {
    method: 'POST', body: { email: 'bad@domain', password: 'short', displayName: 42 },
  }), 400, 'VALIDATION_ERROR');
  assert.deepEqual(invalid.details.map(detail => detail.field), ['email', 'password', 'displayName']);
  await expectError(await auth('register', { method: 'POST', raw: '{' }), 400, 'VALIDATION_ERROR');
  await expectError(await auth('register', {
    method: 'POST', body: { email: 'invalid@example.test', password: 'a'.repeat(129) },
  }), 400, 'VALIDATION_ERROR');

  const registered = await expectSession(await auth('register', {
    method: 'POST', from: origin, body: { email: '  Reader@Example.Test  ', password },
  }), 201);
  assert.equal(registered.user.email, 'reader@example.test');
  assert.equal(registered.user.displayName, 'reader');

  const user = await database.User.findById(registered.user.id).select('+passwordHash');
  assert.ok(user.passwordHash.startsWith('$argon2id$v=19$m=19456,t=2,p=1$'));
  assert.ok(await argon2.verify(user.passwordHash, password));
  const session = await database.Session.findOne({ userId: user.id }).lean();
  assert.deepEqual(Object.keys(session).sort(), ['__v', '_id', 'csrfTokenHash', 'expiresAt', 'tokenHash', 'userId']);
  assert.ok(session.tokenHash === tokenHash(registered.cookie));
  assert.ok(session.csrfTokenHash === createHash('sha256').update(registered.csrfToken).digest('hex'));
  const lifetime = session.expiresAt.getTime() - Date.now();
  assert.ok(lifetime <= 604800000 && lifetime > 604790000);
  const indexes = await database.Session.collection.indexes();
  assert.ok(indexes.some(index => index.key.expiresAt === 1 && index.expireAfterSeconds === 0));
  assert.ok(indexes.some(index => index.key.tokenHash === 1 && index.unique));

  const duplicate = await expectError(await auth('register', {
    method: 'POST', body: { email: 'READER@example.test', password },
  }), 409, 'EMAIL_IN_USE');
  const message = 'An account with this email already exists.';
  assert.deepEqual(duplicate, { code: 'EMAIL_IN_USE', message, details: [{ field: 'email', message }] });
  assert.equal(await database.User.countDocuments({ emailNormalized: 'reader@example.test' }), 1);
  assert.equal(await database.Session.countDocuments({ userId: user.id }), 1);
});

test('allows only one of two concurrent registrations for the same email', async t => {
  const auth = authClient(await serve({ database, appOrigin: origin, production: false }, t.after.bind(t)));
  const register = email => auth('register', { method: 'POST', body: { email, password, displayName: ' Test Reader ' } });
  const responses = await Promise.all([register('race@example.test'), register(' RACE@example.test ')]);
  const [success, duplicate] = responses.sort((a, b) => a.status - b.status);
  const { user } = await expectSession(success, 201);
  assert.equal(user.displayName, 'Test Reader');
  await expectError(duplicate, 409, 'EMAIL_IN_USE');
  assert.equal(await database.Session.countDocuments({ userId: user.id }), 1);
});

test('signs in, restores sessions, rotates the cookie, and revokes only the signed-out session', async t => {
  const auth = authClient(await serve({ database, appOrigin: origin, production: false }, t.after.bind(t)));
  const email = 'session@example.test';
  const register = await expectSession(await auth('register', { method: 'POST', body: { email, password } }), 201);
  const missing = await expectError(await auth('login', { method: 'POST', body: { email } }), 400, 'VALIDATION_ERROR');
  assert.deepEqual(missing.details.map(detail => detail.field), ['password']);
  const wrong = await expectError(await auth('login', {
    method: 'POST', body: { email, password: 'wrong passphrase' },
  }), 401, 'INVALID_CREDENTIALS');
  const unknown = await expectError(await auth('login', {
    method: 'POST', body: { email: 'missing@example.test', password },
  }), 401, 'INVALID_CREDENTIALS');
  assert.deepEqual(wrong, { code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect.', details: [] });
  assert.deepEqual(unknown, wrong);

  const login = await expectSession(await auth('login', {
    method: 'POST', cookie: register.cookie, body: { email: email.toUpperCase(), password },
  }), 200);
  assert.ok(register.cookie !== login.cookie);
  await expectError(await auth('me', { cookie: register.cookie }), 401, 'UNAUTHENTICATED');
  const other = await expectSession(await auth('login', { method: 'POST', body: { email, password } }), 200);
  const me = await auth('me', { cookie: login.cookie });
  assert.equal(me.status, 200);
  const current = await me.json();
  assert.deepEqual(current.user, login.user);
  assert.ok(current.csrfToken === login.csrfToken);

  const logout = csrfToken => auth('logout', { method: 'POST', cookie: login.cookie, csrfToken });
  await expectError(await logout(), 403, 'CSRF_FAILED');
  await expectError(await logout(other.csrfToken), 403, 'CSRF_FAILED');
  const done = await logout(current.csrfToken);
  assert.equal(done.status, 204);
  assert.equal(await done.text(), '');
  assert.ok(done.headers.get('set-cookie').startsWith('assigned_session=;'));
  assert.equal(await database.Session.countDocuments({ tokenHash: tokenHash(login.cookie) }), 0);
  await expectError(await auth('me', { cookie: login.cookie }), 401, 'UNAUTHENTICATED');
  await expectError(await auth('me'), 401, 'UNAUTHENTICATED');
  const repeated = await logout(current.csrfToken);
  assert.ok(repeated.headers.get('set-cookie').startsWith('assigned_session=;'));
  const noSession = await expectError(repeated, 401, 'UNAUTHENTICATED');
  assert.equal(noSession.message, 'Sign in required.');
  assert.equal((await auth('me', { cookie: other.cookie })).status, 200);

  await database.Session.updateOne({ tokenHash: tokenHash(other.cookie) }, { expiresAt: new Date(0) });
  await expectError(await auth('me', { cookie: other.cookie }), 401, 'UNAUTHENTICATED');
});

test('rejects foreign origins and requires an allowed write origin in production', async t => {
  const auth = authClient(await serve({ database, appOrigin: origin, production: false }, t.after.bind(t)));
  const prod = authClient(await serve({ database, appOrigin: origin, production: true }, t.after.bind(t)));
  const body = { email: 'origin@example.test', password };
  const foreign = 'https://foreign.example.test';
  for (const route of ['register', 'login', 'logout']) {
    await expectError(await auth(route, { method: 'POST', from: foreign, body }), 403, 'ORIGIN_REJECTED');
    await expectError(await prod(route, { method: 'POST', body }), 403, 'ORIGIN_REJECTED');
  }
  const { cookie, csrfToken } = await expectSession(await prod('register', { method: 'POST', from: origin, body }), 201, { secure: true });
  assert.equal((await prod('me', { cookie })).status, 200);
  await expectError(await prod('logout', { method: 'POST', cookie, csrfToken }), 403, 'ORIGIN_REJECTED');
  const logout = await prod('logout', { method: 'POST', from: origin, cookie, csrfToken });
  assert.equal(logout.status, 204);
  assert.ok(logout.headers.get('set-cookie').split('; ').includes('Secure'));
});

test('limits register and login separately after ten attempts per client', async t => {
  const auth = authClient(await serve({ database, appOrigin: origin, production: false }, t.after.bind(t)));
  for (const route of ['register', 'login']) {
    for (let attempt = 1; attempt <= 10; attempt++) {
      await expectError(await auth(route, {
        method: 'POST', body: {}, forwarded: `192.0.2.${attempt}`,
      }), 400, 'VALIDATION_ERROR');
    }
    const response = await auth(route, { method: 'POST', body: {}, forwarded: '192.0.2.11' });
    const retryAfter = Number(response.headers.get('retry-after'));
    assert.ok(retryAfter > 0 && retryAfter <= 900);
    const error = await expectError(response, 429, 'RATE_LIMITED');
    assert.equal(error.message, 'Too many attempts. Try again later.');
  }
});

test('keeps the root route healthy when MongoDB is unavailable', async t => {
  const offline = createDatabase('mongodb://127.0.0.1:1/assigned', { serverSelectionTimeoutMS: 100 });
  t.after(() => offline.connection.close());
  const request = await serve({ database: offline, appOrigin: origin, production: false }, t.after.bind(t));
  for (const route of ['register', 'login', 'me', 'logout']) {
    const method = route === 'me' ? 'GET' : 'POST';
    await expectError(await authClient(request)(route, { method }), 503, 'SERVICE_UNAVAILABLE');
  }
  const root = await request('/');
  assert.equal(root.status, 200);
  assert.equal(await root.text(), 'Hello, World!');
});
