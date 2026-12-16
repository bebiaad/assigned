const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Types } = require('mongoose');
const { fixture, expectError } = require('../test-support/api');

function resourcePath(workspaceId, resourceId) {
  return `/workspaces/${workspaceId}/resources/${resourceId}`;
}

async function createResource(api, owner, workspaceId, title) {
  const response = await api.request(`/workspaces/${workspaceId}/resources`, {
    method: 'POST', account: owner, body: { type: 'note', title, noteBody: 'Research notes' },
  });
  assert.equal(response.status, 201);
  return (await response.json()).resource;
}

async function setup(t, roles = []) {
  const api = await fixture(t);
  const owner = await api.account('owner');
  const workspace = await api.workspace(owner);
  const source = await createResource(api, owner, workspace.id, 'Source');
  const target = await createResource(api, owner, workspace.id, 'Target');
  const accounts = { owner };
  for (const role of roles) {
    const account = await api.account(role);
    accounts[role] = account;
    if (role === 'outsider') continue;
    const response = await api.request(`/workspaces/${workspace.id}/members`, {
      method: 'POST', account: owner, body: { email: account.user.email, role },
    });
    assert.equal(response.status, 201);
  }
  return {
    api, workspace, source, target, ...accounts,
    sourceLinks: `${resourcePath(workspace.id, source.id)}/links`,
    targetLinks: `${resourcePath(workspace.id, target.id)}/links`,
  };
}

async function createLink(api, path, account, body) {
  const response = await api.request(path, { method: 'POST', account, body });
  assert.equal(response.status, 201);
  return (await response.json()).link;
}

async function lists(api, path, account) {
  const response = await api.request(path, { account });
  assert.equal(response.status, 200);
  return response.json();
}

test('owners and editors create all four types and both lists use current titles and stable order', async t => {
  const { api, workspace, source, target, sourceLinks, targetLinks, owner, editor } = await setup(t, ['editor']);
  const links = [];
  for (const [type, account] of [['supports', owner], ['contradicts', editor], ['references', owner], ['related_to', editor]]) {
    const link = await createLink(api, sourceLinks, account, {
      type, targetId: target.id, workspaceId: 'ignored', sourceId: target.id, targetTitle: 'ignored',
    });
    assert.deepEqual(link, {
      id: link.id, workspaceId: workspace.id, type, sourceId: source.id, targetId: target.id,
      sourceTitle: 'Source', targetTitle: 'Target', createdAt: link.createdAt,
    });
    assert.ok(Types.ObjectId.isValid(link.id));
    assert.ok(Number.isFinite(Date.parse(link.createdAt)));
    links.push(link);
  }
  assert.deepEqual(await lists(api, sourceLinks, owner), { outgoing: links, incoming: [] });
  assert.deepEqual(await lists(api, targetLinks, editor), { outgoing: [], incoming: links });

  const newer = new Date('2026-01-02');
  const older = new Date('2026-01-01');
  const { Relationship } = api.database;
  await Relationship.collection.updateMany({}, { $set: { createdAt: newer } });
  await Relationship.collection.updateOne({ _id: new Types.ObjectId(links[3].id) }, { $set: { createdAt: older } });
  for (const [resource, title] of [[source, 'Renamed source'], [target, 'Renamed target']]) {
    const response = await api.request(resourcePath(workspace.id, resource.id), {
      method: 'PATCH', account: owner, body: { title },
    });
    assert.equal(response.status, 200);
    await response.json();
  }
  const expected = [links[3], ...links.slice(0, 3)].map((link, index) => ({
    ...link, sourceTitle: 'Renamed source', targetTitle: 'Renamed target',
    createdAt: (index === 0 ? older : newer).toISOString(),
  }));
  assert.deepEqual(await lists(api, sourceLinks, owner), { outgoing: expected, incoming: [] });
  assert.deepEqual(await lists(api, targetLinks, editor), { outgoing: [], incoming: expected });
});

