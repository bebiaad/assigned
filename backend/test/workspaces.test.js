const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Types } = require('mongoose');
const { fixture, expectError } = require('../test-support/api');

test('creates the sole owner and lists only the caller’s workspaces in update order', async t => {
  const api = await fixture(t);
  const owner = await api.account('owner');
  const other = await api.account('other');
  const first = await api.workspace(owner, '  Field notes  ');
  const second = await api.workspace(owner, 'Workshop');
  await api.workspace(other, 'Private');
  assert.equal(first.name, 'Field notes');
  assert.equal(first.ownerId, owner.user.id);
  assert.equal(first.role, 'owner');
  assert.equal(first.revision, 1);
  assert.deepEqual(Object.keys(first).sort(), ['createdAt', 'id', 'name', 'ownerId', 'revision', 'role', 'updatedAt']);
  const memberships = await api.database.Membership.find({ workspaceId: first.id }).lean();
  assert.equal(memberships.length, 1);
  assert.equal(memberships[0].role, 'owner');
  const list = await api.request('/workspaces', { account: owner });
  assert.deepEqual((await list.json()).items.map(workspace => workspace.id), [second.id, first.id]);

  const detail = await api.request(`/workspaces/${first.id}`, { account: owner });
  assert.deepEqual((await detail.json()).workspace, { ...first, memberCount: 1 });
  await expectError(await api.request(`/workspaces/${first.id}`, { account: other }), 404, 'NOT_FOUND');

  const rename = await api.request(`/workspaces/${first.id}`, {
    method: 'PATCH', account: owner, body: { name: '  Renamed  ' },
  });
  assert.equal(rename.status, 200);
  const { workspace } = await rename.json();
  assert.equal(workspace.name, 'Renamed');
  assert.equal(workspace.revision, 2);
});

test('restricts membership management to owners and revokes access immediately', async t => {
  const api = await fixture(t);
  const owner = await api.account('owner');
  const participant = await api.account('participant');
  const workspace = await api.workspace(owner);
  const path = `/workspaces/${workspace.id}`;
  const members = `${path}/members`;
  const add = (email, role) => api.request(members, { method: 'POST', account: owner, body: { email, role } });
  const missing = await expectError(await add('unknown@example.test', 'viewer'), 404, 'ACCOUNT_NOT_FOUND');
  assert.equal(missing.message, 'No account uses this email.');
  await expectError(await add(participant.user.email, 'owner'), 400, 'VALIDATION_ERROR');
  const [created, duplicate] = (await Promise.all([
    add(' PARTICIPANT@EXAMPLE.TEST ', 'editor'), add(participant.user.email, 'editor'),
  ])).sort((a, b) => a.status - b.status);
  assert.equal(created.status, 201);
  const { member } = await created.json();
  assert.deepEqual(member, {
    userId: participant.user.id, email: participant.user.email, displayName: 'participant', role: 'editor',
  });
  await expectError(duplicate, 409, 'MEMBERSHIP_EXISTS');

  const found = await api.request(path, { account: participant });
  assert.equal((await found.json()).workspace.role, 'editor');
  const list = await api.request(members, { account: owner });
  assert.equal((await list.json()).items.length, 2);
  await expectError(await api.request(members, { account: participant }), 403, 'NOT_OWNER');
  await expectError(await api.request(path, {
    method: 'PATCH', account: participant, body: { name: 'Denied' },
  }), 403, 'NOT_OWNER');
  const ownerPath = `${members}/${owner.user.id}`;
  const locked = await expectError(await api.request(ownerPath, {
    method: 'PATCH', account: owner, body: { role: 'viewer' },
  }), 403, 'OWNER_LOCKED');
  assert.equal(locked.message, 'The owner role cannot be changed.');
  await expectError(await api.request(ownerPath, { method: 'DELETE', account: owner }), 403, 'OWNER_LOCKED');

  const participantPath = `${members}/${participant.user.id}`;
  const changed = await api.request(participantPath, {
    method: 'PATCH', account: owner, body: { role: 'viewer' },
  });
  assert.equal(changed.status, 200);
  assert.equal((await changed.json()).member.role, 'viewer');
  await expectError(await api.request(members, { account: participant }), 403, 'NOT_OWNER');
  assert.equal((await api.request(participantPath, { method: 'DELETE', account: owner })).status, 204);
  await expectError(await api.request(path, { account: participant }), 404, 'NOT_FOUND');
  const remaining = await api.request('/workspaces', { account: participant });
  assert.deepEqual((await remaining.json()).items, []);
});

