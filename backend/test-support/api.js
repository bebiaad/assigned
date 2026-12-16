const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { createApp } = require('../src/app');
const { createDatabase } = require('../src/db');

const origin = 'http://localhost:5173';
const prefix = '/api/v1';

async function fixture(t, { production = false } = {}) {
  const database = createDatabase(process.env.TEST_MONGODB_URI ?? 'mongodb://127.0.0.1:27017', {
    dbName: `assigned_test_${randomUUID().replaceAll('-', '')}`,
  });
  t.after(async () => {
    try {
      if (database.connection.readyState === 1) await database.connection.dropDatabase();
    } finally {
      await database.connection.close();
    }
  });
  assert.ok(await database.ready(), 'The isolated MongoDB replica set must be reachable');
  const server = createApp({ database, appOrigin: origin, production }).listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;

  async function request(path, { method = 'GET', body, account, csrf, requestOrigin = origin } = {}) {
    const headers = {};
    if (requestOrigin !== null) headers.Origin = requestOrigin;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (account) headers.Cookie = account.cookie;
    if (csrf ?? account?.csrfToken) headers['X-CSRF-Token'] = csrf ?? account.csrfToken;
    return fetch(base + prefix + path, { method, headers, body: JSON.stringify(body) });
  }

  async function account(label) {
    const email = `${label}@example.test`;
    const response = await request('/auth/register', {
      method: 'POST', body: { email, password: 'isolated test fixture password' },
    });
    assert.equal(response.status, 201);
    const { user, csrfToken } = await response.json();
    return { user, csrfToken, cookie: response.headers.get('set-cookie').split(';')[0] };
  }

  async function workspace(account, name = 'Research') {
    const response = await request('/workspaces', { method: 'POST', account, body: { name } });
    assert.equal(response.status, 201);
    return (await response.json()).workspace;
  }

  return { database, request, account, workspace };
}

async function expectError(response, status, code) {
  assert.equal(response.status, status);
  const { error } = await response.json();
  assert.equal(error.code, code);
  assert.equal(typeof error.message, 'string');
  assert.ok(Array.isArray(error.details));
  return error;
}

module.exports = { fixture, expectError };