test('viewer can list and writes enforce workspace role, session and CSRF', async t => {
  const { api, workspace, sourceLinks, targetLinks, target, owner, viewer, outsider } = await setup(t, ['viewer', 'outsider']);
  const link = await createLink(api, sourceLinks, owner, { type: 'references', targetId: target.id });
  const before = await api.database.Workspace.findById(workspace.id).lean();
  await expectError(await api.request(sourceLinks), 401, 'UNAUTHENTICATED');
  await expectError(await api.request(sourceLinks, { account: outsider }), 404, 'NOT_FOUND');
  for (const [method, path] of [['POST', sourceLinks], ['DELETE', `${targetLinks}/${link.id}`]]) {
    const body = method === 'POST' ? { type: 'supports', targetId: target.id } : undefined;
    await expectError(await api.request(path, { method, body }), 401, 'UNAUTHENTICATED');
    await expectError(await api.request(path, { method, body, account: outsider }), 404, 'NOT_FOUND');
    await expectError(await api.request(path, { method, body, account: viewer }), 403, 'FORBIDDEN');
    await expectError(await api.request(path, { method, body, account: owner, csrf: 'wrong' }), 403, 'CSRF_FAILED');
  }
  assert.deepEqual(await lists(api, sourceLinks, viewer), { outgoing: [link], incoming: [] });
  assert.deepEqual(await lists(api, targetLinks, viewer), { outgoing: [], incoming: [link] });
  assert.deepEqual(await api.database.Workspace.findById(workspace.id).lean(), before);
});

test('invalid type, target ID and self-links return field errors without writes', async t => {
  const { api, workspace, source, target, sourceLinks, owner } = await setup(t);
  const before = await api.database.Workspace.findById(workspace.id).lean();
  for (const [body, field] of [
    [undefined, 'type'],
    [{ type: 'wrong', targetId: target.id }, 'type'],
    [{ type: ['supports'], targetId: target.id }, 'type'],
    [{ type: 'supports' }, 'targetId'],
    [{ type: 'supports', targetId: 'bad-id' }, 'targetId'],
    [{ type: 'supports', targetId: { id: target.id } }, 'targetId'],
    [{ type: 'supports', targetId: null }, 'targetId'],
    [{ type: 'supports', targetId: source.id.toUpperCase() }, 'targetId'],
  ]) {
    const error = await expectError(await api.request(sourceLinks, { method: 'POST', account: owner, body }),
      400, 'VALIDATION_ERROR');
    assert.deepEqual(error.details.map(detail => detail.field), [field]);
  }
  assert.equal(await api.database.Relationship.countDocuments(), 0);
  assert.deepEqual(await api.database.Workspace.findById(workspace.id).lean(), before);
});

test('isolates both resource endpoints and link IDs by workspace', async t => {
  const { api, workspace, source, target, sourceLinks, owner } = await setup(t);
  const other = await api.workspace(owner, 'Other workspace');
  const foreignSource = await createResource(api, owner, other.id, 'Foreign source');
  const foreignTarget = await createResource(api, owner, other.id, 'Foreign target');
  const foreignLinks = `${resourcePath(other.id, foreignSource.id)}/links`;
  const foreignLink = await createLink(api, foreignLinks, owner, { type: 'supports', targetId: foreignTarget.id });
  const before = await api.database.Workspace.findById(workspace.id).lean();
  for (const targetId of [foreignTarget.id, String(new Types.ObjectId())]) {
    await expectError(await api.request(sourceLinks, {
      method: 'POST', account: owner, body: { type: 'supports', targetId },
    }), 404, 'NOT_FOUND');
  }
  for (const [workspaceId, resourceId] of [
    [workspace.id, foreignSource.id], [workspace.id, 'bad-id'], [workspace.id, new Types.ObjectId()],
    ['bad-id', source.id], [new Types.ObjectId(), source.id],
  ]) {
    const path = `${resourcePath(workspaceId, resourceId)}/links`;
    await expectError(await api.request(path, { account: owner }), 404, 'NOT_FOUND');
    await expectError(await api.request(path, {
      method: 'POST', account: owner, body: { type: 'supports', targetId: target.id },
    }), 404, 'NOT_FOUND');
    await expectError(await api.request(`${path}/${foreignLink.id}`, {
      method: 'DELETE', account: owner,
    }), 404, 'NOT_FOUND');
  }
  for (const id of ['bad-id', foreignLink.id]) {
    await expectError(await api.request(`${sourceLinks}/${id}`, { method: 'DELETE', account: owner }), 404, 'NOT_FOUND');
  }
  assert.deepEqual(await lists(api, sourceLinks, owner), { outgoing: [], incoming: [] });
  assert.deepEqual(await lists(api, foreignLinks, owner), { outgoing: [foreignLink], incoming: [] });
  assert.deepEqual(await api.database.Workspace.findById(workspace.id).lean(), before);
});