test('requires authentication, CSRF, production origin, and a valid name', async t => {
  const api = await fixture(t, { production: true });
  const account = await api.account('owner');
  const request = options => api.request('/workspaces', { method: 'POST', body: { name: 'Sample' }, ...options });
  await expectError(await api.request('/workspaces'), 401, 'UNAUTHENTICATED');
  await expectError(await request({}), 401, 'UNAUTHENTICATED');
  await expectError(await request({ account: { cookie: account.cookie } }), 403, 'CSRF_FAILED');
  await expectError(await request({ account, csrf: 'wrong' }), 403, 'CSRF_FAILED');
  await expectError(await request({ account, requestOrigin: null }), 403, 'ORIGIN_REJECTED');
  await expectError(await request({ account, requestOrigin: 'https://foreign.example.test' }), 403, 'ORIGIN_REJECTED');
  await expectError(await request({ account, body: { name: '   ' } }), 400, 'VALIDATION_ERROR');
  await expectError(await request({ account, body: { name: 'a'.repeat(81) } }), 400, 'VALIDATION_ERROR');
  assert.equal(await api.database.Workspace.countDocuments(), 0);
  assert.equal((await request({ account })).status, 201);
});

test('confirmed deletion rolls back on failure and removes only the selected workspace data', async t => {
  const api = await fixture(t);
  const owner = await api.account('owner');
  const deleted = await api.workspace(owner);
  const retained = await api.workspace(owner);
  const collectionNames = ['resources', 'collections', 'tags', 'annotations', 'relationships'];
  for (const name of collectionNames) {
    await api.database.connection.collection(name).insertMany([
      { workspaceId: new Types.ObjectId(deleted.id) }, { workspaceId: new Types.ObjectId(retained.id) },
    ]);
  }
  const remove = confirm => api.request(`/workspaces/${deleted.id}`, {
    method: 'DELETE', account: owner, body: { confirm },
  });
  await expectError(await remove('true'), 400, 'VALIDATION_ERROR');
  const annotationCollection = api.database.connection.collection('annotations');
  const fault = t.mock.method(annotationCollection, 'deleteMany', async () => { throw new Error('fixture'); });
  await expectError(await remove(true), 500, 'INTERNAL_ERROR');
  fault.mock.restore();
  assert.equal(await api.database.Membership.countDocuments({ workspaceId: deleted.id }), 1);
  for (const name of collectionNames) {
    assert.equal(await api.database.connection.collection(name).countDocuments(), 2);
  }

  assert.equal((await remove(true)).status, 204);
  assert.equal(await api.database.Workspace.countDocuments(), 1);
  assert.equal(await api.database.Membership.countDocuments(), 1);
  for (const name of collectionNames) {
    const remaining = await api.database.connection.collection(name).find().toArray();
    assert.equal(remaining.length, 1);
    assert.equal(String(remaining[0].workspaceId), retained.id);
  }
});

test('a failed owner membership insert rolls back workspace creation', async t => {
  const api = await fixture(t);
  const owner = await api.account('owner');
  const fault = t.mock.method(api.database.Membership.prototype, 'save', async () => { throw new Error('fixture'); });
  await expectError(await api.request('/workspaces', {
    method: 'POST', account: owner, body: { name: 'Uncommitted' },
  }), 500, 'INTERNAL_ERROR');
  fault.mock.restore();
  assert.equal(await api.database.Workspace.countDocuments(), 0);
  assert.equal(await api.database.Membership.countDocuments(), 0);
});