test('duplicate triples conflict even under concurrent creates, while type and direction can vary', async t => {
  const { api, workspace, source, target, sourceLinks, targetLinks, owner } = await setup(t);
  const body = { type: 'supports', targetId: target.id };
  const create = () => api.request(sourceLinks, { method: 'POST', account: owner, body });
  const responses = await Promise.all([create(), create()]);
  const [created, conflict] = responses.sort((a, b) => a.status - b.status);
  assert.equal(created.status, 201);
  const { link } = await created.json();
  await expectError(conflict, 409, 'DUPLICATE_LINK');
  const before = await api.database.Workspace.findById(workspace.id).lean();
  await expectError(await create(), 409, 'DUPLICATE_LINK');
  assert.deepEqual(await api.database.Workspace.findById(workspace.id).lean(), before);
  assert.deepEqual(await lists(api, sourceLinks, owner), { outgoing: [link], incoming: [] });

  const anotherType = await createLink(api, sourceLinks, owner, { type: 'contradicts', targetId: target.id });
  const reverse = await createLink(api, targetLinks, owner, { type: 'supports', targetId: source.id });
  assert.deepEqual(await lists(api, sourceLinks, owner), { outgoing: [link, anotherType], incoming: [reverse] });
});

test('owners and editors can delete from either endpoint, and unrelated resources cannot delete', async t => {
  const { api, workspace, target, sourceLinks, targetLinks, owner, editor } = await setup(t, ['editor']);
  const unrelated = await createResource(api, owner, workspace.id, 'Unrelated');
  const link = await createLink(api, sourceLinks, owner, { type: 'references', targetId: target.id });
  const before = await api.database.Workspace.findById(workspace.id).lean();
  await expectError(await api.request(`${resourcePath(workspace.id, unrelated.id)}/links/${link.id}`, {
    method: 'DELETE', account: editor,
  }), 404, 'NOT_FOUND');
  assert.deepEqual(await api.database.Workspace.findById(workspace.id).lean(), before);
  assert.deepEqual(await lists(api, sourceLinks, owner), { outgoing: [link], incoming: [] });
  assert.equal((await api.request(`${sourceLinks}/${link.id}`, {
    method: 'PATCH', account: editor, body: { type: 'supports' },
  })).status, 404);

  const deleted = await api.request(`${targetLinks}/${link.id}`, { method: 'DELETE', account: editor });
  assert.equal(deleted.status, 204);
  assert.equal(await deleted.text(), '');
  await expectError(await api.request(`${targetLinks}/${link.id}`, {
    method: 'DELETE', account: editor,
  }), 404, 'NOT_FOUND');
  assert.deepEqual(await lists(api, sourceLinks, owner), { outgoing: [], incoming: [] });
  assert.deepEqual(await lists(api, targetLinks, owner), { outgoing: [], incoming: [] });

  const next = await createLink(api, sourceLinks, editor, { type: 'references', targetId: target.id });
  assert.equal((await api.request(`${sourceLinks}/${next.id}`, { method: 'DELETE', account: owner })).status, 204);
  assert.equal(await api.database.Relationship.countDocuments(), 0);
});

test('resource deletion leaves the link stored and the remaining endpoint can still list it', async t => {
  const { api, workspace, target, sourceLinks, targetLinks, owner } = await setup(t);
  const link = await createLink(api, sourceLinks, owner, { type: 'references', targetId: target.id });
  const deleted = await api.request(resourcePath(workspace.id, target.id), { method: 'DELETE', account: owner });
  assert.equal(deleted.status, 204);
  assert.equal(await api.database.Relationship.countDocuments({ workspaceId: workspace.id }), 1);
  assert.deepEqual(await lists(api, sourceLinks, owner), {
    outgoing: [{ ...link, targetTitle: null }], incoming: [],
  });
  await expectError(await api.request(targetLinks, { account: owner }), 404, 'NOT_FOUND');
});
